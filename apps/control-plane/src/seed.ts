import { readFileSync } from 'node:fs';
import path from 'node:path';
import { count, eq } from 'drizzle-orm';
import { RunEventSchema, type AdapterCapabilities, type MissionInput, type ProviderId, type SimulationScenario } from '@chaosmos/contracts';
import { hosts, projects, runs, workflows, workflowVersions, type Db } from '@chaosmos/db';
import { emptyRun, PARALLEL_CODE_REVIEW } from '@chaosmos/orchestration';
import { findRepoRoot } from './config';
import { ingestEventsTx, type IngestOptions } from './services/ingest';
import { createRunRecord } from './services/missions';
import type { SimulationEngine } from './simulator/engine';

export const DEMO_PROJECT_ID = 'proj_disposable_demo';

/**
 * Demo seed — everything here is SIMULATED and labeled as such:
 *  1. the disposable demo project + the published parallel-code-review workflow
 *  2. two simulated hosts from config/agent-capabilities.sample.json
 *  3. fixtures/demo-events.jsonl imported verbatim (run_demo_001)
 *  4. a deterministic week of simulated history so the routing map has shape
 * Idempotent: skipped once the demo project exists.
 */
export async function seedDemo(db: Db, engine: SimulationEngine, ingestOpts: IngestOptions, now = new Date()): Promise<{ seeded: boolean; runs: number }> {
  const [existing] = await db.select({ n: count() }).from(projects).where(eq(projects.id, DEMO_PROJECT_ID));
  if ((existing?.n ?? 0) > 0) return { seeded: false, runs: 0 };
  const root = findRepoRoot();

  await db.transaction(async (t) => {
    await t.insert(projects).values({ id: DEMO_PROJECT_ID, name: 'Disposable demo repo', sensitivity: 'internal', localOnly: true, allowedHosts: ['host_mac_demo', 'host_cloud_demo'], simulated: true });
    await t.insert(workflows).values({ id: PARALLEL_CODE_REVIEW.id, name: PARALLEL_CODE_REVIEW.name, latestVersion: PARALLEL_CODE_REVIEW.version });
    await t.insert(workflowVersions).values({ id: `${PARALLEL_CODE_REVIEW.id}@${PARALLEL_CODE_REVIEW.version}`, workflowId: PARALLEL_CODE_REVIEW.id, version: PARALLEL_CODE_REVIEW.version, definition: PARALLEL_CODE_REVIEW });

    const sample = JSON.parse(readFileSync(path.join(root, 'config/agent-capabilities.sample.json'), 'utf8')) as {
      hosts: { id: string; name: string; os: string; adapters: Record<string, unknown>[] }[];
    };
    for (const h of sample.hosts) {
      const adapters: AdapterCapabilities[] = h.adapters.map((a) => ({
        provider: a.provider as ProviderId,
        installed: false,
        authenticated: 'unknown',
        supportedModes: (a.modes as AdapterCapabilities['supportedModes']) ?? [],
        structuredEvents: Boolean(a.structuredEvents),
        toolApprovalHandoff: false,
        resume: false,
        tokenUsage: 'unknown',
        supportsInterrupt: false,
        probedAt: now.toISOString(),
        probeMethod: 'fixture: config/agent-capabilities.sample.json (not a host probe)',
        notes: ['SIMULATED host record — illustrative only'],
      }));
      await t.insert(hosts).values({
        id: h.id === 'host_local_demo' ? 'host_mac_demo' : h.id,
        name: h.name,
        kind: h.os === 'darwin' ? 'mac' : 'linux',
        os: h.os,
        arch: h.os === 'darwin' ? 'arm64' : 'x86_64',
        simulated: true,
        maxConcurrent: 2,
        adapters,
      });
    }
    // The original fixture refers to host_local_demo; keep it addressable.
    await t.insert(hosts).values({ id: 'host_local_demo', name: 'Mac Worker (Demo fixture)', kind: 'mac', os: 'darwin', arch: 'arm64', simulated: true, maxConcurrent: 2, adapters: [] });
  });

  await importFixture(db, root, ingestOpts);
  const n = await seedHistory(db, engine, ingestOpts, now);
  return { seeded: true, runs: n + 1 };
}

async function importFixture(db: Db, root: string, ingestOpts: IngestOptions): Promise<void> {
  const lines = readFileSync(path.join(root, 'fixtures/demo-events.jsonl'), 'utf8').split('\n').filter(Boolean);
  const events = lines.map((l) => RunEventSchema.parse(JSON.parse(l)));
  const first = events[0]!;
  await db.transaction(async (t) => {
    await t.insert(runs).values({
      id: first.runId,
      workflowId: 'parallel-code-review',
      workflowVersion: 1,
      projectId: DEMO_PROJECT_ID,
      goal: String(first.payload.goal ?? 'Demo fixture'),
      status: 'created',
      mode: 'simulated',
      simulated: true,
      correlationId: first.correlationId,
      config: { roles: { plan: 'claude', implement: 'codex', review: 'gemini' }, scenario: 'fixture', fixture: 'fixtures/demo-events.jsonl' },
      projection: emptyRun(first.runId),
      lastSequence: 0,
      createdAt: first.occurredAt,
    });
    // Sequences are re-assigned by ingest; the fixture is already 1..n in order,
    // which the import test asserts.
    await ingestEventsTx(
      t,
      events.map(({ sequence: _s, ingestedAt: _i, ...rest }) => rest),
      ingestOpts,
    );
  });
}

