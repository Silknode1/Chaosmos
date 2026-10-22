import { and, eq, inArray } from 'drizzle-orm';
import type { Approval, MissionInput, ProviderId, RunEventInput, SimulationScenario } from '@chaosmos/contracts';
import { approvals as approvalsTable, artifacts, runEvents, runs, type Db } from '@chaosmos/db';
import type { OperationDescriptor } from '@chaosmos/policy';
import { sha256 } from '../util';
import type { ApprovalService } from '../services/approvals';
import { ingestEventsTx, type DbOrTx, type IngestOptions } from '../services/ingest';
import { buildScript, type Beat, type Phase, type ScriptContext } from './script';

export const SIM_HOST_ID = 'host_mac_demo';
export const SIM_APPROVAL_TTL_MS = 30 * 60_000;

export interface RunContext extends ScriptContext {
  projectId: string;
  correlationId?: string;
  /** Seeded history uses a longer TTL so its pending approvals stay actionable. */
  approvalTtlMs?: number;
}

/**
 * Drives SIMULATED runs through the exact ingest/approval paths live runs use.
 * Nothing here contacts a provider, host or repository: every event is
 * source "demo" + simulated:true and is rejected by policy otherwise.
 */
export class SimulationEngine {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly stopped = new Set<string>();
  private autopilotTimer?: NodeJS.Timeout;
  private autopilotOn = false;

  constructor(
    private readonly db: Db,
    private readonly approvals: ApprovalService,
    private readonly ingestOpts: IngestOptions,
    private readonly onCommitted: () => void,
    private readonly speed: number,
    private readonly createMission?: (input: MissionInput, principal: string) => Promise<{ id: string }>,
  ) {
    approvals.onDecision((approval, grant) => void this.handleDecision(approval, grant !== null));
  }

  get autopilot(): boolean {
    return this.autopilotOn;
  }

  async loadContext(runId: string): Promise<RunContext | null> {
    const [run] = await this.db.select().from(runs).where(eq(runs.id, runId)).limit(1);
    if (!run || !run.simulated) return null;
    const config = run.config as { roles?: ScriptContext['roles']; scenario?: SimulationScenario };
    return {
      runId: run.id,
      goal: run.goal,
      roles: config.roles ?? { plan: 'claude', implement: 'codex', review: 'gemini' },
      scenario: config.scenario ?? 'nominal',
      projectId: run.projectId,
      correlationId: run.correlationId ?? undefined,
    };
  }

  /** Start (or resume) the pre-approval phase in real time. */
  async start(runId: string): Promise<void> {
    const ctx = await this.loadContext(runId);
    if (!ctx) return;
    await this.schedule(ctx, 'pre');
  }

  stop(runId: string): void {
    this.stopped.add(runId);
    const t = this.timers.get(runId);
    if (t) clearTimeout(t);
    this.timers.delete(runId);
  }

  shutdown(): void {
    for (const id of [...this.timers.keys()]) this.stop(id);
    this.setAutopilot(false);
  }

  private async existingIds(runId: string): Promise<Set<string>> {
    const rows = await this.db.select({ id: runEvents.id }).from(runEvents).where(eq(runEvents.runId, runId));
    return new Set(rows.map((r) => r.id));
  }

  private async schedule(ctx: RunContext, phase: Phase): Promise<void> {
    const beats = buildScript(ctx, phase);
    const done = await this.existingIds(ctx.runId);
    this.stopped.delete(ctx.runId);
    let i = beats.findIndex((_, idx) => !done.has(beatId(ctx.runId, phase, idx)));
    if (i < 0) return;
    const next = () => {
      if (this.stopped.has(ctx.runId) || i >= beats.length) {
        this.timers.delete(ctx.runId);
        return;
      }
      const beat = beats[i]!;
      const idx = i;
      const timer = setTimeout(async () => {
        try {
          const cont = await this.emit(ctx, beat, phase, idx, new Date());
          this.onCommitted();
          i += 1;
          if (cont) next();
          else this.timers.delete(ctx.runId);
        } catch (err) {
          console.error(`[sim] ${ctx.runId} beat ${phase}/${idx} (${beat.type}) failed:`, (err as Error).message);
          this.timers.delete(ctx.runId);
        }
      }, beat.delayMs / this.speed);
      this.timers.set(ctx.runId, timer);
    };
    next();
  }

