import type { ProviderId, RunEventType, SimulationScenario } from '@chaosmos/contracts';
import { seededRandom } from '../util';

/**
 * Deterministic event script for a SIMULATED parallel-code-review run.
 * Same runId + scenario → same beats, so a restarted control plane can resume
 * by skipping beats whose deterministic event ids already exist.
 */

export type Phase = 'pre' | 'granted' | 'closed';

export interface Beat {
  /** Delay before this beat, in ms at speed 1. */
  delayMs: number;
  type: RunEventType;
  stepKey?: string;
  provider?: ProviderId;
  payload: Record<string, unknown>;
  /** Special handling performed by the engine instead of a plain ingest. */
  action?: 'request_approval' | 'execute_with_grant';
  artifact?: { kind: 'plan' | 'patch' | 'review' | 'test-report' | 'summary'; name: string; content: string };
}

export interface ScriptContext {
  runId: string;
  goal: string;
  roles: { plan: ProviderId; implement: ProviderId; review: ProviderId };
  scenario: SimulationScenario;
}

const money = (r: () => number, min: number, max: number) => Math.round((min + r() * (max - min)) * 10_000) / 10_000;

export function buildScript(ctx: ScriptContext, phase: Phase): Beat[] {
  const r = seededRandom(`${ctx.runId}:${phase}`);
  const jitter = (base: number) => Math.round(base * (0.7 + r() * 0.6));
  const { plan, implement, review } = ctx.roles;

  if (phase === 'granted') {
    return [
      { delayMs: jitter(900), type: 'step.started', stepKey: 'propose_pr', payload: { label: 'Propose PR', note: 'SIMULATED — no repository host is contacted' } },
      { delayMs: jitter(700), type: 'tool.started', stepKey: 'propose_pr', action: 'execute_with_grant', payload: { tool: 'create_draft_pull_request', sideEffect: 'external-write' } },
      { delayMs: jitter(1100), type: 'tool.completed', stepKey: 'propose_pr', payload: { tool: 'create_draft_pull_request', result: 'simulated draft PR proposal recorded' } },
      {
        delayMs: jitter(400),
        type: 'artifact.created',
        stepKey: 'propose_pr',
        payload: { name: 'pr-proposal.md', kind: 'summary' },
        artifact: { kind: 'summary', name: 'pr-proposal.md', content: `# Draft PR proposal (SIMULATED)\n\nGoal: ${ctx.goal}\nBranch: chaosmos/${ctx.runId}\nNo external pull request was created.` },
      },
      { delayMs: jitter(500), type: 'step.completed', stepKey: 'propose_pr', payload: { status: 'succeeded' } },
      { delayMs: jitter(400), type: 'run.succeeded', payload: { reason: 'Draft PR proposal recorded (simulated)' } },
    ];
  }
  if (phase === 'closed') return [];

  const beats: Beat[] = [
    { delayMs: 0, type: 'run.queued', payload: { mode: 'simulated', reason: 'demo engine' } },
    { delayMs: jitter(900), type: 'run.started', payload: { host: 'host_mac_demo' } },
    { delayMs: jitter(800), type: 'step.started', stepKey: 'plan', provider: plan, payload: { label: 'Plan' } },
    { delayMs: jitter(1200), type: 'tool.started', stepKey: 'plan', provider: plan, payload: { tool: 'read_repository', sideEffect: 'read-only' } },
    { delayMs: jitter(1400), type: 'tool.completed', stepKey: 'plan', provider: plan, payload: { tool: 'read_repository' } },
    {
      delayMs: jitter(700),
      type: 'artifact.created',
      stepKey: 'plan',
      provider: plan,
      payload: { name: 'plan.md', kind: 'plan' },
      artifact: { kind: 'plan', name: 'plan.md', content: `# Plan (SIMULATED)\n\n1. Locate code relevant to: ${ctx.goal}\n2. Make the smallest safe change in an isolated worktree\n3. Independent review in a second worktree\n4. Run the test suite, then request approval for a draft PR` },
    },
    { delayMs: jitter(300), type: 'cost.observed', stepKey: 'plan', provider: plan, payload: { amount: money(r, 0.03, 0.14), currency: 'USD', provenance: 'estimated', basis: 'simulated token estimate — not a vendor bill' } },
    { delayMs: jitter(500), type: 'step.completed', stepKey: 'plan', provider: plan, payload: { status: 'succeeded' } },
    { delayMs: jitter(900), type: 'step.started', stepKey: 'implementation', provider: implement, payload: { label: 'Implement', worktree: `wt-${ctx.runId}-implementation` } },
    { delayMs: jitter(500), type: 'step.started', stepKey: 'independent_review', provider: review, payload: { label: 'Review', worktree: `wt-${ctx.runId}-review` } },
    { delayMs: jitter(1300), type: 'tool.started', stepKey: 'implementation', provider: implement, payload: { tool: 'apply_patch', sideEffect: 'repo-write' } },
    { delayMs: jitter(900), type: 'tool.started', stepKey: 'independent_review', provider: review, payload: { tool: 'read_diff', sideEffect: 'read-only' } },
  ];

  if (ctx.scenario === 'host_disconnect') {
    beats.push({ delayMs: jitter(1800), type: 'host.disconnected', payload: { hostId: 'host_mac_demo', lastHeartbeatAgoMs: 45_000, note: 'SIMULATED heartbeat loss — in-flight steps become unknown, nothing is retried' } });
    return beats;
  }

  if (ctx.scenario === 'step_failure') {
    beats.push(
      { delayMs: jitter(1600), type: 'tool.failed', stepKey: 'implementation', provider: implement, payload: { tool: 'apply_patch', error: 'patch did not apply cleanly (simulated)' } },
      { delayMs: jitter(500), type: 'step.failed', stepKey: 'implementation', provider: implement, payload: { exitCode: 1, reason: 'tool failure' } },
      { delayMs: jitter(900), type: 'tool.completed', stepKey: 'independent_review', provider: review, payload: { tool: 'read_diff' } },
      { delayMs: jitter(500), type: 'step.completed', stepKey: 'independent_review', provider: review, payload: { status: 'succeeded' } },
      { delayMs: jitter(500), type: 'run.failed', payload: { reason: 'Implementation step failed (exit 1); side-effecting steps are not retried automatically' } },
    );
    return beats;
  }

  beats.push(
    { delayMs: jitter(1500), type: 'tool.completed', stepKey: 'implementation', provider: implement, payload: { tool: 'apply_patch' } },
    {
      delayMs: jitter(400),
      type: 'artifact.created',
      stepKey: 'implementation',
      provider: implement,
      payload: { name: 'patch.diff', kind: 'patch' },
      artifact: { kind: 'patch', name: 'patch.diff', content: `--- a/src/feature.ts\n+++ b/src/feature.ts\n@@ -1,3 +1,5 @@\n // SIMULATED patch for: ${ctx.goal.slice(0, 60)}\n-export const enabled = false;\n+export const enabled = true;\n+// guarded by tests in tests/feature.test.ts` },
    },
    { delayMs: jitter(300), type: 'cost.observed', stepKey: 'implementation', provider: implement, payload: { amount: money(r, 0.08, 0.42), currency: 'USD', provenance: 'estimated', basis: 'simulated token estimate — not a vendor bill' } },
    { delayMs: jitter(400), type: 'step.completed', stepKey: 'implementation', provider: implement, payload: { status: 'succeeded' } },
    { delayMs: jitter(700), type: 'tool.completed', stepKey: 'independent_review', provider: review, payload: { tool: 'read_diff' } },
    {
      delayMs: jitter(400),
      type: 'artifact.created',
      stepKey: 'independent_review',
      provider: review,
      payload: { name: 'review.md', kind: 'review' },
      artifact: { kind: 'review', name: 'review.md', content: `# Independent review (SIMULATED)\n\n- Change is scoped to allowed paths\n- No secrets or network calls introduced\n- Suggest one additional edge-case test` },
    },
    { delayMs: jitter(300), type: 'cost.observed', stepKey: 'independent_review', provider: review, payload: { amount: null, currency: 'USD', provenance: 'unknown', basis: 'provider does not expose per-run usage (simulated)' } },
    { delayMs: jitter(400), type: 'step.completed', stepKey: 'independent_review', provider: review, payload: { status: 'succeeded' } },
    { delayMs: jitter(900), type: 'step.started', stepKey: 'verify', payload: { label: 'Verify' } },
    { delayMs: jitter(1600), type: 'test.completed', stepKey: 'verify', payload: { testCount: 12, passed: 12, failed: 0, suite: 'vitest (simulated)' } },
    {
      delayMs: jitter(300),
      type: 'artifact.created',
      stepKey: 'verify',
      payload: { name: 'test-results.json', kind: 'test-report' },
      artifact: { kind: 'test-report', name: 'test-results.json', content: JSON.stringify({ simulated: true, total: 12, passed: 12, failed: 0 }, null, 2) },
    },
    { delayMs: jitter(400), type: 'step.completed', stepKey: 'verify', payload: { status: 'succeeded' } },
    { delayMs: jitter(900), type: 'approval.requested', stepKey: 'request_approval', action: 'request_approval', payload: {} },
  );
  return beats;
}