interface HistorySpec {
  goal: string;
  daysAgo: number;
  hour: number;
  roles: MissionInput['roles'];
  scenario: SimulationScenario;
  decision: 'grant' | 'deny' | 'pending';
}

const C = 'claude' as const;
const X = 'codex' as const;
const G = 'gemini' as const;
const K = 'grok' as const;

const HISTORY: HistorySpec[] = [
  { goal: 'Add input validation to the checkout form', daysAgo: 6, hour: 9, roles: { plan: C, implement: X, review: G }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Fix flaky cart total test', daysAgo: 6, hour: 14, roles: { plan: C, implement: X, review: G }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Extract price formatter into a shared util', daysAgo: 5, hour: 10, roles: { plan: C, implement: K, review: G }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Add retry with backoff to the inventory client', daysAgo: 5, hour: 16, roles: { plan: C, implement: X, review: G }, scenario: 'step_failure', decision: 'pending' },
  { goal: 'Document the webhook handler', daysAgo: 4, hour: 11, roles: { plan: C, implement: X, review: K }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Add pagination to the orders table', daysAgo: 4, hour: 15, roles: { plan: C, implement: X, review: G }, scenario: 'nominal', decision: 'deny' },
  { goal: 'Harden CSV export escaping', daysAgo: 3, hour: 9, roles: { plan: C, implement: X, review: G }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Add unit tests for discount rules', daysAgo: 3, hour: 13, roles: { plan: C, implement: K, review: G }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Remove dead feature-flag code', daysAgo: 3, hour: 17, roles: { plan: C, implement: X, review: G }, scenario: 'host_disconnect', decision: 'pending' },
  { goal: 'Add skeleton loading states to orders', daysAgo: 2, hour: 10, roles: { plan: C, implement: X, review: K }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Tighten CSP headers in the dev server', daysAgo: 2, hour: 15, roles: { plan: C, implement: X, review: G }, scenario: 'step_failure', decision: 'pending' },
  { goal: 'Normalize currency rounding in totals', daysAgo: 1, hour: 9, roles: { plan: C, implement: X, review: G }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Add keyboard shortcuts to the cart drawer', daysAgo: 1, hour: 13, roles: { plan: C, implement: C, review: G }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Upgrade lint config and fix warnings', daysAgo: 1, hour: 18, roles: { plan: C, implement: X, review: G }, scenario: 'nominal', decision: 'deny' },
  { goal: 'Cache product thumbnails in the storefront', daysAgo: 0, hour: -3, roles: { plan: C, implement: X, review: G }, scenario: 'nominal', decision: 'grant' },
  { goal: 'Add empty state to the saved-carts page', daysAgo: 0, hour: -2, roles: { plan: C, implement: X, review: G }, scenario: 'nominal', decision: 'pending' },
  { goal: 'Guard checkout against double submission', daysAgo: 0, hour: -1, roles: { plan: C, implement: K, review: G }, scenario: 'nominal', decision: 'pending' },
];

async function seedHistory(db: Db, engine: SimulationEngine, ingestOpts: IngestOptions, now: Date): Promise<number> {
  let i = 0;
  for (const spec of HISTORY) {
    i += 1;
    const start =
      spec.hour < 0
        ? new Date(now.getTime() + spec.hour * 3_600_000)
        : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - spec.daysAgo, spec.hour, 7 * i));
    const runId = `run_sim_${String(i).padStart(3, '0')}`;
    const input: MissionInput = {
      goal: spec.goal,
      projectId: DEMO_PROJECT_ID,
      workflowId: 'parallel-code-review',
      executionMode: 'simulated',
      runMode: 'parallel_roles',
      hostPreference: 'mac',
      roles: spec.roles,
      timeoutMinutes: 30,
      allowedPaths: ['src/', 'tests/'],
      scenario: spec.scenario,
    };
    await db.transaction((t) => createRunRecord(t, input, { runId, createdAt: start, ingestOpts, principal: 'demo-seed' }));
    await engine.executeInstant({ runId, goal: spec.goal, roles: spec.roles, scenario: spec.scenario, projectId: DEMO_PROJECT_ID, correlationId: `corr_${runId}`, approvalTtlMs: spec.decision === 'pending' ? 8 * 3_600_000 : undefined }, new Date(start.getTime() + 2_000), spec.decision, spec.hour < 0 ? 4 : 12);
  }
  return HISTORY.length;
}
