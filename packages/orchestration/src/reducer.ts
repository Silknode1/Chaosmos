import type {
  ApprovalStatus,
  CostProvenance,
  ProviderId,
  RiskLevel,
  RunEvent,
  RunStatus,
  Stage,
  StepStatus,
} from '@chaosmos/contracts';
import { TERMINAL_RUN_STATUSES } from '@chaosmos/contracts';
import { BUILTIN_WORKFLOWS, type WorkflowDefinition } from './workflow';

/**
 * Pure event → state projection for a single run. The control plane applies it
 * inside the ingest transaction; the browser re-applies it for replay. Both must
 * agree, so there is exactly one implementation.
 */

export interface StepProjection {
  stepKey: string;
  stepRunId: string;
  label: string;
  stage: Stage;
  provider?: ProviderId;
  hostId?: string;
  status: StepStatus;
  attempt: number;
  startedAt?: string;
  endedAt?: string;
  worktree?: string;
  exitCode?: number;
  toolCalls: number;
  toolFailures: number;
  lastSequence: number;
  lastEventType?: string;
}

export interface ApprovalProjection {
  approvalId: string;
  stepKey?: string;
  operation: string;
  risk: RiskLevel;
  status: ApprovalStatus;
  requestedAt: string;
  decidedAt?: string;
  reason?: string;
}

export interface CostTotals {
  /** Sum of vendor-billed observations (never includes simulated data). */
  billed: number;
  estimated: number;
  /** Count of observations whose amount is unknown — never summed as zero. */
  unknownCount: number;
  observations: number;
  currency: string;
}

export interface RunProjection {
  runId: string;
  goal?: string;
  workflowId?: string;
  status: RunStatus;
  simulated: boolean;
  cancelRequested: boolean;
  hostId?: string;
  hostConnected: boolean;
  createdAt?: string;
  startedAt?: string;
  endedAt?: string;
  lastSequence: number;
  lastEventAt?: string;
  lastEventType?: string;
  steps: Record<string, StepProjection>;
  approvals: Record<string, ApprovalProjection>;
  artifacts: { name: string; kind: string; stepKey?: string; sequence: number }[];
  tests?: { total: number; passed: number; failed: number };
  cost: CostTotals;
  outcomeReason?: string;
}

