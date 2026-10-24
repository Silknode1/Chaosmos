import { randomBytes } from 'node:crypto';
import { and, asc, eq, inArray, lt } from 'drizzle-orm';
import {
  JOB_CONTEXT_MAX_BYTES,
  PROVIDER_IDS,
  JobArtifactInputSchema,
  JobFinishInputSchema,
  JobSpecSchema,
  RunEventInputSchema,
  type AdapterCapabilities,
  type Approval,
  type JobFinishInput,
  type JobClaimResponse,
  type JobSpec,
  type MissionInput,
  type MissionPreflight,
  type RunEventInput,
  type RunEventType,
} from '@chaosmos/contracts';
import { approvals, artifacts, hosts, jobs, projects, runs, type Db } from '@chaosmos/db';
import { bindRoles, BUILTIN_WORKFLOWS, liveSupportIssues, type RunProjection, type WorkflowDefinition } from '@chaosmos/orchestration';
import { gitPushDescriptor, normalizeRemote, type OperationDescriptor } from '@chaosmos/policy';
import { AppError, newId, safeEqual, sha256 } from '../util';
import type { ApprovalService } from './approvals';
import { audit } from './audit';
import { ingestEventsTx, type DbOrTx, type IngestOptions, type Tx } from './ingest';
import { deriveHostStatus } from './mappers';

export const LEASE_TTL_MS = 60_000;
/** A live push waits up to a day for the owner. */
export const LIVE_APPROVAL_TTL_MS = 24 * 3_600_000;

/** What the host's checks said, in the words the approver reads. Host-reported, not re-run by the control plane. */
function checksLine(checks: JobFinishInput['checks']): string {
  if (!checks || checks.status === 'not_configured') return 'No host checks are configured for this project, so nothing was run.';
  const secs = checks.durationMs !== undefined ? ` in ${Math.round(checks.durationMs / 1000)} s` : '';
  return `Host checks ${checks.status === 'passed' ? 'passed' : checks.status}${secs}: ${(checks.commands ?? []).join(' && ')}.`;
}

/** Event types a host may report for the job it holds. Lifecycle verdicts stay with the scheduler. */
const HOST_EVENT_TYPES: ReadonlySet<RunEventType> = new Set(['step.started', 'tool.started', 'tool.completed', 'tool.failed', 'session.output_available', 'cost.observed']);

type JobRow = typeof jobs.$inferSelect;

/**
 * Live dispatch (pull model, ARCHITECTURE.md §Worker transport). The scheduler
 * owns run/step verdicts; a host owns only the execution facts of a job it has
 * leased, proven by a one-time lease token that is stored hashed.
 */
export class JobService {
  constructor(
    private readonly db: Db,
    private readonly ingestOpts: IngestOptions,
    private readonly onCommitted: () => void,
    private readonly approvals?: ApprovalService,
  ) {}

  // ── Preflight ────────────────────────────────────────────────────────────

  async preflight(input: Pick<MissionInput, 'projectId' | 'workflowId' | 'roles' | 'hostPreference'>, t: DbOrTx = this.db): Promise<MissionPreflight> {
    const blockers: string[] = [];
    if (!this.ingestOpts.realExecutionEnabled) blockers.push('ENABLE_REAL_EXECUTION is false on the control plane.');
    const base = BUILTIN_WORKFLOWS[input.workflowId];
    const def = base ? bindRoles(base, input.roles) : undefined;
    if (!def) blockers.push(`Workflow "${input.workflowId}" is not published.`);
    const support = def ? liveSupportIssues(def) : [];
    blockers.push(...support);

    const [project] = await t.select().from(projects).where(eq(projects.id, input.projectId)).limit(1);
    if (!project || project.simulated) blockers.push('Pick a project that an enrolled host has allowlisted (the demo project is simulation-only).');

    const providers = def ? [...new Set(def.steps.flatMap((s) => (s.type === 'agent' && s.provider ? [s.provider] : [])))] : [];
    const now = Date.now();
    const candidates = (await t.select().from(hosts).where(eq(hosts.simulated, false))).filter((h) => !h.revokedAt);
    const reasons: string[] = [];
    let chosen: (typeof candidates)[number] | undefined;
    for (const h of candidates) {
      const why: string[] = [];
      if (deriveHostStatus(h, now) !== 'online') why.push('not online');
      if (!h.executionEnabled) why.push('daemon not started with --execute');
      if (!(h.projects ?? []).some((p) => p.id === input.projectId)) why.push('project not in its allowlist');
      if (input.hostPreference === 'mac' && h.kind !== 'mac') why.push('not a Mac');
      if (input.hostPreference === 'cloud' && h.kind !== 'linux') why.push('not a cloud worker');
      const adapters = (h.adapters ?? []) as AdapterCapabilities[];
      for (const p of providers) {
        const a = adapters.find((x) => x.provider === p);
        if (!a?.installed) why.push(`${p} not installed`);
        else if (a.authenticated === 'missing') why.push(`${p} not signed in`);
      }
      if (why.length === 0) {
        chosen = h;
        break;
      }
      reasons.push(`${h.name}: ${why.join(', ')}`);
    }
    if (!chosen) blockers.push(candidates.length ? `No eligible host — ${reasons.join('; ')}.` : 'No real host is enrolled.');

    const chosenAdapters = (chosen?.adapters ?? []) as AdapterCapabilities[];
    const providerAuth = chosen ? providers.map((provider) => ({ provider, authMethod: chosenAdapters.find((a) => a.provider === provider)?.authMethod ?? ('unknown' as const) })) : undefined;
    return { liveCapable: !!def && support.length === 0, blockers, hostId: chosen?.id, hostName: chosen?.name, authMethod: providerAuth?.[0]?.authMethod, ...(providerAuth ? { providerAuth } : {}) };
  }

