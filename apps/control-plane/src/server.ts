import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { and, asc, desc, eq, gt, gte, ilike, inArray, max, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  ApprovalDecisionInputSchema,
  HeartbeatInputSchema,
  HostEnrollInputSchema,
  JobEventsInputSchema,
  MissionInputSchema,
  type HeartbeatResponse,
  type StreamEnvelope,
} from '@chaosmos/contracts';
import { approvalGrants, approvals, artifacts, auditLog, idempotencyKeys, projects, runEvents, runs, stepRuns, type Db } from '@chaosmos/db';
import { bindRoles, BUILTIN_WORKFLOWS, validateWorkflow, type RunProjection } from '@chaosmos/orchestration';
import { POLICY_VERSION } from '@chaosmos/policy';
import type { AppConfig } from './config';
import { ApprovalService } from './services/approvals';
import type { EventBus } from './services/bus';
import { HostService } from './services/hosts';
import { JobService } from './services/jobs';
import type { IngestOptions } from './services/ingest';
import { rowToApproval, rowToArtifact, rowToAudit, rowToEvent, rowToRun } from './services/mappers';
import { createMission, liveExecutionBlockers } from './services/missions';
import type { OutboxDispatcher } from './services/outbox';
import { SimulationEngine } from './simulator/engine';
import { AppError, safeEqual } from './util';

type AuthKind = 'public' | 'owner' | 'host' | 'ticket';

declare module 'fastify' {
  interface FastifyContextConfig {
    auth?: AuthKind;
  }
  interface FastifyRequest {
    principal?: string;
  }
}

export interface ServerDeps {
  config: Pick<AppConfig, 'ownerToken' | 'demoMode' | 'realExecutionEnabled' | 'simSpeed'>;
  db: Db;
  driver: string;
  bus: EventBus;
  outbox: OutboxDispatcher;
  logger?: boolean | { level: string };
}

export interface BuiltServer {
  app: FastifyInstance;
  engine: SimulationEngine;
  approvalService: ApprovalService;
  hostService: HostService;
  jobService: JobService;
  ingestOpts: IngestOptions;
}

const OWNER = 'owner';

