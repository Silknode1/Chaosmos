import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RunEventSchema, type RunEvent } from '@chaosmos/contracts';
import { applyEvent, emptyRun, reduceEvents } from './reducer';
import { PARALLEL_CODE_REVIEW, topologicalLayers, validateWorkflow, type WorkflowDefinition } from './workflow';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fixture: RunEvent[] = readFileSync(path.join(root, 'fixtures/demo-events.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => RunEventSchema.parse(JSON.parse(l)));

const ev = (seq: number, type: RunEvent['type'], extra: Partial<RunEvent> = {}): RunEvent => ({
  id: `e${seq}`,
  runId: 'r1',
  sequence: seq,
  type,
  occurredAt: new Date(Date.UTC(2026, 9, 21, 10, 0, seq)).toISOString(),
  ingestedAt: new Date(Date.UTC(2026, 9, 21, 10, 0, seq)).toISOString(),
  source: 'demo',
  simulated: true,
  payload: {},
  ...extra,
});

describe('run reducer', () => {
  it('projects the demo fixture: work done, PR approval denied, run cancelled', () => {
    const run = reduceEvents('run_demo_001', fixture);
    expect(run.status).toBe('cancelled');
    expect(run.simulated).toBe(true);
    expect(run.lastSequence).toBe(16);
    expect(run.steps.plan?.status).toBe('succeeded');
    expect(run.steps.plan?.provider).toBe('claude');
    expect(run.steps.implementation?.status).toBe('succeeded');
    expect(run.steps.implementation?.toolCalls).toBe(1);
    expect(run.steps.independent_review?.status).toBe('succeeded');
    expect(run.steps.verify?.status).toBe('succeeded');
    expect(run.tests).toEqual({ total: 4, passed: 4, failed: 0 });
    expect(run.steps.request_approval?.status).toBe('cancelled');
    expect(run.approvals.approval_demo_001?.status).toBe('denied');
    expect(run.steps.propose_pr).toBeUndefined();
  });

  it('is idempotent: duplicated and shuffled delivery yields the same projection', () => {
    const shuffled = [...fixture].reverse();
    const dupes = [...fixture, ...fixture.slice(3, 9)];
    expect(reduceEvents('run_demo_001', shuffled)).toEqual(reduceEvents('run_demo_001', fixture));
    expect(reduceEvents('run_demo_001', dupes)).toEqual(reduceEvents('run_demo_001', fixture));
  });

  it('ignores an event at or below the last applied sequence', () => {
    const a = applyEvent(emptyRun('r1'), ev(1, 'run.created', { payload: { goal: 'g', workflow: 'parallel-code-review' } }));
    const b = applyEvent(a, ev(1, 'run.failed'));
    expect(b).toBe(a);
  });

  it('host disconnect makes in-flight work unknown; reconnect alone does not restore it', () => {
    let run = emptyRun('r1');
    run = applyEvent(run, ev(1, 'run.created', { payload: { goal: 'g', workflow: 'parallel-code-review' } }));
    run = applyEvent(run, ev(2, 'run.started'));
    run = applyEvent(run, ev(3, 'step.started', { stepRunId: 'r1:plan', hostId: 'h1', payload: { stepKey: 'plan' } }));
    run = applyEvent(run, ev(4, 'host.disconnected', { hostId: 'h1' }));
    expect(run.status).toBe('unknown');
    expect(run.steps.plan?.status).toBe('unknown');
    run = applyEvent(run, ev(5, 'host.connected', { hostId: 'h1' }));
    expect(run.status).toBe('unknown');
    expect(run.steps.plan?.status).toBe('unknown');
  });

  it('never counts simulated or amount-less cost as billed', () => {
    let run = emptyRun('r1');
    run = applyEvent(run, ev(1, 'cost.observed', { payload: { amount: 1.5, provenance: 'billed' } }));
    run = applyEvent(run, ev(2, 'cost.observed', { payload: { amount: 0.25, provenance: 'estimated' } }));
    run = applyEvent(run, ev(3, 'cost.observed', { payload: { amount: null, provenance: 'unknown' } }));
    expect(run.cost.billed).toBe(0);
    expect(run.cost.estimated).toBe(1.75);
    expect(run.cost.unknownCount).toBe(1);
  });

  it('approval lifecycle moves the run in and out of waiting_for_approval', () => {
    let run = emptyRun('r1');
    run = applyEvent(run, ev(1, 'run.started'));
    run = applyEvent(run, ev(2, 'approval.requested', { stepRunId: 'r1:request_approval', payload: { approvalId: 'a1', operation: 'propose_pull_request', stepKey: 'request_approval' } }));
    expect(run.status).toBe('waiting_for_approval');
    expect(run.steps.request_approval?.status).toBe('waiting_for_approval');
    run = applyEvent(run, ev(3, 'approval.granted', { stepRunId: 'r1:request_approval', payload: { approvalId: 'a1', stepKey: 'request_approval' } }));
    expect(run.status).toBe('running');
    expect(run.approvals.a1?.status).toBe('granted');
  });
});

describe('workflow validation', () => {
  it('accepts the starter workflow and layers it topologically', () => {
    expect(validateWorkflow(PARALLEL_CODE_REVIEW)).toEqual([]);
    expect(topologicalLayers(PARALLEL_CODE_REVIEW)).toEqual([['plan'], ['implementation', 'independent_review'], ['verify'], ['request_approval'], ['propose_pr']]);
  });

  const mutate = (fn: (d: WorkflowDefinition) => void) => {
    const d = structuredClone(PARALLEL_CODE_REVIEW);
    fn(d);
    return validateWorkflow(d).map((i) => i.code);
  };

  it('detects cycles, unknown deps, missing gates, deploys and unbounded parallelism', () => {
    expect(mutate((d) => (d.steps[0]!.needs = ['propose_pr']))).toContain('cycle');
    expect(mutate((d) => d.steps[1]!.needs.push('nope'))).toContain('unknown_dependency');
    expect(mutate((d) => delete d.steps[5]!.requiresApproval)).toContain('missing_approval_gate');
    expect(mutate((d) => (d.steps[5]!.sideEffectClass = 'deploy'))).toContain('deploy_forbidden');
    expect(mutate((d) => (d.concurrency.maxParallelSteps = 12))).toContain('unbounded_parallelism');
    expect(mutate((d) => delete d.steps[1]!.provider)).toContain('missing_provider');
  });
});