  // ── Scheduling ───────────────────────────────────────────────────────────

  /**
   * Advance the DAG: every step whose dependencies have succeeded is queued
   * (agent → job), gated (human_approval → hash-bound approval for the exact
   * push it unlocks), or — once its grant exists — dispatched (git_push → job).
   */
  async enqueueReady(t: Tx, runId: string, hostId: string): Promise<void> {
    const [run] = await t.select().from(runs).where(eq(runs.id, runId)).limit(1);
    if (!run) throw new AppError('unknown_run', `Run ${runId} not found`, 404);
    const def = this.definitionFor(run);
    const projection = run.projection as RunProjection;
    const existing = await t.select().from(jobs).where(eq(jobs.runId, runId));
    const queued = new Set(existing.map((j) => j.stepKey));
    const config = run.config as { timeoutMinutes?: number; allowedPaths?: string[] };
    for (const step of def.steps) {
      if (queued.has(step.id)) continue;
      if (!step.needs.every((n) => projection.steps[n]?.status === 'succeeded')) continue;

      if (step.type === 'human_approval') {
        await this.requestPushApproval(t, run, def, step.id, hostId, existing);
        continue;
      }
      let push: JobSpec['push'];
      let stepRunId = newId('stp');
      if (step.type === 'git_push') {
        const [approval] = await t.select().from(approvals).where(and(eq(approvals.runId, runId), eq(approvals.status, 'granted')));
        const descriptor = approval?.detail ? ((approval.detail as { descriptor?: OperationDescriptor }).descriptor) : undefined;
        if (!approval || !descriptor || (approval.detail as { stepKey?: string }).stepKey !== step.requiresApproval) continue;
        const args = descriptor.arguments as { branch: string; commit: string };
        push = { branch: args.branch, commit: args.commit, approvalId: approval.id };
        stepRunId = descriptor.stepRunId!;
      } else if (step.type !== 'agent') {
        continue;
      }
      const jobId = newId('job');
      const context = step.type === 'agent' && step.sideEffectClass === 'repo-write' ? await this.upstreamContext(t, runId) : [];
      const spec: JobSpec = JobSpecSchema.parse({
        jobId,
        kind: step.type === 'git_push' ? 'git_push' : 'agent',
        runId,
        stepKey: step.id,
        stepRunId,
        label: step.label,
        provider: step.provider,
        projectId: run.projectId,
        goal: run.goal,
        sideEffectClass: step.sideEffectClass,
        timeoutMinutes: Math.min(step.timeoutMinutes, config.timeoutMinutes ?? step.timeoutMinutes),
        correlationId: run.correlationId ?? undefined,
        attempt: 1,
        allowedPaths: config.allowedPaths ?? [],
        context,
        push,
      });
      await ingestEventsTx(t, [this.schedulerEvent(run.id, 'step.ready', { stepKey: step.id, label: step.label, jobId }, { stepRunId, hostId, provider: step.provider })], this.ingestOpts);
      await t.insert(jobs).values({ id: jobId, runId, stepKey: step.id, stepRunId, hostId, provider: step.provider ?? 'none', projectId: run.projectId, status: 'queued', spec, createdAt: new Date().toISOString() });
    }
  }