export function buildServer(deps: ServerDeps): BuiltServer {
  const { db, bus, outbox, config } = deps;
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 256 * 1024 });
  const ingestOpts: IngestOptions = { realExecutionEnabled: config.realExecutionEnabled };
  const committed = () => outbox.kick();
  const approvalService = new ApprovalService(db, ingestOpts, committed);
  const hostService = new HostService(db);
  const jobService = new JobService(db, ingestOpts, committed, approvalService);
  approvalService.onDecision((approval) => void jobService.onApprovalDecision(approval).catch((e) => app.log.error(e)));
  const missionDeps = { db, ingestOpts, onCommitted: committed, realExecutionEnabled: config.realExecutionEnabled, jobs: jobService };
  let engine!: SimulationEngine;
  const startMission = async (input: unknown, principal: string) => {
    const run = await createMission(missionDeps, input, principal);
    if (run.simulated) await engine.start(run.id);
    return run;
  };
  engine = new SimulationEngine(db, approvalService, ingestOpts, committed, config.simSpeed, startMission);

  // ── Authentication: every /api route declares who may call it ──────────────
  app.addHook('onRequest', async (req) => {
    const auth: AuthKind = req.routeOptions.config?.auth ?? (req.url.startsWith('/api/') ? 'owner' : 'public');
    if (auth === 'public' || auth === 'ticket') return;
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (auth === 'owner') {
      if (!token || !safeEqual(token, config.ownerToken)) throw new AppError('unauthorized', 'Owner authentication required', 401);
      req.principal = OWNER;
      return;
    }
    const hostId = (req.params as { id?: string }).id ?? '';
    if (!token || !hostId || !(await hostService.authenticate(hostId, token))) throw new AppError('unauthorized', 'Host credential invalid or revoked', 401);
    req.principal = `host:${hostId}`;
  });

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, _req, reply) => {
    if (err instanceof AppError) return reply.status(err.statusCode).send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err instanceof z.ZodError) return reply.status(422).send({ error: { code: 'invalid_request', message: 'Request validation failed', details: err.issues } });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: { code: 'bad_request', message: err.message } });
    app.log.error(err);
    return reply.status(500).send({ error: { code: 'internal', message: 'Internal error' } });
  });

  app.get('/healthz', { config: { auth: 'public' } }, async () => ({ ok: true, service: 'chaosmos-control-plane' }));

  // ── Meta ─────────────────────────────────────────────────────────────────
  app.get('/api/v1/meta', async () => ({
    demoMode: config.demoMode,
    realExecutionEnabled: config.realExecutionEnabled,
    liveBlockers: liveExecutionBlockers(config.realExecutionEnabled),
    simSpeed: config.simSpeed,
    autopilot: engine.autopilot,
    database: deps.driver,
    policyVersion: POLICY_VERSION,
    streamSubscribers: bus.subscriberCount,
  }));

  // ── Overview snapshot ────────────────────────────────────────────────────
  app.get('/api/v1/overview', async (req) => {
    const q = z.object({ windowHours: z.coerce.number().int().min(1).max(24 * 90).default(168) }).parse(req.query);
    const since = new Date(Date.now() - q.windowHours * 3_600_000).toISOString();
    const runRows = await db
      .select()
      .from(runs)
      .where(or(gte(runs.createdAt, since), inArray(runs.status, ['created', 'queued', 'running', 'waiting_for_approval', 'unknown'])))
      .orderBy(desc(runs.createdAt))
      .limit(500);
    const [cursorRow] = await db.select({ c: max(runEvents.cursor) }).from(runEvents);
    const recent = await db.select().from(runEvents).where(gte(runEvents.occurredAt, since)).orderBy(desc(runEvents.cursor)).limit(60);
    const cost = await db.select().from(runEvents).where(and(eq(runEvents.type, 'cost.observed'), gte(runEvents.occurredAt, since))).orderBy(asc(runEvents.cursor));
    const pending = await approvalService.list('pending');
    return {
      generatedAt: new Date().toISOString(),
      windowHours: q.windowHours,
      cursor: cursorRow?.c ?? 0,
      runs: runRows.map((r) => ({ ...(r.projection as RunProjection), projectId: r.projectId, mode: r.mode, goal: r.goal })),
      approvals: pending,
      hosts: await hostService.list(),
      recentEvents: recent.map((r) => ({ cursor: r.cursor, event: rowToEvent(r) })),
      costEvents: cost.map(rowToEvent),
    };
  });

  // ── Runs ─────────────────────────────────────────────────────────────────
  app.get('/api/v1/runs', async (req) => {
    const q = z
      .object({
        status: z.string().optional(),
        q: z.string().max(100).optional(),
        ids: z.string().max(4000).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
      })
      .parse(req.query);
    const conds = [];
    if (q.status) conds.push(inArray(runs.status, q.status.split(',')));
    if (q.q) conds.push(or(ilike(runs.goal, `%${q.q}%`), ilike(runs.id, `%${q.q}%`)));
    if (q.ids) conds.push(inArray(runs.id, q.ids.split(',').slice(0, 200)));
    const rows = await db.select().from(runs).where(conds.length ? and(...conds) : undefined).orderBy(desc(runs.createdAt)).limit(q.limit);
    return { runs: rows.map((r) => ({ run: rowToRun(r), projection: r.projection as RunProjection })) };
  });

  app.get('/api/v1/runs/:id', async (req) => {
    const { id } = req.params as { id: string };
    const [row] = await db.select().from(runs).where(eq(runs.id, id)).limit(1);
    if (!row) throw new AppError('not_found', `Run ${id} not found`, 404);
    const base = BUILTIN_WORKFLOWS[row.workflowId];
    const roles = (row.config as { roles?: Record<string, never> }).roles ?? {};
    return {
      run: rowToRun(row),
      config: row.config,
      projection: row.projection as RunProjection,
      steps: await db.select().from(stepRuns).where(eq(stepRuns.runId, id)).orderBy(asc(stepRuns.lastEventSequence)),
      approvals: (await db.select().from(approvals).where(eq(approvals.runId, id)).orderBy(asc(approvals.requestedAt))).map(rowToApproval),
      artifacts: (await db.select().from(artifacts).where(eq(artifacts.runId, id)).orderBy(asc(artifacts.createdAt))).map(rowToArtifact),
      workflow: base ? bindRoles(base, roles) : null,
    };
  });

  app.get('/api/v1/runs/:id/events', async (req) => {
    const { id } = req.params as { id: string };
    const q = z.object({ afterSequence: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(5000).default(1000) }).parse(req.query);
    const rows = await db
      .select()
      .from(runEvents)
      .where(and(eq(runEvents.runId, id), gt(runEvents.sequence, q.afterSequence)))
      .orderBy(asc(runEvents.sequence))
      .limit(q.limit);
    return { events: rows.map(rowToEvent), afterSequence: q.afterSequence };
  });

  app.get('/api/v1/runs/:id/stream', async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = z.object({ afterSequence: z.coerce.number().int().min(0).default(0) }).parse(req.query);
    const fromHeader = Number(req.headers['last-event-id']);
    const after = Number.isFinite(fromHeader) && fromHeader > 0 ? fromHeader : q.afterSequence;
    await streamSse(req, reply, bus, {
      after,
      key: (env) => env.event.sequence,
      filter: (env) => env.event.runId === id,
      replay: async (a) =>
        (await db.select().from(runEvents).where(and(eq(runEvents.runId, id), gt(runEvents.sequence, a))).orderBy(asc(runEvents.sequence)).limit(5000)).map((r) => ({
          cursor: r.cursor,
          event: rowToEvent(r),
        })),
    });
  });

  app.post('/api/v1/runs/:id/cancel', async (req) => {
    const { id } = req.params as { id: string };
    const [row] = await db.select().from(runs).where(eq(runs.id, id)).limit(1);
    if (!row) throw new AppError('not_found', `Run ${id} not found`, 404);
    if (['succeeded', 'failed', 'cancelled'].includes(row.status)) throw new AppError('already_terminal', `Run is already ${row.status}`, 409);
    if (!row.simulated) {
      await jobService.cancelRun(id, req.principal ?? OWNER);
      return { ok: true };
    }
    await engine.cancel(id, req.principal ?? OWNER);
    return { ok: true };
  });

  // ── Global ledger + stream ───────────────────────────────────────────────
  app.get('/api/v1/events', async (req) => {
    const q = z
      .object({ afterCursor: z.coerce.number().int().min(0).default(0), since: z.string().datetime({ offset: true }).optional(), limit: z.coerce.number().int().min(1).max(10000).default(2000) })
      .parse(req.query);
    const conds = [gt(runEvents.cursor, q.afterCursor)];
    if (q.since) conds.push(gte(runEvents.occurredAt, q.since));
    const rows = await db.select().from(runEvents).where(and(...conds)).orderBy(asc(runEvents.cursor)).limit(q.limit);
    return { events: rows.map((r) => ({ cursor: r.cursor, event: rowToEvent(r) })), nextCursor: rows.at(-1)?.cursor ?? q.afterCursor };
  });

  app.get('/api/v1/stream', async (req, reply) => {
    const q = z.object({ after: z.coerce.number().int().min(0).default(0) }).parse(req.query);
    const fromHeader = Number(req.headers['last-event-id']);
    const after = Number.isFinite(fromHeader) && fromHeader > 0 ? fromHeader : q.after;
    await streamSse(req, reply, bus, {
      after,
      key: (env) => env.cursor,
      filter: () => true,
      replay: async (a) =>
        (await db.select().from(runEvents).where(gt(runEvents.cursor, a)).orderBy(asc(runEvents.cursor)).limit(5000)).map((r) => ({ cursor: r.cursor, event: rowToEvent(r) })),
    });
  });

  // ── Missions ─────────────────────────────────────────────────────────────
  app.post('/api/v1/missions', async (req, reply) => {
    const key = req.headers['idempotency-key'];
    if (typeof key === 'string' && key.length > 0) {
      const [hit] = await db.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, `missions:${key}`)).limit(1);
      if (hit) return reply.status(hit.statusCode).send(hit.response);
    }
    const run = await startMission(req.body, req.principal ?? OWNER);
    const body = { run };
    if (typeof key === 'string' && key.length > 0) {
      await db.insert(idempotencyKeys).values({ key: `missions:${key}`, route: 'POST /missions', statusCode: 201, response: body }).onConflictDoNothing();
    }
    return reply.status(201).send(body);
  });

  /** Side-effect-free: would a live mission with these settings start, and on which host? */
  app.post('/api/v1/missions/preflight', async (req) => {
    const { projectId, workflowId, roles, hostPreference } = MissionInputSchema.shape;
    // Not strict: the composer sends its whole draft; only these fields matter.
    const input = z.object({ projectId, workflowId, roles, hostPreference }).parse(req.body);
    return { preflight: await jobService.preflight(input) };
  });

  app.get('/api/v1/projects', async () => ({
    projects: (await db.select().from(projects).orderBy(asc(projects.simulated), asc(projects.name))).map((p) => ({
      id: p.id,
      name: p.name,
      remote: p.repoRoot ?? undefined,
      simulated: p.simulated,
      localOnly: p.localOnly,
      allowedHosts: p.allowedHosts,
    })),
  }));

  // ── Approvals ────────────────────────────────────────────────────────────
  app.get('/api/v1/approvals', async (req) => {
    const q = z.object({ status: z.enum(['pending', 'granted', 'denied', 'expired']).optional() }).parse(req.query);
    return { approvals: await approvalService.list(q.status) };
  });

  app.get('/api/v1/approvals/:id', async (req) => {
    const { id } = req.params as { id: string };
    const approval = await approvalService.get(id);
    if (!approval) throw new AppError('not_found', `Approval ${id} not found`, 404);
    const [run] = await db.select().from(runs).where(eq(runs.id, approval.runId)).limit(1);
    const grants = await db.select({ id: approvalGrants.id }).from(approvalGrants).where(eq(approvalGrants.approvalId, id));
    const targets = [id, ...grants.map((g) => g.id)];
    const audit = await db.select().from(auditLog).where(inArray(auditLog.target, targets)).orderBy(desc(auditLog.occurredAt)).limit(20);
    return { approval, run: run ? rowToRun(run) : null, audit: audit.map(rowToAudit) };
  });

  app.post('/api/v1/approvals/:id/decision', async (req) => {
    const { id } = req.params as { id: string };
    const input = ApprovalDecisionInputSchema.parse(req.body);
    const { approval } = await approvalService.decide(id, input, req.principal ?? OWNER);
    return { approval };
  });

  // ── Hosts ────────────────────────────────────────────────────────────────
  app.get('/api/v1/hosts', async () => ({ hosts: await hostService.list() }));
  app.post('/api/v1/hosts/enrollment-tickets', async (req, reply) => reply.status(201).send(await hostService.createTicket(req.principal ?? OWNER)));
  app.post('/api/v1/hosts/enroll', { config: { auth: 'ticket' } }, async (req, reply) => reply.status(201).send(await hostService.enroll(HostEnrollInputSchema.parse(req.body))));
  app.post('/api/v1/hosts/:id/heartbeat', { config: { auth: 'host' } }, async (req) => {
    const { id } = req.params as { id: string };
    const input = HeartbeatInputSchema.parse(req.body);
    const host = await hostService.heartbeat(id, input);
    const body: HeartbeatResponse = { ok: true, status: host.status, ...(await jobService.onHeartbeat(id, input.runningSteps)) };
    return body;
  });
  // Live dispatch: the host pulls work and reports only for the job it leased.
  const lease = (req: FastifyRequest) => String(req.headers['x-chaosmos-lease'] ?? '');
  app.post('/api/v1/hosts/:id/jobs/claim', { config: { auth: 'host' } }, async (req) => jobService.claim((req.params as { id: string }).id));
  app.post('/api/v1/hosts/:id/jobs/:jobId/events', { config: { auth: 'host' } }, async (req) => {
    const { id, jobId } = req.params as { id: string; jobId: string };
    return jobService.ingestHostEvents(id, jobId, lease(req), JobEventsInputSchema.parse(req.body).events);
  });
  app.post('/api/v1/hosts/:id/jobs/:jobId/artifacts', { config: { auth: 'host' } }, async (req, reply) => {
    const { id, jobId } = req.params as { id: string; jobId: string };
    return reply.status(201).send(await jobService.addArtifact(id, jobId, lease(req), req.body));
  });
  app.post('/api/v1/hosts/:id/jobs/:jobId/grant', { config: { auth: 'host' } }, async (req) => {
    const { id, jobId } = req.params as { id: string; jobId: string };
    return jobService.consumePushGrant(id, jobId, lease(req), (req.body as { descriptor?: unknown })?.descriptor);
  });
  app.post('/api/v1/hosts/:id/jobs/:jobId/finish', { config: { auth: 'host' } }, async (req) => {
    const { id, jobId } = req.params as { id: string; jobId: string };
    return jobService.finish(id, jobId, lease(req), req.body);
  });
  app.post('/api/v1/hosts/:id/revoke', async (req) => {
    const { id } = req.params as { id: string };
    return { host: await hostService.revoke(id, req.principal ?? OWNER) };
  });

  // ── Artifacts, audit, workflows ──────────────────────────────────────────
  app.get('/api/v1/artifacts/:id', async (req) => {
    const { id } = req.params as { id: string };
    const [row] = await db.select().from(artifacts).where(eq(artifacts.id, id)).limit(1);
    if (!row) throw new AppError('not_found', `Artifact ${id} not found`, 404);
    return { artifact: rowToArtifact(row) };
  });

  app.get('/api/v1/audit', async (req) => {
    const q = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(req.query);
    return { entries: (await db.select().from(auditLog).orderBy(desc(auditLog.occurredAt)).limit(q.limit)).map(rowToAudit) };
  });

  app.get('/api/v1/workflows', async () => ({
    workflows: Object.values(BUILTIN_WORKFLOWS).map((w) => ({ definition: w, issues: validateWorkflow(w), published: true })),
  }));

  // ── Demo controls (simulation only) ─────────────────────────────────────
  app.post('/api/v1/demo/autopilot', async (req) => {
    if (!config.demoMode) throw new AppError('demo_disabled', 'DEMO_MODE is off', 409);
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    engine.setAutopilot(enabled);
    return { autopilot: engine.autopilot };
  });

  return { app, engine, approvalService, hostService, jobService, ingestOpts };
}

