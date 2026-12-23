import type { ProviderId, Stage, StepStatus } from '@chaosmos/contracts';
import { STAGES } from '@chaosmos/contracts';
import type { RunProjection, WorkflowDefinition, WorkflowStep } from '@chaosmos/orchestration';
import { BUILTIN_WORKFLOWS } from '@chaosmos/orchestration';

/**
 * Operations routing map projection (DESIGN_SYSTEM §Routing visualization).
 *
 * Lanes follow artifact lineage: an agent step sits on its provider's lane;
 * non-agent steps (tests, approval, PR) inherit the lanes of their inputs.
 * Link widths are *counts of runs* that traversed the transition in scope —
 * never model confidence. Each link carries its denominator (runs that reached
 * the source node) so a percentage is never shown without its base.
 */

export type Lane = ProviderId | 'core';
export type NodeKind = 'intake' | 'step' | 'deliver' | 'exception';

export interface RoutingNode {
  id: string;
  kind: NodeKind;
  stage: Stage | 'exception';
  lane: Lane | 'exception';
  label: string;
  stepKey?: string;
  /** Runs that reached this node in scope. */
  count: number;
  /** Runs currently active (running / waiting) at this node. */
  active: number;
  failed: number;
  waiting: number;
  runIds: string[];
}

export interface RoutingLink {
  id: string;
  source: string;
  target: string;
  lane: Lane | 'exception';
  count: number;
  denominator: number;
  active: number;
  runIds: string[];
}

export interface RoutingProjection {
  workflowId: string;
  lanes: Lane[];
  stages: Stage[];
  nodes: RoutingNode[];
  links: RoutingLink[];
  totalRuns: number;
  /** Runs excluded because their workflow ID is missing or not a known workflow. */
  unmappedRuns: number;
}

const LANE_ORDER: Lane[] = ['claude', 'codex', 'gemini', 'grok', 'core'];
const FAILED: ReadonlySet<StepStatus> = new Set(['failed', 'lost', 'unknown']);
const ACTIVE: ReadonlySet<StepStatus> = new Set(['ready', 'leased', 'running', 'waiting_for_approval']);

function stepLanes(def: WorkflowDefinition, providerOf: (s: WorkflowStep) => ProviderId | undefined): Map<string, Lane[]> {
  const byId = new Map(def.steps.map((s) => [s.id, s]));
  const memo = new Map<string, Lane[]>();
  const lanesFor = (id: string): Lane[] => {
    const cached = memo.get(id);
    if (cached) return cached;
    const s = byId.get(id);
    if (!s) return ['core'];
    let lanes: Lane[];
    const p = providerOf(s);
    if (s.type === 'agent' && p) lanes = [p];
    else if (s.needs.length === 0) lanes = ['core'];
    else lanes = [...new Set(s.needs.flatMap(lanesFor))];
    lanes.sort((a, b) => LANE_ORDER.indexOf(a) - LANE_ORDER.indexOf(b));
    memo.set(id, lanes);
    return lanes;
  };
  for (const s of def.steps) lanesFor(s.id);
  return memo;
}

interface MutableNode extends RoutingNode {
  runSet: Set<string>;
}
interface MutableLink extends RoutingLink {
  runSet: Set<string>;
}

/** Workflow definitions by ID. Defaults to the built-ins; pass DB-backed definitions once they exist. */
export type WorkflowRegistry = Readonly<Record<string, WorkflowDefinition>>;