  /** The approval shows — and its hash binds — the exact remote, branch and commit the host will push. */
  private async requestPushApproval(t: Tx, run: typeof runs.$inferSelect, def: WorkflowDefinition, gateKey: string, hostId: string, existing: JobRow[]): Promise<void> {
    const eventId = `evt_${run.id}_${gateKey}_requested`;
    const [already] = await t.select({ id: approvals.id }).from(approvals).where(eq(approvals.id, `apr_${eventId.replace(/^evt_/, '')}`)).limit(1);
    if (already || !this.approvals) return;
    const pushStep = def.steps.find((s) => s.requiresApproval === gateKey);
    const writer = existing.find((j) => j.status === 'succeeded' && (j.outcome as JobFinishInput | null)?.branch);
    const outcome = writer?.outcome as JobFinishInput | undefined;
    const [project] = await t.select().from(projects).where(eq(projects.id, run.projectId)).limit(1);
    if (!pushStep || !outcome?.branch || !outcome.repoCommit || !project?.repoRoot) {
      await ingestEventsTx(t, [this.schedulerEvent(run.id, 'run.failed', { reason: !project?.repoRoot ? 'This project has no remote to push to; the branch stays local.' : 'No committed branch to approve.' })], this.ingestOpts);
      return;
    }
    const descriptor = gitPushDescriptor({ runId: run.id, stepRunId: newId('stp'), hostId, projectId: run.projectId, remote: project.repoRoot, branch: outcome.branch, commit: outcome.repoCommit });
    await this.approvals.request(
      {
        runId: run.id,
        stepRunId: `${run.id}:${gateKey}`,
        stepKey: gateKey,
        hostId,
        descriptor,
        riskLevel: 'medium',
        requestedBy: `run:${run.id}`,
        ttlMs: LIVE_APPROVAL_TTL_MS,
        simulated: false,
        eventId,
        correlationId: run.correlationId ?? undefined,
        rationale: `Push ${outcome.branch} (${outcome.repoCommit.slice(0, 12)}, ${outcome.changedFiles?.length ?? '?'} files) to ${normalizeRemote(project.repoRoot)}. ${checksLine(outcome.checks)} No force push, no PR, no merge.`,
      },
      t,
    );
  }

  /** Plans written upstream become the implement step's (untrusted) context. */
  private async upstreamContext(t: Tx, runId: string): Promise<JobSpec['context']> {
    const rows = await t.select().from(artifacts).where(and(eq(artifacts.runId, runId), eq(artifacts.kind, 'plan')));
    return rows.slice(-2).map((a) => ({ name: a.name, kind: a.kind, content: (a.content ?? '').slice(0, JOB_CONTEXT_MAX_BYTES) }));
  }

  /** Owner decided on a live gate: continue to the push, or stop with the branch kept local. */
  async onApprovalDecision(approval: Approval): Promise<void> {
    if (approval.simulated) return;
    const [run] = await this.db.select().from(runs).where(eq(runs.id, approval.runId)).limit(1);
    if (!run || run.simulated || !run.hostId || ['succeeded', 'failed', 'cancelled'].includes(run.status)) return;
    await this.db.transaction(async (t) => {
      if (approval.status === 'granted') await this.enqueueReady(t, run.id, run.hostId!);
      else await ingestEventsTx(t, [this.schedulerEvent(run.id, 'run.cancelled', { reason: `Push ${approval.status}; the committed branch stays local in the disposable clone.` })], this.ingestOpts);
    });
    this.onCommitted();
  }

  /**
   * Host-side grant check for a push job: the host sends the descriptor it
   * derived from the real repository; the single-use grant is verified
   * against it and burned atomically.
   */
  async consumePushGrant(hostId: string, jobId: string, leaseToken: string, attempted: unknown): Promise<{ ok: true; grantId: string }> {
    const job = await this.requireLease(hostId, jobId, leaseToken);
    const spec = JobSpecSchema.parse(job.spec);
    if (spec.kind !== 'git_push' || !spec.push || !this.approvals) throw new AppError('not_a_push_job', 'This job does not push', 422);
    const descriptor = attempted as OperationDescriptor;
    const result = await this.approvals.consumeGrant(spec.push.approvalId, descriptor, `host:${hostId}`);
    if (!result.ok) throw new AppError('grant_rejected', `Push grant rejected: ${result.reason}`, 403);
    return result;
  }

  // ── Host-facing ──────────────────────────────────────────────────────────

