import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalJson, evaluateDecision, gitPushDescriptor, hashOperation, issueGrant, verifyGrant, type OperationDescriptor } from './approvals';
import { checkIngestPolicy } from './ingest';
import { checkChangedPaths, resolveWithinRoot } from './paths';

const opA: OperationDescriptor = {
  operation: 'propose_pull_request',
  runId: 'run_1',
  stepRunId: 'run_1:propose_pr',
  hostId: 'host_mac',
  resource: 'repo:demo',
  arguments: { base: 'main', head: 'chaosmos/run_1', draft: true },
};
const opB: OperationDescriptor = { ...opA, arguments: { ...opA.arguments, base: 'production' } };

const pending = (hash = hashOperation(opA)) => ({
  status: 'pending' as const,
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  argumentsHash: hash,
  operation: 'propose_pull_request',
  requestedBy: 'scheduler',
});

describe('operation hashing', () => {
  it('is key-order independent and argument sensitive', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
    expect(hashOperation({ ...opA, arguments: { draft: true, head: 'chaosmos/run_1', base: 'main' } })).toBe(hashOperation(opA));
    expect(hashOperation(opB)).not.toBe(hashOperation(opA));
  });
});

describe('approval decisions (SECURITY.md negative tests)', () => {
  it('rejects a decision whose hash does not match what was displayed', () => {
    expect(evaluateDecision(pending(), { decision: 'approve_once', argumentsHash: hashOperation(opB) }, 'owner')).toEqual({ ok: false, reason: 'hash_mismatch' });
  });
  it('rejects expired and already-decided approvals', () => {
    const expired = { ...pending(), expiresAt: new Date(Date.now() - 1).toISOString() };
    expect(evaluateDecision(expired, { decision: 'approve_once', argumentsHash: expired.argumentsHash }, 'owner')).toEqual({ ok: false, reason: 'expired' });
    const decided = { ...pending(), status: 'granted' as const };
    expect(evaluateDecision(decided, { decision: 'deny', argumentsHash: decided.argumentsHash }, 'owner')).toEqual({ ok: false, reason: 'not_pending' });
  });
  it('forbids self-approval by the requester or any agent principal', () => {
    const p = pending();
    expect(evaluateDecision(p, { decision: 'approve_once', argumentsHash: p.argumentsHash }, 'scheduler')).toEqual({ ok: false, reason: 'self_approval' });
    expect(evaluateDecision(p, { decision: 'approve_once', argumentsHash: p.argumentsHash }, 'agent:codex')).toEqual({ ok: false, reason: 'self_approval' });
    expect(evaluateDecision(p, { decision: 'approve_once', argumentsHash: p.argumentsHash }, 'owner')).toEqual({ ok: true });
  });
  it('never approves a production deploy', () => {
    const p = { ...pending(), operation: 'deploy_production' };
    expect(evaluateDecision(p, { decision: 'approve_once', argumentsHash: p.argumentsHash }, 'owner')).toEqual({ ok: false, reason: 'forbidden_operation' });
  });
});

describe('grants', () => {
  const approval = { id: 'apr_1', argumentsHash: hashOperation(opA), runId: 'run_1', stepRunId: 'run_1:propose_pr', hostId: 'host_mac' };
  it('approve A, attempt B with the same grant → rejected', () => {
    const g = issueGrant(approval, 'owner');
    expect(verifyGrant(g, opA)).toEqual({ ok: true });
    expect(verifyGrant(g, opB)).toEqual({ ok: false, reason: 'operation_mismatch' });
  });
  it('rejects replay, expiry and scope changes', () => {
    const g = issueGrant(approval, 'owner');
    expect(verifyGrant({ ...g, usedAt: new Date().toISOString() }, opA)).toEqual({ ok: false, reason: 'already_used' });
    expect(verifyGrant(g, opA, new Date(Date.now() + 11 * 60_000))).toEqual({ ok: false, reason: 'expired' });
    expect(verifyGrant(g, { ...opA, hostId: 'host_cloud' })).toEqual({ ok: false, reason: 'scope_mismatch' });
    expect(verifyGrant(g, { ...opA, runId: 'run_2' })).toEqual({ ok: false, reason: 'scope_mismatch' });
  });
});