  /** Emit one beat. Returns false when the script must halt (e.g. grant rejected). */
  private async emit(ctx: RunContext, beat: Beat, phase: Phase, idx: number, at: Date, tx?: DbOrTx): Promise<boolean> {
    const id = beatId(ctx.runId, phase, idx);
    if (beat.action === 'request_approval') {
      await this.approvals.request(
        {
          runId: ctx.runId,
          stepRunId: `${ctx.runId}:request_approval`,
          stepKey: 'request_approval',
          hostId: SIM_HOST_ID,
          descriptor: prDescriptor(ctx),
          riskLevel: 'medium',
          requestedBy: 'scheduler',
          ttlMs: ctx.approvalTtlMs ?? SIM_APPROVAL_TTL_MS,
          simulated: true,
          eventId: id,
          correlationId: ctx.correlationId,
          rationale: 'Creating a pull request writes to an external system; policy requires a fresh owner approval.',
          at,
        },
        tx,
      );
      return true;
    }
    if (beat.action === 'execute_with_grant') {
      const approvalId = `apr_${ctx.runId}_pre_${String(preApprovalIndex(ctx)).padStart(2, '0')}`;
      const check = await this.approvals.consumeGrant(approvalId, prDescriptor(ctx), `host:${SIM_HOST_ID} (simulated)`, tx, at);
      if (!check.ok) {
        const halt: RunEventInput[] = [
          this.input(ctx, { delayMs: 0, type: 'tool.failed', stepKey: beat.stepKey, payload: { tool: beat.payload.tool, error: `grant rejected: ${check.reason}` } }, `${id}_rejected`, at),
          this.input(ctx, { delayMs: 0, type: 'step.failed', stepKey: beat.stepKey, payload: { reason: `approval grant rejected (${check.reason})` } }, `${id}_stepfail`, at),
          this.input(ctx, { delayMs: 0, type: 'run.failed', payload: { reason: `Host refused external write: ${check.reason}` } }, `${id}_runfail`, at),
        ];
        await this.write(halt, [], tx);
        return false;
      }
    }
    await this.write([this.input(ctx, beat, id, at)], beat.artifact ? [{ beat, eventId: id, at }] : [], tx);
    return !['run.succeeded', 'run.failed', 'run.cancelled', 'host.disconnected'].includes(beat.type);
  }

  private input(ctx: RunContext, beat: Beat, id: string, at: Date): RunEventInput {
    const isRunLevel = beat.type.startsWith('run.');
    return {
      id,
      runId: ctx.runId,
      ...(beat.stepKey ? { stepRunId: `${ctx.runId}:${beat.stepKey}` } : {}),
      ...(isRunLevel && beat.type !== 'run.started' ? {} : { hostId: SIM_HOST_ID }),
      ...(beat.provider ? { provider: beat.provider } : {}),
      type: beat.type,
      occurredAt: at.toISOString(),
      source: 'demo',
      ...(ctx.correlationId ? { correlationId: ctx.correlationId } : {}),
      simulated: true,
      payload: beat.stepKey ? { ...beat.payload, stepKey: beat.stepKey } : { ...beat.payload },
    };
  }

  private async write(events: RunEventInput[], arts: { beat: Beat; eventId: string; at: Date }[], tx?: DbOrTx): Promise<void> {
    const work = async (t: DbOrTx) => {
      await ingestEventsTx(t, events, this.ingestOpts);
      for (const a of arts) {
        const art = a.beat.artifact!;
        const runId = events[0]!.runId;
        await t
          .insert(artifacts)
          .values({
            id: `art_${a.eventId.replace(/^evt_/, '')}`,
            runId,
            stepRunId: a.beat.stepKey ? `${runId}:${a.beat.stepKey}` : null,
            kind: art.kind,
            name: art.name,
            content: art.content,
            sha256: sha256(art.content),
            size: Buffer.byteLength(art.content),
            simulated: true,
            createdAt: a.at.toISOString(),
          })
          .onConflictDoNothing();
      }
    };
    if (tx) await work(tx);
    else await this.db.transaction(work);
  }

  private async handleDecision(approval: Approval, granted: boolean): Promise<void> {
    if (!approval.simulated) return;
    const ctx = await this.loadContext(approval.runId);
    if (!ctx) return;
    if (granted) {
      await this.schedule(ctx, 'granted');
      return;
    }
    const reason = approval.status === 'expired' ? 'Approval expired before a decision' : `Approval denied by ${approval.decidedBy ?? 'owner'}`;
    await this.write([this.input(ctx, { delayMs: 0, type: 'run.cancelled', payload: { reason } }, `evt_${ctx.runId}_closed_00`, new Date())], []);
    this.onCommitted();
  }

  /** Cancel a simulated run on owner request. */
  async cancel(runId: string, principal: string): Promise<void> {
    const ctx = await this.loadContext(runId);
    if (!ctx) return;
    this.stop(runId);
    const at = new Date();
    await this.write(
      [
        this.input(ctx, { delayMs: 0, type: 'run.cancel_requested', payload: { requestedBy: principal } }, `evt_${runId}_cancel_req`, at),
        this.input(ctx, { delayMs: 0, type: 'run.cancelled', payload: { reason: `Cancelled by ${principal}` } }, `evt_${runId}_cancelled`, at),
      ],
      [],
    );
    this.onCommitted();
  }