  async claim(hostId: string): Promise<JobClaimResponse> {
    const [host] = await this.db.select().from(hosts).where(eq(hosts.id, hostId)).limit(1);
    if (!host?.executionEnabled) return { job: null };
    const leaseToken = `chl_${randomBytes(24).toString('base64url')}`;
    const leaseExpiresAt = new Date(Date.now() + LEASE_TTL_MS).toISOString();
    const claimed = await this.db.transaction(async (t) => {
      const [job] = await t.select().from(jobs).where(and(eq(jobs.hostId, hostId), eq(jobs.status, 'queued'), eq(jobs.cancelRequested, false))).orderBy(asc(jobs.createdAt)).limit(1).for('update');
      if (!job) return null;
      await t.update(jobs).set({ status: 'leased', leaseTokenHash: sha256(leaseToken), leaseExpiresAt, claimedAt: new Date().toISOString() }).where(eq(jobs.id, job.id));
      await ingestEventsTx(t, [this.schedulerEvent(job.runId, 'step.leased', { stepKey: job.stepKey, jobId: job.id, leaseExpiresAt }, { stepRunId: job.stepRunId, hostId, provider: job.provider })], this.ingestOpts);
      if (((await t.select({ status: runs.status }).from(runs).where(eq(runs.id, job.runId)))[0]?.status ?? '') === 'queued') {
        await ingestEventsTx(t, [this.schedulerEvent(job.runId, 'run.started', { host: hostId }, { hostId })], this.ingestOpts);
      }
      await audit(t, { principal: `host:${hostId}`, action: 'job.claim', target: job.id, outcome: 'allowed', detail: { runId: job.runId, stepKey: job.stepKey } });
      return job;
    });
    if (!claimed) return { job: null };
    this.onCommitted();
    return { job: JobSpecSchema.parse(claimed.spec), leaseToken, leaseExpiresAt };
  }

  /** Validate and ingest a batch of host events for a leased job. Any violation rejects the whole batch. */
  async ingestHostEvents(hostId: string, jobId: string, leaseToken: string, rawEvents: unknown[]): Promise<{ accepted: number }> {
    const job = await this.requireLease(hostId, jobId, leaseToken);
    const events: RunEventInput[] = [];
    for (const raw of rawEvents) {
      const parsed = RunEventInputSchema.safeParse(raw);
      if (!parsed.success) throw await this.reject(hostId, job, 'invalid_event', 'Event failed schema validation');
      const e = parsed.data;
      const violation =
        e.runId !== job.runId ? 'runId does not match the leased job'
        : e.stepRunId !== job.stepRunId ? 'stepRunId does not match the leased job'
        : e.hostId !== hostId ? 'hostId does not match the authenticated host'
        : e.simulated ? 'live jobs cannot report simulated events'
        : e.source !== 'adapter' && e.source !== 'runtime' ? `source "${e.source}" is reserved for the control plane`
        : !e.id.startsWith(`${job.id}_`) ? 'event ids must be namespaced by the job id'
        : e.provider && e.provider !== job.provider ? 'provider does not match the job'
        : !HOST_EVENT_TYPES.has(e.type) ? `hosts may not emit ${e.type}`
        : e.type === 'cost.observed' && e.payload.provenance === 'billed' ? 'hosts may not report billed cost in v0'
        : null;
      if (violation) throw await this.reject(hostId, job, 'event_rejected', violation);
      events.push({ ...e, payload: { ...e.payload, stepKey: job.stepKey } });
    }
    await this.db.transaction(async (t) => {
      await ingestEventsTx(t, events, this.ingestOpts);
      const set: Partial<JobRow> = { leaseExpiresAt: new Date(Date.now() + LEASE_TTL_MS).toISOString() };
      if (events.some((e) => e.type === 'step.started') && job.status === 'leased') set.status = 'running';
      await t.update(jobs).set(set).where(eq(jobs.id, job.id));
    });
    this.onCommitted();
    return { accepted: events.length };
  }

  async addArtifact(hostId: string, jobId: string, leaseToken: string, raw: unknown): Promise<{ artifactId: string }> {
    const job = await this.requireLease(hostId, jobId, leaseToken);
    const input = JobArtifactInputSchema.parse(raw);
    const artifactId = newId('art');
    const createdAt = new Date().toISOString();
    await this.db.transaction(async (t) => {
      await t.insert(artifacts).values({ id: artifactId, runId: job.runId, stepRunId: job.stepRunId, kind: input.kind, name: input.name, content: input.content, sha256: sha256(input.content), size: Buffer.byteLength(input.content), simulated: false, createdAt });
      await ingestEventsTx(t, [this.schedulerEvent(job.runId, 'artifact.created', { stepKey: job.stepKey, name: input.name, kind: input.kind, artifactId, size: Buffer.byteLength(input.content), untrusted: true }, { stepRunId: job.stepRunId, hostId, provider: job.provider, source: 'runtime' })], this.ingestOpts);
    });
    this.onCommitted();
    return { artifactId };
  }

