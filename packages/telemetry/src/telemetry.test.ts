import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RunEventSchema, type RunEvent } from '@chaosmos/contracts';
import { BUILTIN_WORKFLOWS, emptyRun, reduceEvents, type RunProjection } from '@chaosmos/orchestration';
import { computeKpis, costSeries } from './metrics';
import { formatShare, projectRouting } from './routing';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fixture: RunEvent[] = readFileSync(path.join(root, 'fixtures/demo-events.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => RunEventSchema.parse(JSON.parse(l)));

describe('routing projection', () => {
  it('renders the workflow skeleton with zero counts when nothing has run', () => {
    const p = projectRouting([]);
    expect(p.totalRuns).toBe(0);
    expect(p.unmappedRuns).toBe(0);
    expect(p.lanes).toEqual(['claude', 'codex', 'gemini']);
    expect(p.links.every((l) => l.count === 0)).toBe(true);
    expect(p.nodes.find((n) => n.id === 'deliver@codex')).toBeDefined();
  });

  it('derives link counts and denominators from the fixture run', () => {
    const run = { ...reduceEvents('run_demo_001', fixture), workflowId: 'parallel-code-review' };
    const p = projectRouting([run]);
    const link = (id: string) => p.links.find((l) => l.id === id);
    expect(link('intake@claude->plan@claude')?.count).toBe(1);
    expect(link('plan@claude->implementation@codex')?.count).toBe(1);
    expect(link('plan@claude->independent_review@gemini')?.count).toBe(1);
    expect(link('implementation@codex->verify@codex')?.count).toBe(1);
    expect(link('verify@gemini->request_approval@gemini')?.count).toBe(1);
    // Denied approval: no delivery, one exception transition per lane.
    expect(link('propose_pr@codex->deliver@codex')?.count).toBe(0);
    expect(link('request_approval@codex->exception')?.count).toBe(1);
    expect(p.nodes.find((n) => n.id === 'exception')?.count).toBe(1);
    expect(link('plan@claude->implementation@codex')?.denominator).toBe(1);
  });

  it('places a rebound provider on its own lane', () => {
    const run = { ...reduceEvents('run_demo_001', fixture.map((e) => (e.stepRunId === 'step_implementation_demo' ? { ...e, provider: 'grok' as const } : e))), workflowId: 'parallel-code-review' };
    const p = projectRouting([run]);
    expect(p.lanes).toContain('grok');
    expect(p.links.find((l) => l.id === 'plan@claude->implementation@grok')?.count).toBe(1);
  });

  it.each([undefined, 'does-not-exist'])('excludes a run with workflow ID %s', (workflowId) => {
    const run = { ...reduceEvents('run_demo_001', fixture), workflowId };
    const p = projectRouting([run]);
    expect(p.totalRuns).toBe(0);
    expect(p.unmappedRuns).toBe(1);
    expect(p.nodes.every((n) => n.count === 0)).toBe(true);
    expect(p.links.every((l) => l.count === 0)).toBe(true);
  });

  it('does not count runs of another known workflow as unmapped', () => {
    const run = { ...reduceEvents('run_demo_001', fixture), workflowId: 'plan-implement' };
    const p = projectRouting([run]);
    expect(p.totalRuns).toBe(0);
    expect(p.unmappedRuns).toBe(0);
  });

  it('resolves workflows and unmapped runs from an injected registry', () => {
    const registry = { 'custom-review': { ...BUILTIN_WORKFLOWS['parallel-code-review']!, id: 'custom-review' } };
    const custom = { ...reduceEvents('run_demo_001', fixture), workflowId: 'custom-review' };
    const builtin = { ...reduceEvents('run_demo_002', fixture), workflowId: 'parallel-code-review' };
    const p = projectRouting([custom, builtin], 'custom-review', registry);
    expect(p.totalRuns).toBe(1);
    expect(p.unmappedRuns).toBe(1);
    expect(p.links.find((l) => l.id === 'intake@claude->plan@claude')?.count).toBe(1);
    expect(() => projectRouting([], 'parallel-code-review', registry)).toThrow('Unknown workflow parallel-code-review');
  });

  it('only shows percentages with a meaningful denominator', () => {
    expect(formatShare(1, 1)).toBe('1/1');
    expect(formatShare(2, 2)).toBe('2/2');
    expect(formatShare(2, 3)).toBe('67%');
    expect(formatShare(0, 0)).toBe('0');
  });
});

describe('KPIs', () => {
  const mk = (id: string, status: RunProjection['status'], cost?: Partial<RunProjection['cost']>): RunProjection => ({
    ...emptyRun(id),
    status,
    simulated: true,
    cost: { ...emptyRun(id).cost, ...cost },
  });

  it('has no success rate without terminal runs and excludes cancelled from the base', () => {
    expect(computeKpis([mk('a', 'running')]).outcomes.successRate).toBeNull();
    const k = computeKpis([mk('a', 'succeeded'), mk('b', 'failed'), mk('c', 'cancelled'), mk('d', 'succeeded')]);
    expect(k.outcomes.successRate).toBeCloseTo(2 / 3);
    expect(k.outcomes.cancelled).toBe(1);
  });

  it('keeps unknown cost separate and flags simulated-only spend', () => {
    const k = computeKpis([mk('a', 'succeeded', { estimated: 0.5, observations: 2, unknownCount: 1 })]);
    expect(k.spend.estimated).toBe(0.5);
    expect(k.spend.billed).toBe(0);
    expect(k.spend.unknownCount).toBe(1);
    expect(k.spend.simulatedOnly).toBe(true);
  });

  it('builds a daily cost series that never sums unknown amounts', () => {
    const now = new Date('2026-10-21T12:00:00Z');
    const e = (amount: number | null, provenance: string): RunEvent => ({
      id: Math.random().toString(),
      runId: 'r',
      sequence: 1,
      type: 'cost.observed',
      occurredAt: '2026-10-21T08:00:00Z',
      ingestedAt: '2026-10-21T08:00:00Z',
      source: 'demo',
      simulated: true,
      payload: { amount, provenance },
    });
    const s = costSeries([e(0.2, 'estimated'), e(null, 'unknown'), e(9, 'billed')], 3, now);
    const today = s.at(-1)!;
    expect(today.estimated).toBeCloseTo(9.2); // simulated "billed" is demoted to estimated
    expect(today.billed).toBe(0);
    expect(today.unknownCount).toBe(1);
  });
});