export function emptyRun(runId: string): RunProjection {
  return {
    runId,
    status: 'created',
    simulated: false,
    cancelRequested: false,
    hostConnected: true,
    lastSequence: 0,
    steps: {},
    approvals: {},
    artifacts: [],
    cost: { billed: 0, estimated: 0, unknownCount: 0, observations: 0, currency: 'USD' },
  };
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/**
 * Map an event to a workflow step key. Order: explicit payload.stepKey →
 * label match → step id embedded in stepRunId (e.g. "step_plan_demo").
 * The fallback exists for the original demo fixture, which predates stepKey.
 */
export function resolveStepKey(event: RunEvent, def: WorkflowDefinition | undefined): string | undefined {
  const explicit = str(event.payload.stepKey);
  if (explicit) return explicit;
  if (!event.stepRunId) return undefined;
  if (def) {
    const label = str(event.payload.label)?.toLowerCase();
    if (label) {
      const byLabel = def.steps.find((s) => s.label.toLowerCase() === label);
      if (byLabel) return byLabel.id;
    }
    const rid = event.stepRunId.toLowerCase();
    const byId = [...def.steps]
      .sort((a, b) => b.id.length - a.id.length)
      .find((s) => rid.includes(s.id) || rid.includes(s.label.toLowerCase().replace(/\s+/g, '_')));
    if (byId) return byId.id;
    // Heuristic tokens for "step_approval_demo" style ids.
    const typeToken = def.steps.find((s) => (s.type === 'human_approval' && rid.includes('approval')) || (s.type === 'tests' && rid.includes('verify')));
    if (typeToken) return typeToken.id;
  }
  return event.stepRunId;
}

function ensureStep(run: RunProjection, key: string, event: RunEvent, def: WorkflowDefinition | undefined): StepProjection {
  const existing = run.steps[key];
  if (existing) return existing;
  const stepDef = def?.steps.find((s) => s.id === key);
  const step: StepProjection = {
    stepKey: key,
    stepRunId: event.stepRunId ?? `${run.runId}:${key}`,
    label: stepDef?.label ?? str(event.payload.label) ?? key,
    stage: stepDef?.stage ?? 'build',
    provider: event.provider ?? stepDef?.provider,
    status: 'pending',
    attempt: 1,
    toolCalls: 0,
    toolFailures: 0,
    lastSequence: 0,
  };
  run.steps[key] = step;
  return step;
}

const TERMINAL_STEP: ReadonlySet<StepStatus> = new Set(['succeeded', 'failed', 'skipped', 'cancelled', 'lost']);
const ACTIVE_STEP: ReadonlySet<StepStatus> = new Set(['ready', 'leased', 'running', 'waiting_for_approval']);

export function isTerminalRun(status: RunStatus): boolean {
  return TERMINAL_RUN_STATUSES.has(status);
}

/**
 * Apply one event. Returns a new projection (the input is not mutated).
 * Events at or below lastSequence are ignored — replay and duplicate delivery
 * therefore cannot produce a second transition.
 */
export function applyEvent(prev: RunProjection, event: RunEvent, def?: WorkflowDefinition): RunProjection {
  if (event.runId !== prev.runId) throw new Error(`Event ${event.id} belongs to ${event.runId}, not ${prev.runId}`);
  if (event.sequence <= prev.lastSequence) return prev;

  const run: RunProjection = structuredClone(prev);
  const workflow = def ?? (run.workflowId ? BUILTIN_WORKFLOWS[run.workflowId] : undefined) ?? (str(event.payload.workflow) ? BUILTIN_WORKFLOWS[str(event.payload.workflow)!] : undefined);
  run.lastSequence = event.sequence;
  run.lastEventAt = event.occurredAt;
  run.lastEventType = event.type;
  run.simulated = run.simulated || event.simulated;
  const terminal = isTerminalRun(run.status);

  const stepKey = event.stepRunId || event.payload.stepKey ? resolveStepKey(event, workflow) : undefined;
  const step = stepKey ? ensureStep(run, stepKey, event, workflow) : undefined;
  if (step) {
    step.lastSequence = event.sequence;
    step.lastEventType = event.type;
    if (event.hostId) step.hostId = event.hostId;
    if (event.provider) step.provider = event.provider;
  }

  switch (event.type) {
    case 'run.created':
      run.goal = str(event.payload.goal) ?? run.goal;
      run.workflowId = str(event.payload.workflow) ?? run.workflowId;
      run.createdAt = event.occurredAt;
      run.status = 'created';
      break;
    case 'run.queued':
      if (!terminal) run.status = 'queued';
      break;
    case 'run.started':
      if (!terminal) run.status = 'running';
      run.startedAt = event.occurredAt;
      run.hostId = event.hostId ?? str(event.payload.host) ?? run.hostId;
      break;
    case 'run.cancel_requested':
      run.cancelRequested = true;
      break;
    case 'run.succeeded':
    case 'run.failed':
    case 'run.cancelled': {
      run.status = event.type === 'run.succeeded' ? 'succeeded' : event.type === 'run.failed' ? 'failed' : 'cancelled';
      run.endedAt = event.occurredAt;
      run.outcomeReason = str(event.payload.reason) ?? run.outcomeReason;
      for (const s of Object.values(run.steps)) {
        if (ACTIVE_STEP.has(s.status)) {
          s.status = 'cancelled';
          s.endedAt = event.occurredAt;
        }
      }
      break;
    }
    case 'step.ready':
      if (step && !TERMINAL_STEP.has(step.status)) step.status = 'ready';
      break;
    case 'step.leased':
      if (step && !TERMINAL_STEP.has(step.status)) step.status = 'leased';
      break;
    case 'step.started':
      if (step) {
        if (TERMINAL_STEP.has(step.status)) step.attempt += 1;
        step.status = 'running';
        step.startedAt = event.occurredAt;
        step.endedAt = undefined;
        step.worktree = str(event.payload.worktree) ?? step.worktree;
      }
      if (!terminal && run.status !== 'waiting_for_approval') run.status = 'running';
      break;
    case 'step.completed':
      if (step) {
        const reported = str(event.payload.status);
        step.status = reported === 'skipped' ? 'skipped' : 'succeeded';
        step.endedAt = event.occurredAt;
        step.exitCode = num(event.payload.exitCode) ?? step.exitCode;
      }
      break;
    case 'step.failed':
      if (step) {
        step.status = 'failed';
        step.endedAt = event.occurredAt;
        step.exitCode = num(event.payload.exitCode) ?? step.exitCode;
      }
      break;
    case 'step.lost':
      if (step) {
        step.status = 'lost';
        step.endedAt = event.occurredAt;
      }
      break;
    case 'tool.started':
      if (step) step.toolCalls += 1;
      break;
    case 'tool.failed':
      if (step) step.toolFailures += 1;
      break;
    case 'tool.completed':
      break;
    case 'approval.requested': {
      const approvalId = str(event.payload.approvalId) ?? event.id;
      run.approvals[approvalId] = {
        approvalId,
        stepKey,
        operation: str(event.payload.operation) ?? 'unknown_operation',
        risk: (str(event.payload.risk) as RiskLevel | undefined) ?? 'medium',
        status: 'pending',
        requestedAt: event.occurredAt,
      };
      if (step) {
        step.status = 'waiting_for_approval';
        step.startedAt ??= event.occurredAt;
      }
      if (!terminal) run.status = 'waiting_for_approval';
      break;
    }
    case 'approval.granted':
    case 'approval.denied':
    case 'approval.expired': {
      const approvalId = str(event.payload.approvalId) ?? '';
      const a = run.approvals[approvalId];
      const status: ApprovalStatus = event.type === 'approval.granted' ? 'granted' : event.type === 'approval.denied' ? 'denied' : 'expired';
      if (a) {
        a.status = status;
        a.decidedAt = event.occurredAt;
        a.reason = str(event.payload.reason);
      }
      if (step) {
        step.status = status === 'granted' ? 'succeeded' : 'cancelled';
        step.endedAt = event.occurredAt;
      }
      if (!terminal && run.status === 'waiting_for_approval') run.status = 'running';
      break;
    }
    case 'artifact.created':
      run.artifacts.push({ name: str(event.payload.name) ?? 'artifact', kind: str(event.payload.kind) ?? 'other', stepKey, sequence: event.sequence });
      break;
    case 'test.completed': {
      const total = num(event.payload.testCount) ?? 0;
      const passed = num(event.payload.passed) ?? 0;
      const failed = num(event.payload.failed) ?? Math.max(0, total - passed);
      run.tests = { total, passed, failed };
      if (step && !TERMINAL_STEP.has(step.status)) {
        step.status = failed > 0 ? 'failed' : 'succeeded';
        step.startedAt ??= event.occurredAt;
        step.endedAt = event.occurredAt;
      }
      break;
    }
    case 'host.disconnected': {
      const hostId = event.hostId ?? str(event.payload.hostId);
      run.hostConnected = false;
      for (const s of Object.values(run.steps)) {
        if (ACTIVE_STEP.has(s.status) && (!hostId || !s.hostId || s.hostId === hostId)) s.status = 'unknown';
      }
      if (!terminal) run.status = 'unknown';
      break;
    }
    case 'host.connected':
      // Reconnection alone proves nothing about in-flight work; reconciliation
      // must emit explicit step events before anything leaves `unknown`.
      run.hostConnected = true;
      break;
    case 'session.output_available':
      break;
    case 'cost.observed': {
      const amount = num(event.payload.amount);
      const provenance = (str(event.payload.provenance) as CostProvenance | undefined) ?? 'unknown';
      run.cost.observations += 1;
      run.cost.currency = str(event.payload.currency) ?? run.cost.currency;
      if (amount === undefined || provenance === 'unknown') run.cost.unknownCount += 1;
      else if (provenance === 'billed' && !event.simulated) run.cost.billed += amount;
      else run.cost.estimated += amount;
      break;
    }
  }
  return run;
}

/** Reduce an arbitrary (possibly unordered, duplicated) event list for one run. */
export function reduceEvents(runId: string, events: readonly RunEvent[], def?: WorkflowDefinition): RunProjection {
  const seen = new Set<string>();
  const ordered = events
    .filter((e) => e.runId === runId && !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => a.sequence - b.sequence);
  return ordered.reduce((state, e) => applyEvent(state, e, def), emptyRun(runId));
}

/** Group a mixed ledger into run projections. */
export function reduceLedger(events: readonly RunEvent[]): Map<string, RunProjection> {
  const byRun = new Map<string, RunEvent[]>();
  for (const e of events) {
    const list = byRun.get(e.runId);
    if (list) list.push(e);
    else byRun.set(e.runId, [e]);
  }
  const out = new Map<string, RunProjection>();
  for (const [runId, list] of byRun) out.set(runId, reduceEvents(runId, list));
  return out;
}