describe('path containment', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'chaosmos-policy-'));
  const repo = path.join(base, 'repo');
  const outside = path.join(base, 'secrets');
  mkdirSync(path.join(repo, 'src'), { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(path.join(repo, 'src', 'a.ts'), 'x');
  writeFileSync(path.join(outside, 'token'), 'x');
  symlinkSync(outside, path.join(repo, 'escape'));

  it('accepts real paths inside the root', () => {
    expect(resolveWithinRoot(repo, 'src/a.ts').ok).toBe(true);
  });
  it('rejects traversal and symlinks that leave the root', () => {
    expect(resolveWithinRoot(repo, '../secrets/token')).toEqual({ ok: false, reason: 'outside_root' });
    expect(resolveWithinRoot(repo, 'escape/token')).toEqual({ ok: false, reason: 'outside_root' });
    expect(resolveWithinRoot(repo, 'src/\0a')).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('ingest policy', () => {
  const base = { id: 'e', runId: 'r', type: 'cost.observed' as const, occurredAt: new Date().toISOString(), source: 'demo' as const, simulated: true, payload: { amount: 1, provenance: 'billed' } };
  it('a simulated fixture cannot be inserted as a billed metric', () => {
    expect(checkIngestPolicy(base, { realExecutionEnabled: false })?.code).toBe('simulated_cost_cannot_be_billed');
  });
  it('demo-source events must be simulated', () => {
    expect(checkIngestPolicy({ ...base, simulated: false, payload: {} }, { realExecutionEnabled: true })?.code).toBe('demo_must_be_simulated');
  });
  it('live adapter events are refused while real execution is disabled', () => {
    expect(checkIngestPolicy({ ...base, type: 'step.started', source: 'adapter', simulated: false, payload: {} }, { realExecutionEnabled: false })?.code).toBe('real_execution_disabled');
    expect(checkIngestPolicy({ ...base, type: 'step.started', source: 'adapter', simulated: false, payload: {} }, { realExecutionEnabled: true })).toBeNull();
  });
});

describe('changed-path containment for write steps', () => {
  const allowed = ['src/', 'tests/', 'README.md'];
  it('accepts changes inside allowed prefixes and exact files', () => {
    expect(checkChangedPaths([{ path: 'src/a.ts', mode: '100644' }, { path: 'tests/a.test.ts', mode: '100644' }, { path: 'README.md', mode: '100644' }], allowed)).toEqual({ ok: true });
  });
  it('rejects files outside, prefix look-alikes, symlinks and unsafe allowlists', () => {
    expect(checkChangedPaths([{ path: 'package.json', mode: '100644' }, { path: 'srcx/evil.ts', mode: '100644' }, { path: 'src/link', mode: '120000' }], allowed)).toEqual({ ok: false, violations: ['package.json', 'srcx/evil.ts', 'src/link (symlink)'] });
    expect(checkChangedPaths([{ path: 'a', mode: '100644' }], ['../outside/'])).toMatchObject({ ok: false });
    expect(checkChangedPaths([{ path: 'a', mode: '100644' }], [])).toMatchObject({ ok: false });
    expect(checkChangedPaths([{ path: '.git/config', mode: '100644' }], ['.git/'])).toMatchObject({ ok: false });
  });
  it('binds a push descriptor to remote, branch and commit', () => {
    const base = { runId: 'run_x', stepRunId: 'stp_x', hostId: 'host_x', projectId: 'proj_x', remote: 'https://github.com/o/r.git', branch: 'chaosmos/run_x', commit: 'a'.repeat(40) };
    expect(hashOperation(gitPushDescriptor(base))).toBe(hashOperation(gitPushDescriptor({ ...base, remote: 'https://github.com/o/r' })));
    expect(hashOperation(gitPushDescriptor(base))).not.toBe(hashOperation(gitPushDescriptor({ ...base, commit: 'b'.repeat(40) })));
  });
});
