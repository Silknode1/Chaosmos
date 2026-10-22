import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { normalizeClaudeStreamLine } from '@chaosmos/adapters';
import type { AdapterCapabilities, RunEventInput } from '@chaosmos/contracts';
import { jobs, openDatabase, projects, runEvents, type DbHandle } from '@chaosmos/db';
import { findRepoRoot } from './config';
import { seedDemo } from './seed';
import { buildServer, type BuiltServer } from './server';
import { EventBus } from './services/bus';
import { OutboxDispatcher } from './services/outbox';

/**
 * Live dispatch contract: control plane ⇄ host daemon. The host here is the test
 * itself, replaying the recorded (redacted) Claude Code 2.1.306 stream — no
 * provider is contacted.
 */

const TOKEN = 'test-owner-token-live-0123456789abcdef012345';
const auth = { authorization: `Bearer ${TOKEN}` };
const PROJECT = { id: 'proj_silknode1_chaosmos', name: 'Silknode1/Chaosmos', remote: 'https://github.com/Silknode1/Chaosmos' };
const RECORDED = path.join(findRepoRoot(), 'packages/adapters/fixtures/claude/stream-json.recorded-2.1.306.jsonl');

let handle: DbHandle;
let built: BuiltServer;

const claude: AdapterCapabilities = {
  provider: 'claude',
  installed: true,
  version: '2.1.306',
  authenticated: 'ready',
  authMethod: 'subscription',
  supportedModes: ['headless'],
  structuredEvents: true,
  toolApprovalHandoff: true,
  resume: true,
  tokenUsage: 'estimated',
  supportsInterrupt: true,
  probedAt: new Date().toISOString(),
  probeMethod: 'test',
  notes: [],
};

interface TestHost {
  hostId: string;
  credential: string;
}

async function enroll(name: string): Promise<TestHost> {
  const t = (await built.app.inject({ method: 'POST', url: '/api/v1/hosts/enrollment-tickets', headers: auth })).json();
  const res = await built.app.inject({ method: 'POST', url: '/api/v1/hosts/enroll', payload: { ticket: t.ticket, name, kind: 'mac', os: 'darwin', arch: 'arm64', daemonVersion: '0.2.0' } });
  return res.json();
}

const hostHeaders = (h: TestHost, lease?: string) => ({ authorization: `Bearer ${h.credential}`, ...(lease ? { 'x-chaosmos-lease': lease } : {}) });

async function heartbeat(h: TestHost, opts: { execution?: boolean; projects?: unknown[]; running?: string[] } = {}) {
  const res = await built.app.inject({
    method: 'POST',
    url: `/api/v1/hosts/${h.hostId}/heartbeat`,
    headers: hostHeaders(h),
    payload: { daemonVersion: '0.2.0', resources: { cpus: 10, memoryBytes: 1, loadAvg1m: 0 }, runningSteps: opts.running ?? [], adapters: [claude], executionEnabled: opts.execution ?? true, projects: opts.projects ?? [PROJECT] },
  });
  expect(res.statusCode).toBe(200);
  return res.json() as { cancelJobs: string[] };
}

const mission = (over: Record<string, unknown> = {}) => ({ goal: 'Add a CONTRIBUTING.md for this repository', projectId: PROJECT.id, workflowId: 'readonly-plan', executionMode: 'live', hostPreference: 'mac', ...over });
const createLive = (over: Record<string, unknown> = {}) => built.app.inject({ method: 'POST', url: '/api/v1/missions', headers: auth, payload: mission(over) });
const claim = async (h: TestHost) => (await built.app.inject({ method: 'POST', url: `/api/v1/hosts/${h.hostId}/jobs/claim`, headers: hostHeaders(h) })).json();
const post = (h: TestHost, jobId: string, what: 'events' | 'artifacts' | 'finish', lease: string, payload: unknown) =>
  built.app.inject({ method: 'POST', url: `/api/v1/hosts/${h.hostId}/jobs/${jobId}/${what}`, headers: hostHeaders(h, lease), payload: payload as Record<string, unknown> });
const getRun = async (id: string) => (await built.app.inject({ method: 'GET', url: `/api/v1/runs/${id}`, headers: auth })).json();

function recordedEvents(job: { jobId: string; runId: string; stepRunId: string }, hostId: string): RunEventInput[] {
  const ctx = { runId: job.runId, stepRunId: job.stepRunId, hostId, simulated: false, idPrefix: job.jobId, counter: { next: 2 } };
  const started: RunEventInput = { id: `${job.jobId}_1`, runId: job.runId, stepRunId: job.stepRunId, hostId, type: 'step.started', occurredAt: new Date().toISOString(), source: 'runtime', simulated: false, provider: 'claude', payload: { worktree: '~/ChaosmosWorkspaces/worktrees/x/plan' } };
  return [started, ...readFileSync(RECORDED, 'utf8').split('\n').flatMap((l) => normalizeClaudeStreamLine(l, ctx))];
}