/**
 * SSE replay + tail through one endpoint (EVENTS_AND_WORKFLOWS.md §SSE):
 * subscribe first (buffering), replay strictly-after the cursor, flush the
 * buffer, then stream live — deduped on the cursor key so nothing repeats.
 */
async function streamSse(
  req: FastifyRequest,
  reply: FastifyReply,
  bus: EventBus,
  opts: { after: number; key: (env: StreamEnvelope) => number; filter: (env: StreamEnvelope) => boolean; replay: (after: number) => Promise<StreamEnvelope[]> },
): Promise<void> {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  let last = opts.after;
  let replaying = true;
  const buffered: StreamEnvelope[] = [];
  const send = (env: StreamEnvelope) => {
    const k = opts.key(env);
    if (k <= last) return;
    last = k;
    res.write(`id: ${k}\nevent: run-event\ndata: ${JSON.stringify(env)}\n\n`);
  };
  const unsubscribe = bus.subscribe((env) => {
    if (!opts.filter(env)) return;
    if (replaying) buffered.push(env);
    else send(env);
  });
  const ping = setInterval(() => res.write(`: ping\n\n`), 15_000);
  req.raw.on('close', () => {
    clearInterval(ping);
    unsubscribe();
  });
  res.write('retry: 3000\n\n');
  try {
    for (const env of await opts.replay(last)) send(env);
  } finally {
    replaying = false;
    buffered.sort((a, b) => opts.key(a) - opts.key(b)).forEach(send);
    res.write(`event: ready\ndata: ${JSON.stringify({ cursor: last })}\n\n`);
  }
}
