import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Approval, ApprovalDecisionInput } from '@chaosmos/contracts';

/**
 * Approval policy (SECURITY.md §Approval object).
 *
 * A decision is bound to the *exact* operation the approver saw via
 * argumentsHash. A grant is single-use, short-lived and bound to the same hash,
 * run, step and host; the executing host re-verifies before acting.
 */

export const POLICY_VERSION = 'policy-2026-10-21.1';

export interface OperationDescriptor {
  operation: string;
  runId: string;
  stepRunId?: string;
  hostId?: string;
  workspaceId?: string;
  resource: string;
  arguments: Record<string, unknown>;
}

/**
 * The one descriptor for pushing an agent branch. Built identically by the
 * scheduler (shown to the approver) and by the host from real repository
 * state just before pushing — any drift in remote, branch or commit changes
 * the hash and the grant is refused.
 */
export function gitPushDescriptor(p: { runId: string; stepRunId: string; hostId: string; projectId: string; remote: string; branch: string; commit: string }): OperationDescriptor {
  return {
    operation: 'git_push_branch',
    runId: p.runId,
    stepRunId: p.stepRunId,
    hostId: p.hostId,
    workspaceId: p.projectId,
    resource: `repo:${p.projectId}`,
    arguments: { remote: normalizeRemote(p.remote), branch: p.branch, commit: p.commit, force: false },
  };
}

export function normalizeRemote(url: string): string {
  return url.trim().replace(/\.git$/, '').replace(/\/+$/, '');
}

/** Deterministic JSON (sorted keys) so the same operation always hashes identically. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function hashOperation(op: OperationDescriptor): string {
  return createHash('sha256').update(canonicalJson(op)).digest('hex');
}

export type DecisionRejection =
  | 'not_pending'
  | 'expired'
  | 'hash_mismatch'
  | 'self_approval'
  | 'forbidden_operation';

/** Operations no approval may unlock in v1 (production deploys are never auto- or self-granted). */
const FORBIDDEN_OPERATIONS = new Set(['deploy_production', 'merge_to_default_branch_without_review']);

export function evaluateDecision(
  approval: Pick<Approval, 'status' | 'expiresAt' | 'argumentsHash' | 'operation' | 'requestedBy'>,
  input: Pick<ApprovalDecisionInput, 'decision' | 'argumentsHash'>,
  principal: string,
  now: Date = new Date(),
): { ok: true } | { ok: false; reason: DecisionRejection } {
  if (approval.status !== 'pending') return { ok: false, reason: 'not_pending' };
  if (Date.parse(approval.expiresAt) <= now.getTime()) return { ok: false, reason: 'expired' };
  if (!safeEqualHex(approval.argumentsHash, input.argumentsHash)) return { ok: false, reason: 'hash_mismatch' };
  if (input.decision === 'approve_once') {
    // An agent or the requesting component can never approve its own request.
    if (principal === approval.requestedBy || principal.startsWith('agent:')) return { ok: false, reason: 'self_approval' };
    if (FORBIDDEN_OPERATIONS.has(approval.operation)) return { ok: false, reason: 'forbidden_operation' };
  }
  return { ok: true };
}

export interface Grant {
  id: string;
  approvalId: string;
  operationHash: string;
  runId: string;
  stepRunId?: string;
  hostId?: string;
  issuedTo: string;
  expiresAt: string;
  usedAt?: string;
}

export const GRANT_TTL_MS = 10 * 60_000;

export function issueGrant(
  approval: Pick<Approval, 'id' | 'argumentsHash' | 'runId' | 'stepRunId' | 'hostId'>,
  principal: string,
  now: Date = new Date(),
): Grant {
  return {
    id: `grant_${randomBytes(12).toString('hex')}`,
    approvalId: approval.id,
    operationHash: approval.argumentsHash,
    runId: approval.runId,
    stepRunId: approval.stepRunId,
    hostId: approval.hostId,
    issuedTo: principal,
    expiresAt: new Date(now.getTime() + GRANT_TTL_MS).toISOString(),
  };
}

export type GrantRejection = 'already_used' | 'expired' | 'operation_mismatch' | 'scope_mismatch';

/**
 * Host-side check before executing a side effect. Pure: the caller persists
 * `usedAt` atomically (UPDATE ... WHERE used_at IS NULL) to prevent replay races.
 */
export function verifyGrant(
  grant: Grant,
  attempted: OperationDescriptor,
  now: Date = new Date(),
): { ok: true } | { ok: false; reason: GrantRejection } {
  if (grant.usedAt) return { ok: false, reason: 'already_used' };
  if (Date.parse(grant.expiresAt) <= now.getTime()) return { ok: false, reason: 'expired' };
  if (attempted.runId !== grant.runId || (grant.stepRunId && attempted.stepRunId !== grant.stepRunId) || (grant.hostId && attempted.hostId !== grant.hostId)) {
    return { ok: false, reason: 'scope_mismatch' };
  }
  if (!safeEqualHex(hashOperation(attempted), grant.operationHash)) return { ok: false, reason: 'operation_mismatch' };
  return { ok: true };
}

function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