let hostA: TestHost;
let hostB: TestHost;

beforeAll(async () => {
  handle = await openDatabase({ dataDir: 'memory://' });
  const bus = new EventBus();
  const outbox = new OutboxDispatcher(handle.db, bus);
  built = buildServer({ config: { ownerToken: TOKEN, demoMode: true, realExecutionEnabled: true, simSpeed: 40 }, db: handle.db, driver: handle.driver, bus, outbox });
  await seedDemo(handle.db, built.engine, built.ingestOpts);
  hostA = await enroll('mac-a');
  hostB = await enroll('mac-b');
});

afterAll(async () => {
  built.engine.shutdown();
  await built.app.close();
  await handle.close();
});

describe('preflight', () => {
  it('explains every reason a live mission cannot start', async () => {
    await heartbeat(hostA, { execution: false, projects: [] });
    const pre = async (over: Record<string, unknown>) => (await built.app.inject({ method: 'POST', url: '/api/v1/missions/preflight', headers: auth, payload: mission(over) })).json().preflight;
    const p1 = await pre({ workflowId: 'parallel-code-review' });
    expect(p1.liveCapable).toBe(false);
    expect(p1.blockers.join(' ')).toMatch(/Verify.*tests step/);
    expect(p1.blockers.join(' ')).toMatch(/Review.*gemini, which has no live runner/);
    const p2 = await pre({ projectId: 'proj_disposable_demo' });
    expect(p2.blockers.join(' ')).toMatch(/simulation-only/);
    expect(p2.blockers.join(' ')).toMatch(/mac-a: .*daemon not started with --execute.*project not in its allowlist/);
    const created = await createLive();
    expect(created.statusCode).toBe(409);
    expect(created.json().error.details.blockers.length).toBeGreaterThan(0);
  });

  it('becomes ready once a host allowlists the project with execution on', async () => {
    await heartbeat(hostA);
    const pre = (await built.app.inject({ method: 'POST', url: '/api/v1/missions/preflight', headers: auth, payload: mission() })).json().preflight;
    expect(pre).toMatchObject({ liveCapable: true, blockers: [], hostId: hostA.hostId, authMethod: 'subscription' });
    const [proj] = await handle.db.select().from(projects).where(eq(projects.id, PROJECT.id));
    expect(proj).toMatchObject({ simulated: false, allowedHosts: [hostA.hostId] });
  });

  it('a real host cannot take over the simulated demo project', async () => {
    await heartbeat(hostB, { projects: [{ id: 'proj_disposable_demo', name: 'hijack' }] });
    const [demo] = await handle.db.select().from(projects).where(eq(projects.id, 'proj_disposable_demo'));
    expect(demo).toMatchObject({ simulated: true, name: 'Disposable demo repo' });
    await heartbeat(hostB, { execution: false, projects: [] });
  });
});

describe('live run end to end (recorded stream, no provider contacted)', () => {
  it('queues, leases to one host, ingests host events, stores the plan and succeeds', async () => {
    const created = await createLive();
    expect(created.statusCode).toBe(201);
    const runId = created.json().run.id as string;
    expect(created.json().run).toMatchObject({ simulated: false, mode: 'live' });

    expect((await claim(hostB)).job).toBeNull(); // assigned to host A only
    const claimed = await claim(hostA);
    expect(claimed.job).toMatchObject({ runId, stepKey: 'plan', provider: 'claude', sideEffectClass: 'read-only', projectId: PROJECT.id });
    expect(claimed.leaseToken).toMatch(/^chl_/);
    expect((await claim(hostA)).job).toBeNull(); // single lease

    const job = claimed.job;
    const lease = claimed.leaseToken as string;
    const events = recordedEvents(job, hostA.hostId);
    expect((await post(hostA, job.jobId, 'events', lease, { events })).json()).toEqual({ accepted: events.length });
    expect((await post(hostA, job.jobId, 'events', lease, { events })).statusCode).toBe(200); // replay is idempotent
    expect((await post(hostA, job.jobId, 'artifacts', lease, { name: 'plan.md', kind: 'plan', content: '## Plan\n- add CONTRIBUTING.md' })).statusCode).toBe(201);
    expect((await post(hostA, job.jobId, 'finish', lease, { outcome: 'succeeded', exitCode: 0, repoCommit: 'c4a5c73' })).json()).toEqual({ status: 'succeeded' });

    const detail = await getRun(runId);
    expect(detail.run).toMatchObject({ status: 'succeeded', simulated: false, hostId: hostA.hostId });
    expect(detail.projection.steps.plan).toMatchObject({ status: 'succeeded', provider: 'claude', toolCalls: 3, hostId: hostA.hostId });
    expect(detail.projection.cost).toMatchObject({ billed: 0, estimated: 0.0208786 });
    expect(detail.artifacts[0]).toMatchObject({ name: 'plan.md', kind: 'plan', simulated: false });
    const rows = await handle.db.select().from(runEvents).where(eq(runEvents.runId, runId));
    expect(rows.every((r) => !r.simulated)).toBe(true);
    expect(new Set(rows.map((r) => r.source))).toEqual(new Set(['scheduler', 'runtime', 'adapter']));
    expect(rows.filter((r) => r.type === 'step.completed').map((r) => r.source)).toEqual(['runtime']);

    // The lease dies with the job.
    expect((await post(hostA, job.jobId, 'events', lease, { events: [events[1]] })).statusCode).toBe(403);
  });
});

