import type { AdapterCapabilities, Approval, Artifact, AuditEntry, Host, HostStatus, Run, RunEvent } from '@chaosmos/contracts';
import type { approvals, artifacts, auditLog, hosts, runEvents, runs } from '@chaosmos/db';

type Row<T extends { $inferSelect: unknown }> = T['$inferSelect'];

const iso = (v: string | null | undefined): string | undefined => (v ? new Date(v).toISOString() : undefined);
const opt = <T>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);

export function rowToEvent(r: Row<typeof runEvents>): RunEvent {
  const e: RunEvent = {
    id: r.id,
    runId: r.runId,
    type: r.type as RunEvent['type'],
    sequence: r.sequence,
    occurredAt: iso(r.occurredAt)!,
    ingestedAt: iso(r.ingestedAt)!,
    source: r.source as RunEvent['source'],
    simulated: r.simulated,
    payload: (r.payload ?? {}) as Record<string, unknown>,
  };
  if (r.stepRunId) e.stepRunId = r.stepRunId;
  if (r.hostId) e.hostId = r.hostId;
  if (r.sessionId) e.sessionId = r.sessionId;
  if (r.provider) e.provider = r.provider as RunEvent['provider'];
  if (r.correlationId) e.correlationId = r.correlationId;
  return e;
}

export function rowToRun(r: Row<typeof runs>): Run {
  return {
    id: r.id,
    goal: r.goal,
    workflowId: r.workflowId,
    workflowVersion: r.workflowVersion,
    projectId: r.projectId,
    status: r.status as Run['status'],
    mode: r.mode as Run['mode'],
    simulated: r.simulated,
    hostId: opt(r.hostId),
    createdAt: iso(r.createdAt)!,
    startedAt: iso(r.startedAt),
    endedAt: iso(r.endedAt),
    lastSequence: r.lastSequence,
    correlationId: opt(r.correlationId),
  };
}

export function rowToApproval(r: Row<typeof approvals>): Approval {
  return {
    id: r.id,
    runId: r.runId,
    stepRunId: opt(r.stepRunId),
    hostId: opt(r.hostId),
    operation: r.operation,
    argumentsHash: r.argumentsHash,
    resource: r.resource,
    riskLevel: r.riskLevel as Approval['riskLevel'],
    requestedBy: r.requestedBy,
    requestedAt: iso(r.requestedAt)!,
    expiresAt: iso(r.expiresAt)!,
    policyVersion: r.policyVersion,
    status: r.status as Approval['status'],
    decidedBy: opt(r.decidedBy),
    decidedAt: iso(r.decidedAt),
    reason: opt(r.reason),
    simulated: r.simulated,
    detail: (r.detail ?? {}) as Record<string, unknown>,
  };
}

export const HEARTBEAT_ONLINE_MS = 30_000;
export const HEARTBEAT_STALE_MS = 120_000;

/** Host status is derived from heartbeat freshness — never from task output. */
export function deriveHostStatus(r: Pick<Row<typeof hosts>, 'simulated' | 'revokedAt' | 'lastHeartbeatAt'>, now = Date.now()): HostStatus {
  if (r.revokedAt) return 'revoked';
  if (r.simulated) return 'simulated';
  if (!r.lastHeartbeatAt) return 'disconnected';
  const age = now - Date.parse(r.lastHeartbeatAt);
  if (age <= HEARTBEAT_ONLINE_MS) return 'online';
  if (age <= HEARTBEAT_STALE_MS) return 'stale';
  return 'disconnected';
}

export function rowToHost(r: Row<typeof hosts>, now = Date.now()): Host {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind as Host['kind'],
    os: r.os,
    arch: opt(r.arch),
    status: deriveHostStatus(r, now),
    simulated: r.simulated,
    lastHeartbeatAt: iso(r.lastHeartbeatAt),
    enrolledAt: iso(r.enrolledAt),
    revokedAt: iso(r.revokedAt),
    maxConcurrent: r.maxConcurrent,
    daemonVersion: opt(r.daemonVersion),
    resources: (r.resources ?? undefined) as Host['resources'],
    adapters: (r.adapters ?? []) as AdapterCapabilities[],
    executionEnabled: r.executionEnabled,
    projects: r.projects ?? [],
  };
}

export function rowToArtifact(r: Row<typeof artifacts>): Artifact {
  return {
    id: r.id,
    runId: r.runId,
    stepRunId: opt(r.stepRunId),
    kind: r.kind as Artifact['kind'],
    name: r.name,
    sha256: r.sha256,
    size: r.size,
    simulated: r.simulated,
    createdAt: iso(r.createdAt)!,
    preview: r.content ?? undefined,
  };
}

export function rowToAudit(r: Row<typeof auditLog>): AuditEntry {
  return {
    id: r.id,
    principal: r.principal,
    action: r.action,
    target: r.target,
    outcome: r.outcome as AuditEntry['outcome'],
    occurredAt: iso(r.occurredAt)!,
    detail: (r.detail ?? {}) as Record<string, unknown>,
  };
}