  async finish(hostId: string, jobId: string, leaseToken: string, raw: unknown): Promise<{ status: string }> {
    const job = await this.requireLease(hostId, jobId, leaseToken);
    const input = JobFinishInputSchema.parse(raw);
    const status = input.outcome === 'succeeded' ? 'succeeded' : input.outcome === 'cancelled' ? 'cancelled' : 'failed';
    await this.db.transaction(async (t) => {
      await t.update(jobs).set({ status, outcome: input, finishedAt: new Date().toISOString(), leaseTokenHash: null, leaseExpiresAt: null }).where(eq(jobs.id, job.id));
      const meta = { stepRunId: job.stepRunId, hostId, provider: job.provider, source: 'runtime' as const };
      if (status === 'cancelled') {
        await ingestEventsTx(t, [this.schedulerEvent(job.runId, 'run.cancelled', { reason: input.reason ?? 'Cancelled by owner; the host stopped the agent process.' }, { hostId })], this.ingestOpts);
      } else {
        const payload = { stepKey: job.stepKey, exitCode: input.exitCode ?? undefined, outcome: input.outcome, reason: input.reason, repoCommit: input.repoCommit, branch: input.branch, changedFiles: input.changedFiles?.length, pushed: input.pushed };
        await ingestEventsTx(t, [this.schedulerEvent(job.runId, status === 'succeeded' ? 'step.completed' : 'step.failed', payload, meta)], this.ingestOpts);
        await this.advance(t, job.runId, hostId, input.reason);
      }
      await audit(t, { principal: `host:${hostId}`, action: 'job.finish', target: job.id, outcome: 'allowed', detail: { outcome: input.outcome, exitCode: input.exitCode } });
    });
    this.onCommitted();
    return { status };
  }

