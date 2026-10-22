import type { Approval, Artifact, AuditEntry, Host, Run, RunEvent, StreamEnvelope } from '@chaosmos/contracts';
import type { RunProjection, WorkflowDefinition } from '@chaosmos/orchestration';

/**
 * Browser → same-origin /api proxy → control plane. The proxy attaches the
 * owner credential server-side; the browser never holds it.
 */

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown; idempotencyKey?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.json !== undefined) headers.set('content-type', 'application/json');
  if (init.idempotencyKey) headers.set('idempotency-key', init.idempotencyKey);
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    headers,
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    cache: 'no-store',
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const err = body?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'http_error', err.message ?? `Request failed (${res.status})`, err.details);
  }
  return body as T;
}

export type RunSummary = RunProjection & { projectId: string; mode: 'simulated' | 'live'; goal: string };

export interface Meta {
  demoMode: boolean;
  realExecutionEnabled: boolean;
  liveBlockers: string[];
  simSpeed: number;
  autopilot: boolean;
  database: string;
  policyVersion: string;
  streamSubscribers: number;
}

export interface OverviewSnapshot {
  generatedAt: string;
  windowHours: number;
  cursor: number;
  runs: RunSummary[];
  approvals: Approval[];
  hosts: Host[];
  recentEvents: StreamEnvelope[];
  costEvents: RunEvent[];
}

export interface StepRow {
  id: string;
  runId: string;
  stepKey: string;
  label: string;
  stage: string;
  provider: string | null;
  hostId: string | null;
  status: string;
  attempt: number;
  worktree: string | null;
  startedAt: string | null;
  endedAt: string | null;
  lastEventSequence: number;
}

export interface RunDetail {
  run: Run;
  config: Record<string, unknown>;
  projection: RunProjection;
  steps: StepRow[];
  approvals: Approval[];
  artifacts: Artifact[];
  workflow: WorkflowDefinition | null;
}

export interface ApprovalDetail {
  approval: Approval;
  run: Run | null;
  audit: AuditEntry[];
}