export function projectRouting(
  runs: readonly RunProjection[],
  workflowId = 'parallel-code-review',
  registry: WorkflowRegistry = BUILTIN_WORKFLOWS,
): RoutingProjection {
  const def = Object.hasOwn(registry, workflowId) ? registry[workflowId] : undefined;
  if (!def) throw new Error(`Unknown workflow ${workflowId}`);
  const scoped = runs.filter((r) => r.workflowId === workflowId);
  const unmappedRuns = runs.filter((r) => !r.workflowId || !Object.hasOwn(registry, r.workflowId)).length;

  const nodes = new Map<string, MutableNode>();
  const links = new Map<string, MutableLink>();
  const nodeId = (stepKey: string, lane: string) => `${stepKey}@${lane}`;
  const touchNode = (id: string, init: Omit<RoutingNode, 'count' | 'active' | 'failed' | 'waiting' | 'runIds'>) => {
    let n = nodes.get(id);
    if (!n) {
      n = { ...init, count: 0, active: 0, failed: 0, waiting: 0, runIds: [], runSet: new Set() };
      nodes.set(id, n);
    }
    return n;
  };
  const touchLink = (source: string, target: string, lane: Lane | 'exception') => {
    const id = `${source}->${target}`;
    let l = links.get(id);
    if (!l) {
      l = { id, source, target, lane, count: 0, denominator: 0, active: 0, runIds: [], runSet: new Set() };
      links.set(id, l);
    }
    return l;
  };

  // Seed the skeleton from the published definition so an empty scope still
  // renders the workflow's shape (with zero counts) instead of a blank canvas.
  const baseLanes = stepLanes(def, (s) => s.provider);
  const roots = def.steps.filter((s) => s.needs.length === 0);
  const sinks = def.steps.filter((s) => !def.steps.some((o) => o.needs.includes(s.id)));
  const seed = (lanesOf: Map<string, Lane[]>) => {
    for (const s of def.steps) {
      for (const lane of lanesOf.get(s.id) ?? ['core']) {
        touchNode(nodeId(s.id, lane), { id: nodeId(s.id, lane), kind: 'step', stage: s.stage, lane, label: s.label, stepKey: s.id });
      }
    }
    for (const r of roots) for (const lane of lanesOf.get(r.id) ?? []) {
      touchNode(nodeId('intake', lane), { id: nodeId('intake', lane), kind: 'intake', stage: 'intake', lane, label: 'Intake' });
      touchLink(nodeId('intake', lane), nodeId(r.id, lane), lane);
    }
    for (const s of def.steps) {
      const targetLanes = lanesOf.get(s.id) ?? [];
      for (const need of s.needs) {
        for (const sl of lanesOf.get(need) ?? []) {
          for (const tl of targetLanes) {
            if (s.type !== 'agent' && sl !== tl) continue;
            touchLink(nodeId(need, sl), nodeId(s.id, tl), tl);
          }
        }
      }
    }
    for (const t of sinks) for (const lane of lanesOf.get(t.id) ?? []) {
      touchNode(nodeId('deliver', lane), { id: nodeId('deliver', lane), kind: 'deliver', stage: 'deliver', lane, label: 'Delivered' });
      touchLink(nodeId(t.id, lane), nodeId('deliver', lane), lane);
    }
  };
  seed(baseLanes);
  touchNode('exception', { id: 'exception', kind: 'exception', stage: 'exception', lane: 'exception', label: 'Blocked / failed' });

  for (const run of scoped) {
    // Providers actually used by this run (missions can rebind roles).
    const providerFor = (s: WorkflowStep): ProviderId | undefined => run.steps[s.id]?.provider ?? s.provider;
    const lanes = stepLanes(def, providerFor);
    seed(lanes);

    const reached = (stepKey: string) => {
      const st = run.steps[stepKey];
      return !!st && st.status !== 'pending';
    };
    const mark = (id: string, status?: StepStatus) => {
      const n = nodes.get(id);
      if (!n || n.runSet.has(run.runId)) return;
      n.runSet.add(run.runId);
      n.count += 1;
      if (status && ACTIVE.has(status) && run.status !== 'unknown') n.active += 1;
      if (status === 'waiting_for_approval') n.waiting += 1;
      if (status && FAILED.has(status)) n.failed += 1;
    };
    const traverse = (source: string, target: string, lane: Lane | 'exception', targetStatus?: StepStatus) => {
      const l = links.get(`${source}->${target}`) ?? touchLink(source, target, lane);
      if (l.runSet.has(run.runId)) return;
      l.runSet.add(run.runId);
      l.count += 1;
      if (targetStatus && ACTIVE.has(targetStatus) && run.status !== 'unknown') l.active += 1;
    };

    for (const r of roots) for (const lane of lanes.get(r.id) ?? []) mark(nodeId('intake', lane));
    for (const s of def.steps) {
      if (!reached(s.id)) continue;
      const status = run.steps[s.id]?.status;
      const myLanes = lanes.get(s.id) ?? [];
      for (const lane of myLanes) mark(nodeId(s.id, lane), status);
      if (s.needs.length === 0) for (const lane of myLanes) traverse(nodeId('intake', lane), nodeId(s.id, lane), lane, status);
      for (const need of s.needs) {
        if (!reached(need)) continue;
        for (const sl of lanes.get(need) ?? []) for (const tl of myLanes) {
          if (s.type !== 'agent' && sl !== tl) continue;
          traverse(nodeId(need, sl), nodeId(s.id, tl), tl, status);
        }
      }
      if (status && (FAILED.has(status) || (status === 'cancelled' && run.status !== 'succeeded'))) {
        for (const lane of myLanes) traverse(nodeId(s.id, lane), 'exception', 'exception');
      }
    }
    if (run.status === 'succeeded') {
      for (const t of sinks) for (const lane of lanes.get(t.id) ?? []) {
        mark(nodeId('deliver', lane));
        traverse(nodeId(t.id, lane), nodeId('deliver', lane), lane);
      }
    }
    if (run.status === 'failed' || run.status === 'cancelled' || run.status === 'unknown') mark('exception');
  }

  // Denominators: runs that reached the link's source node.
  for (const l of links.values()) l.denominator = nodes.get(l.source)?.count ?? 0;

  const usedLanes = new Set<Lane>();
  for (const n of nodes.values()) if (n.lane !== 'exception') usedLanes.add(n.lane);
  const strip = <T extends { runSet: Set<string>; runIds: string[] }>(x: T) => {
    const { runSet, ...rest } = x;
    return { ...rest, runIds: [...runSet] };
  };
  return {
    workflowId,
    lanes: LANE_ORDER.filter((l) => usedLanes.has(l)),
    stages: [...STAGES],
    nodes: [...nodes.values()].map(strip),
    links: [...links.values()].map(strip),
    totalRuns: scoped.length,
    unmappedRuns,
  };
}

/** Percentages need a meaningful base; below this the UI shows "n of d" only. */
export const MIN_DENOMINATOR_FOR_PERCENT = 3;

export function formatShare(count: number, denominator: number): string {
  if (denominator <= 0) return '0';
  if (denominator < MIN_DENOMINATOR_FOR_PERCENT) return `${count}/${denominator}`;
  return `${Math.round((count / denominator) * 100)}%`;
}