describe('host-side violations are refused and audited', () => {
  let job: { jobId: string; runId: string; stepRunId: string };
  let lease: string;
  let base: RunEventInput;

  beforeAll(async () => {
    expect((await createLive()).statusCode).toBe(201);
    const claimed = await claim(hostA);
    job = claimed.job;
    lease = claimed.leaseToken;
    base = { id: `${job.jobId}_1`, runId: job.runId, stepRunId: job.stepRunId, hostId: hostA.hostId, type: 'tool.started', occurredAt: new Date().toISOString(), source: 'adapter', simulated: false, provider: 'claude', payload: { tool: 'Read' } };
  });

  it('rejects a wrong lease token or another host', async () => {
    expect((await post(hostA, job.jobId, 'events', 'chl_wrong', { events: [base] })).statusCode).toBe(403);
    expect((await post(hostB, job.jobId, 'events', lease, { events: [{ ...base, hostId: hostB.hostId }] })).statusCode).toBe(403);
  });

  it.each([
    ['another run', { runId: 'run_demo_001' }],
    ['another host id', { hostId: 'host_mac_demo' }],
    ['a simulated flag', { simulated: true }],
    ['a reserved source', { source: 'scheduler' }],
    ['an un-namespaced id', { id: 'evt_spoofed_1' }],
    ['a run verdict', { type: 'run.succeeded' }],
    ['a step verdict', { type: 'step.completed' }],
    ['an approval', { type: 'approval.granted' }],
    ['a billed cost', { type: 'cost.observed', payload: { amount: 5, provenance: 'billed', currency: 'USD' } }],
  ])('rejects an event with %s', async (_label, patch) => {
    const res = await post(hostA, job.jobId, 'events', lease, { events: [{ ...base, ...patch }] });
    expect(res.statusCode).toBe(422);
    expect((await getRun(job.runId)).projection.steps.plan.status).toBe('leased');
  });

  it('a lapsed lease leaves the step unknown, never succeeded, and is not retried', async () => {
    const swept = await built.jobService.sweepExpiredLeases(new Date(Date.now() + 120_000));
    expect(swept).toBe(1);
    const detail = await getRun(job.runId);
    expect(detail.run.status).toBe('unknown');
    expect(detail.projection.steps.plan.status).toBe('unknown');
    const [row] = await handle.db.select().from(jobs).where(eq(jobs.id, job.jobId));
    expect(row?.status).toBe('lost');
    expect((await post(hostA, job.jobId, 'finish', lease, { outcome: 'succeeded', exitCode: 0 })).statusCode).toBe(403);
    expect((await claim(hostA)).job).toBeNull();
  });
});

describe('live cancellation', () => {
  it('cancels a queued job immediately', async () => {
    const runId = (await createLive()).json().run.id;
    expect((await built.app.inject({ method: 'POST', url: `/api/v1/runs/${runId}/cancel`, headers: auth })).statusCode).toBe(200);
    expect((await getRun(runId)).run.status).toBe('cancelled');
    expect((await claim(hostA)).job).toBeNull();
  });

  it('asks the host to stop a running job via the heartbeat, then records the cancellation', async () => {
    const runId = (await createLive()).json().run.id;
    const claimed = await claim(hostA);
    await built.app.inject({ method: 'POST', url: `/api/v1/runs/${runId}/cancel`, headers: auth });
    expect((await heartbeat(hostA, { running: [claimed.job.jobId] })).cancelJobs).toEqual([claimed.job.jobId]);
    await post(hostA, claimed.job.jobId, 'finish', claimed.leaseToken, { outcome: 'cancelled', exitCode: 130 });
    expect((await getRun(runId)).run.status).toBe('cancelled');
  });
});