  /**
   * Execute a whole run instantly with back-dated timestamps (seed history).
   * `decision` decides the approval as the demo-seed principal, or leaves it pending.
   */
  async executeInstant(ctx: RunContext, start: Date, decision: 'grant' | 'deny' | 'pending', timeScale = 12): Promise<void> {
    let t = start.getTime();
    await this.db.transaction(async (tx) => {
      const pre = buildScript(ctx, 'pre');
      for (let i = 0; i < pre.length; i++) {
        t += pre[i]!.delayMs * timeScale;
        await this.emit(ctx, pre[i]!, 'pre', i, new Date(t), tx);
      }
      const requested = pre.some((b) => b.action === 'request_approval');
      if (!requested || decision === 'pending') return;
      t += 6 * 60_000;
      const approvalId = `apr_${ctx.runId}_pre_${String(preApprovalIndex(ctx)).padStart(2, '0')}`;
      const { approval: decided } = await this.approvals.decide(
        approvalId,
        { decision: decision === 'grant' ? 'approve_once' : 'deny', argumentsHash: await this.hashFor(tx, approvalId), reason: 'demo seed history' },
        'demo-seed',
        { at: new Date(t), tx },
      );
      if (decision === 'grant') {
        const post = buildScript(ctx, 'granted');
        for (let i = 0; i < post.length; i++) {
          t += post[i]!.delayMs * timeScale;
          const cont = await this.emit(ctx, post[i]!, 'granted', i, new Date(t), tx);
          if (!cont) break;
        }
      } else {
        t += 2_000;
        await this.write([this.input(ctx, { delayMs: 0, type: 'run.cancelled', payload: { reason: `Approval denied by ${decided.decidedBy}` } }, `evt_${ctx.runId}_closed_00`, new Date(t))], [], tx);
      }
    });
  }

  private async hashFor(tx: DbOrTx, approvalId: string): Promise<string> {
    const [row] = await tx.select({ h: approvalsTable.argumentsHash }).from(approvalsTable).where(eq(approvalsTable.id, approvalId)).limit(1);
    if (!row) throw new Error(`approval ${approvalId} missing`);
    return row.h;
  }

  /** Resume simulated runs that were mid-flight when the process stopped. */
  async resumeAll(): Promise<number> {
    const active = await this.db
      .select({ id: runs.id, status: runs.status, projection: runs.projection })
      .from(runs)
      .where(and(eq(runs.simulated, true), inArray(runs.status, ['created', 'queued', 'running'])));
    for (const r of active) {
      const ctx = await this.loadContext(r.id);
      if (!ctx) continue;
      const approvals = (r.projection as { approvals?: Record<string, { status: string }> }).approvals ?? {};
      const granted = Object.values(approvals).some((a) => a.status === 'granted');
      await this.schedule(ctx, granted ? 'granted' : 'pre');
    }
    return active.length;
  }

  setAutopilot(on: boolean, intervalMs = 16_000): void {
    this.autopilotOn = on;
    if (this.autopilotTimer) clearInterval(this.autopilotTimer);
    this.autopilotTimer = undefined;
    if (!on || !this.createMission) return;
    const tick = async () => {
      const active = await this.db
        .select({ id: runs.id })
        .from(runs)
        .where(and(eq(runs.simulated, true), inArray(runs.status, ['created', 'queued', 'running', 'waiting_for_approval'])));
      if (active.length >= 3) return;
      await this.createMission!(randomMission(), 'system:autopilot');
    };
    void tick().catch((e) => console.error('[autopilot]', e));
    this.autopilotTimer = setInterval(() => void tick().catch((e) => console.error('[autopilot]', e)), intervalMs / this.speed);
    this.autopilotTimer.unref();
  }
}

export function beatId(runId: string, phase: Phase, idx: number): string {
  return `evt_${runId}_${phase}_${String(idx).padStart(2, '0')}`;
}

function preApprovalIndex(ctx: ScriptContext): number {
  return buildScript(ctx, 'pre').findIndex((b) => b.action === 'request_approval');
}

/** The exact operation an approver sees and the host later re-verifies. */
export function prDescriptor(ctx: { runId: string; goal: string; projectId: string }): OperationDescriptor {
  return {
    operation: 'propose_pull_request',
    runId: ctx.runId,
    stepRunId: `${ctx.runId}:propose_pr`,
    hostId: SIM_HOST_ID,
    workspaceId: `wt-${ctx.runId}-implementation`,
    resource: `repo:${ctx.projectId}`,
    arguments: { base: 'main', head: `chaosmos/${ctx.runId}`, title: ctx.goal.slice(0, 72), draft: true },
  };
}

const AUTOPILOT_GOALS = [
  'Add input validation to the checkout form',
  'Fix the flaky cart total test',
  'Extract price formatting into a shared util',
  'Add retry with backoff to the inventory client',
  'Add pagination to the orders table',
  'Harden CSV export escaping',
];

function randomMission(): MissionInput {
  const r = Math.random();
  const implement: ProviderId = r < 0.2 ? 'grok' : 'codex';
  const review: ProviderId = r > 0.8 ? 'grok' : 'gemini';
  const scenario: SimulationScenario = r < 0.12 ? 'step_failure' : 'nominal';
  return {
    goal: AUTOPILOT_GOALS[Math.floor(Math.random() * AUTOPILOT_GOALS.length)]!,
    projectId: 'proj_disposable_demo',
    workflowId: 'parallel-code-review',
    executionMode: 'simulated',
    runMode: 'parallel_roles',
    hostPreference: 'mac',
    roles: { plan: 'claude', implement, review },
    timeoutMinutes: 30,
    allowedPaths: ['src/', 'tests/'],
    scenario,
  };
}