  /**
   * Renew leases for jobs the host says it is running; report owner
   * cancellations, and jobs it no longer holds (reconciliation after a lapse).
   */
  async onHeartbeat(hostId: string, runningJobIds: string[]): Promise<{ cancelJobs: string[]; revokedJobs: string[] }> {
    const running = runningJobIds.slice(0, 50);
    let revokedJobs: string[] = [];
    if (running.length) {
      const renewed = await this.db
        .update(jobs)
        .set({ leaseExpiresAt: new Date(Date.now() + LEASE_TTL_MS).toISOString() })
        .where(and(eq(jobs.hostId, hostId), inArray(jobs.id, running), inArray(jobs.status, ['leased', 'running'])))
        .returning({ id: jobs.id });
      const held = new Set(renewed.map((r) => r.id));
      revokedJobs = running.filter((id) => !held.has(id));
    }
    const cancel = await this.db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.hostId, hostId), eq(jobs.cancelRequested, true), inArray(jobs.status, ['leased', 'running'])));
    return { cancelJobs: cancel.map((c) => c.id), revokedJobs };
  }

  /**
   * Leases that lapse mean the host stopped proving liveness. The step becomes
   * unknown (never success) and is not retried — EVENTS_AND_WORKFLOWS.md §Idempotency.
   */
  async sweepExpiredLeases(now = new Date()): Promise<number> {
    const expired = await this.db.select().from(jobs).where(and(inArray(jobs.status, ['leased', 'running']), lt(jobs.leaseExpiresAt, now.toISOString())));
    for (const job of expired) {
      await this.db.transaction(async (t) => {
        await t.update(jobs).set({ status: 'lost', leaseTokenHash: null, finishedAt: now.toISOString() }).where(eq(jobs.id, job.id));
        await ingestEventsTx(t, [this.schedulerEvent(job.runId, 'host.disconnected', { hostId: job.hostId, reason: 'Lease expired without a heartbeat; the step outcome is unknown and will not be retried automatically.', jobId: job.id }, { hostId: job.hostId })], this.ingestOpts);
        await audit(t, { principal: 'scheduler', action: 'job.lease_expired', target: job.id, outcome: 'allowed', detail: { runId: job.runId } });
      });
    }
    if (expired.length) this.onCommitted();
    return expired.length;
  }

  async cancelRun(runId: string, principal: string): Promise<void> {
    await this.db.transaction(async (t) => {
      const open = await t.select().from(jobs).where(and(eq(jobs.runId, runId), inArray(jobs.status, ['queued', 'leased', 'running'])));
      const queued = open.filter((j) => j.status === 'queued');
      const active = open.filter((j) => j.status !== 'queued');
      if (queued.length) await t.update(jobs).set({ status: 'cancelled', finishedAt: new Date().toISOString() }).where(inArray(jobs.id, queued.map((j) => j.id)));
      if (active.length) {
        await t.update(jobs).set({ cancelRequested: true }).where(inArray(jobs.id, active.map((j) => j.id)));
        await ingestEventsTx(t, [this.schedulerEvent(runId, 'run.cancel_requested', { requestedBy: principal })], this.ingestOpts);
      } else {
        await ingestEventsTx(t, [this.schedulerEvent(runId, 'run.cancelled', { reason: 'Cancelled by owner before a host started it.' })], this.ingestOpts);
      }
      await audit(t, { principal, action: 'run.cancel', target: runId, outcome: 'allowed', detail: { queued: queued.length, active: active.length } });
    });
    this.onCommitted();
  }

  // ── Internals ────────────────────────────────────────────────────────────

  /** After a step finishes: fail the run, finish it, or queue newly unblocked steps. */
  private async advance(t: Tx, runId: string, hostId: string, reason?: string): Promise<void> {
    const [run] = await t.select().from(runs).where(eq(runs.id, runId)).limit(1);
    if (!run) return;
    const projection = run.projection as RunProjection;
    const def = this.definitionFor(run);
    const steps = def.steps.map((s) => projection.steps[s.id]?.status);
    if (steps.some((s) => s === 'failed')) {
      await ingestEventsTx(t, [this.schedulerEvent(runId, 'run.failed', { reason: reason ?? 'A step failed on the host.' })], this.ingestOpts);
    } else if (steps.every((s) => s === 'succeeded' || s === 'skipped')) {
      await ingestEventsTx(t, [this.schedulerEvent(runId, 'run.succeeded', { reason: 'All steps succeeded on a real host.' })], this.ingestOpts);
    } else {
      await this.enqueueReady(t, runId, hostId);
    }
  }

  private definitionFor(run: typeof runs.$inferSelect): WorkflowDefinition {
    const base = BUILTIN_WORKFLOWS[run.workflowId];
    if (!base) throw new AppError('unknown_workflow', `Workflow ${run.workflowId} is not published`, 422);
    return bindRoles(base, (run.config as { roles?: Record<string, never> }).roles ?? {});
  }

  private schedulerEvent(
    runId: string,
    type: RunEventType,
    payload: Record<string, unknown>,
    meta: { stepRunId?: string; hostId?: string; provider?: string; source?: 'scheduler' | 'runtime' } = {},
  ): RunEventInput {
    const e: RunEventInput = { id: newId('evt'), runId, type, occurredAt: new Date().toISOString(), source: meta.source ?? 'scheduler', correlationId: `corr_${runId}`, simulated: false, payload };
    if (meta.stepRunId) e.stepRunId = meta.stepRunId;
    if (meta.hostId) e.hostId = meta.hostId;
    // Push jobs have no provider; their table row carries a placeholder that is never an event provider.
    if (meta.provider && (PROVIDER_IDS as readonly string[]).includes(meta.provider)) e.provider = meta.provider as RunEventInput['provider'];
    return e;
  }

  private async requireLease(hostId: string, jobId: string, leaseToken: string): Promise<JobRow> {
    const [job] = await this.db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
    const valid = !!job && job.hostId === hostId && !!job.leaseTokenHash && !!leaseToken && safeEqual(job.leaseTokenHash, sha256(leaseToken)) && ['leased', 'running'].includes(job.status);
    if (!valid) {
      await audit(this.db, { principal: `host:${hostId}`, action: 'job.lease_check', target: jobId, outcome: 'denied', detail: { reason: job ? 'lease_invalid_or_finished' : 'unknown_job' } });
      throw new AppError('lease_invalid', 'Lease token is invalid, expired or belongs to another host', 403);
    }
    return job!;
  }

  private async reject(hostId: string, job: JobRow, code: string, message: string): Promise<AppError> {
    await audit(this.db, { principal: `host:${hostId}`, action: 'job.events', target: job.id, outcome: 'denied', detail: { code, message } });
    return new AppError(code, message, 422);
  }
}
