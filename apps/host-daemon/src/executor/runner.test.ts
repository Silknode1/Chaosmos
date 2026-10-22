import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AdapterCapabilities, JobSpec } from '@chaosmos/contracts';
import { openDatabase, type DbHandle } from '@chaosmos/db';
import { buildServer, type BuiltServer } from '../../../control-plane/src/server';
import { EventBus } from '../../../control-plane/src/services/bus';
import { OutboxDispatcher } from '../../../control-plane/src/services/outbox';
import { sendHeartbeat } from '../heartbeat';
import { JobsClient } from '../jobs-client';
import { checkJob, type HostPolicy } from '../policy';
import { claudeArgs, FORBIDDEN_FLAGS } from './claude';
import { childEnv } from './env';
import { LEASE_LOST, runJob } from './runner';

/**
 * Host runtime against a real HTTP control plane (in-memory Postgres) and a
 * temporary git repository. The provider is a TEST DOUBLE
 * (test-fixtures/fake-claude.mjs) — no model is contacted.
 */

const FAKE_CLAUDE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../test-fixtures/fake-claude.mjs');
const TOKEN = 'test-owner-token-runner-0123456789abcdef0123';
const owner = { authorization: `Bearer ${TOKEN}` };
const PROJECT_ID = 'proj_runner_test';

let handle: DbHandle;
let built: BuiltServer;
let apiUrl: string;
let hostId: string;
let credential: string;
let client: JobsClient;
let policy: HostPolicy;
let root: string;

const adapter: AdapterCapabilities = {
  provider: 'claude', installed: true, binaryPath: FAKE_CLAUDE, version: 'test-double', authenticated: 'ready', authMethod: 'subscription',
  supportedModes: ['headless'], structuredEvents: true, toolApprovalHandoff: false, resume: false, tokenUsage: 'estimated', supportsInterrupt: true,
  probedAt: new Date().toISOString(), probeMethod: 'test double', notes: [],
};

const api = async (method: string, route: string, body?: unknown) => {
  const headers = body === undefined ? owner : { ...owner, 'content-type': 'application/json' };
  const res = await fetch(`${apiUrl}${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
};

async function liveJob(goal: string): Promise<{ spec: JobSpec; lease: string; runId: string }> {
  const created = await api('POST', '/api/v1/missions', { goal, projectId: PROJECT_ID, workflowId: 'readonly-plan', executionMode: 'live', hostPreference: 'mac' });
  expect(created.status).toBe(201);
  const claimed = await client.claim();
  expect(claimed.job?.runId).toBe(created.json.run.id);
  return { spec: claimed.job!, lease: claimed.leaseToken!, runId: created.json.run.id };
}

const run = async (runId: string) => (await api('GET', `/api/v1/runs/${runId}`)).json;
const deps = () => ({ client, policy, hostId, claudeBin: FAKE_CLAUDE, killGraceMs: 500 });

beforeAll(async () => {
  chmodSync(FAKE_CLAUDE, 0o755);
  handle = await openDatabase({ dataDir: 'memory://' });
  const bus = new EventBus();
  const outbox = new OutboxDispatcher(handle.db, bus);
  built = buildServer({ config: { ownerToken: TOKEN, demoMode: false, realExecutionEnabled: true, simSpeed: 40 }, db: handle.db, driver: handle.driver, bus, outbox });
  await built.app.listen({ host: '127.0.0.1', port: 0 });
  apiUrl = `http://127.0.0.1:${(built.app.server.address() as AddressInfo).port}`;

  const ticket = (await api('POST', '/api/v1/hosts/enrollment-tickets')).json.ticket;
  const enrolled = await (await fetch(`${apiUrl}/api/v1/hosts/enroll`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticket, name: 'runner-test-mac', kind: 'mac', os: 'darwin', arch: 'arm64', daemonVersion: '0.2.0' }) })).json() as { hostId: string; credential: string };
  hostId = enrolled.hostId;
  credential = enrolled.credential;
  client = new JobsClient(apiUrl, hostId, credential);

  root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'chaosmos-ws-')));
  const repo = path.join(root, 'repos', 'demo');
  mkdirSync(repo, { recursive: true });
  const g = (...a: string[]) => execFileSync('git', a, { cwd: repo, env: { ...childEnv(), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } });
  g('init', '-q', '-b', 'main');
  writeFileSync(path.join(repo, 'README.md'), '# demo\n');
  g('add', '.');
  g('commit', '-q', '-m', 'init');
  policy = { version: 1, workspaceRoot: root, projects: [{ id: PROJECT_ID, name: 'Runner test repo', repoPath: repo, allowPush: false }], providers: { claude: { enabled: true, effort: 'low', maxBudgetUsd: 0.5, maxTimeoutMinutes: 10 } } };
  const hb = await sendHeartbeat(apiUrl, hostId, credential, [adapter], fetch, { executionEnabled: true, projects: [{ id: PROJECT_ID, name: 'Runner test repo' }], runningSteps: [] });
  expect(hb.kind).toBe('ok');
});

afterAll(async () => {
  await built.app.close();
  await handle.close();
});

describe('host runtime (test double provider)', () => {
  it('runs a read-only plan in a fresh worktree, without inherited credentials, and the run succeeds', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-should-never-reach-the-child';
    process.env.CLAUDE_CODE_SIMPLE = '1';
    try {
      const { spec, lease, runId } = await liveJob('Plan a CONTRIBUTING.md for this repository');
      const outcome = await runJob(spec, lease, deps(), new AbortController().signal);
      expect(outcome).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
      const detail = await run(runId);
      expect(detail.run).toMatchObject({ status: 'succeeded', simulated: false });
      expect(detail.projection.steps.plan).toMatchObject({ status: 'succeeded', toolCalls: 3 });
      expect(detail.artifacts[0]).toMatchObject({ name: 'plan.md', kind: 'plan', simulated: false });
      expect(detail.artifacts[0].preview).toContain('fake plan from the test double');
      expect(detail.artifacts[0].preview).not.toContain('sk-ant-FAKE');
      expect(existsSync(path.join(root, 'worktrees', runId, 'plan-1'))).toBe(false); // read-only worktree cleaned up
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
      delete process.env.CLAUDE_CODE_SIMPLE;
    }
  });

  it('a provider error result fails the step and the run', async () => {
    const { spec, lease, runId } = await liveJob('Plan something FAKE:error');
    expect((await runJob(spec, lease, deps(), new AbortController().signal)).outcome).toBe('failed');
    const detail = await run(runId);
    expect(detail.run.status).toBe('failed');
    expect(detail.projection.steps.plan.status).toBe('failed');
    expect(detail.artifacts).toHaveLength(0);
  });

  it('re-checks the job against local policy: an unlisted project is refused before anything runs', async () => {
    const { spec, lease, runId } = await liveJob('Plan for a project this host never allowlisted');
    const outcome = await runJob({ ...spec, projectId: 'proj_not_on_this_host' }, lease, deps(), new AbortController().signal);
    expect(outcome).toMatchObject({ outcome: 'refused' });
    expect(existsSync(path.join(root, 'worktrees', runId))).toBe(false);
    expect((await run(runId)).run.status).toBe('failed');
  });

  it('owner cancellation interrupts the agent process and records the run as cancelled', async () => {
    const { spec, lease, runId } = await liveJob('Plan slowly FAKE:hang');
    const abort = new AbortController();
    const pending = runJob(spec, lease, deps(), abort.signal);
    await waitFor(async () => (await run(runId)).projection.steps.plan?.status === 'running');
    abort.abort();
    expect((await pending).outcome).toBe('cancelled');
    expect((await run(runId)).run.status).toBe('cancelled');
  });

  it('a lapsed lease stops the process and leaves the run unknown, never succeeded', async () => {
    const { spec, lease, runId } = await liveJob('Plan while the lease lapses FAKE:hang');
    const abortForLease = new AbortController();
    const pending = runJob(spec, lease, deps(), abortForLease.signal);
    await waitFor(async () => (await run(runId)).projection.steps.plan?.status === 'running');
    await built.jobService.sweepExpiredLeases(new Date(Date.now() + 120_000));
    // Reconciliation: the next heartbeat tells the daemon the lease is gone.
    const hb = await sendHeartbeat(apiUrl, hostId, credential, [adapter], fetch, { executionEnabled: true, projects: [{ id: PROJECT_ID, name: 'Runner test repo' }], runningSteps: [spec.jobId] });
    expect(hb).toMatchObject({ kind: 'ok', revokedJobs: [spec.jobId] });
    abortForLease.abort(LEASE_LOST);
    const outcome = await pending;
    expect(outcome.outcome).toBe('failed');
    expect(outcome.reason).toMatch(/Lease lost/);
    const detail = await run(runId);
    expect(detail.run.status).toBe('unknown');
    expect(detail.projection.steps.plan.status).toBe('unknown');
  }, 20_000);
});

describe('host policy and command line', () => {
  const job = (over: Partial<JobSpec> = {}): JobSpec => ({ jobId: 'job_x', runId: 'run_abcdef', stepKey: 'plan', stepRunId: 'stp_x', label: 'Plan', provider: 'claude', projectId: PROJECT_ID, goal: 'g', sideEffectClass: 'read-only', timeoutMinutes: 30, attempt: 1, kind: 'agent', allowedPaths: [], context: [], ...over });

  it('refuses writes, other providers, malformed ids and symlinked repos that escape the root', () => {
    expect(checkJob(job({ sideEffectClass: 'repo-write' }), policy)).toMatchObject({ ok: false });
    expect(checkJob(job({ provider: 'codex' }), policy)).toMatchObject({ ok: false });
    expect(checkJob(job({ runId: '../../etc' }), policy)).toMatchObject({ ok: false });
    const outside = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'chaosmos-outside-')));
    execFileSync('git', ['init', '-q'], { cwd: outside });
    const link = path.join(root, 'repos', 'sneaky');
    symlinkSync(outside, link);
    const escaped = { ...policy, projects: [{ id: 'proj_sneaky', name: 'sneaky', repoPath: link, allowPush: false }] };
    expect(checkJob(job({ projectId: 'proj_sneaky' }), escaped)).toEqual({ ok: false, reason: 'Repository for proj_sneaky is outside the workspace root.' });
    expect(checkJob(job(), policy)).toMatchObject({ ok: true, timeoutMinutes: 10 });
  });

  it('builds a read-only argv with no bypass flags and no job text', () => {
    const argv = claudeArgs({ enabled: true, effort: 'low', maxBudgetUsd: 0.5, maxTimeoutMinutes: 10, model: 'sonnet' });
    expect(argv).toEqual(expect.arrayContaining(['--tools', 'Read,Glob,Grep', '--permission-mode', 'dontAsk', '--safe-mode', '--restricted', '--model', 'sonnet']));
    for (const f of FORBIDDEN_FLAGS) expect(argv).not.toContain(f);
    expect(Object.keys(childEnv({ ...process.env, ANTHROPIC_API_KEY: 'x', OPENAI_API_KEY: 'y', GEMINI_API_KEY: 'z', CLAUDE_CODE_SESSION_ID: 'w' }))).toEqual(expect.not.arrayContaining(['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'CLAUDE_CODE_SESSION_ID']));
  });
});

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (!(await fn())) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe('plan → implement → approval → push (test double provider, local bare remote)', () => {
  let remoteDir: string;
  let repoPath: string;
  const PUSH_PROJECT = 'proj_push_test';

  beforeAll(async () => {
    remoteDir = path.join(root, 'remote.git');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remoteDir]);
    repoPath = path.join(root, 'repos', 'pushable');
    execFileSync('git', ['clone', '-q', `file://${remoteDir}`, repoPath], { env: childEnv() });
    const g = (...a: string[]) => execFileSync('git', a, { cwd: repoPath, env: { ...childEnv(), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } });
    writeFileSync(path.join(repoPath, 'README.md'), '# pushable\n');
    g('add', '.');
    g('commit', '-q', '-m', 'init');
    g('push', '-q', 'origin', 'main');
    policy = { ...policy, projects: [...policy.projects, { id: PUSH_PROJECT, name: 'Pushable', repoPath, remote: `file://${remoteDir}`, allowPush: true }] };
    await sendHeartbeat(apiUrl, hostId, credential, [adapter], fetch, { executionEnabled: true, projects: [{ id: PROJECT_ID, name: 'Runner test repo' }, { id: PUSH_PROJECT, name: 'Pushable', remote: `file://${remoteDir}` }], runningSteps: [] });
  });

  const branchOnRemote = (branch: string) => {
    try {
      return execFileSync('git', ['--git-dir', remoteDir, 'rev-parse', `refs/heads/${branch}`]).toString().trim();
    } catch {
      return undefined;
    }
  };

  async function startPlanImplement(goal: string) {
    const created = await api('POST', '/api/v1/missions', { goal, projectId: PUSH_PROJECT, workflowId: 'plan-implement', executionMode: 'live', hostPreference: 'mac', roles: { plan: 'claude', implement: 'claude', review: 'gemini' }, allowedPaths: ['src/'] });
    expect(created.status).toBe(201);
    const runId = created.json.run.id as string;
    const plan = await client.claim();
    expect(plan.job).toMatchObject({ runId, stepKey: 'plan', kind: 'agent', sideEffectClass: 'read-only' });
    expect((await runJob(plan.job!, plan.leaseToken!, deps(), new AbortController().signal)).outcome).toBe('succeeded');
    const impl = await client.claim();
    expect(impl.job).toMatchObject({ runId, stepKey: 'implement', sideEffectClass: 'repo-write', allowedPaths: ['src/'] });
    expect(impl.job!.context[0]).toMatchObject({ name: 'plan.md', kind: 'plan' });
    const outcome = await runJob(impl.job!, impl.leaseToken!, deps(), new AbortController().signal);
    return { runId, outcome };
  }

  it('commits only to a local branch, waits for approval, then pushes exactly the approved commit', async () => {
    const { runId, outcome } = await startPlanImplement('Add a feature flag module');
    expect(outcome).toMatchObject({ outcome: 'succeeded', branch: `chaosmos/${runId}`, changedFiles: ['src/feature.ts'] });
    const branch = `chaosmos/${runId}`;
    const commit = execFileSync('git', ['rev-parse', branch], { cwd: repoPath }).toString().trim();
    expect(execFileSync('git', ['show', '--format=%an', '-s', branch], { cwd: repoPath }).toString()).toMatch(/Chaosmos agent/);
    expect(execFileSync('git', ['rev-parse', 'main'], { cwd: repoPath }).toString().trim()).not.toBe(commit); // default branch untouched
    expect(branchOnRemote(branch)).toBeUndefined(); // nothing pushed before approval

    const detail = await run(runId);
    expect(detail.run.status).toBe('waiting_for_approval');
    expect(detail.artifacts.map((a: { name: string }) => a.name)).toEqual(expect.arrayContaining(['plan.md', 'patch.diff', 'implementation-summary.md']));
    expect(detail.artifacts.find((a: { name: string }) => a.name === 'patch.diff').preview).toContain('+export const feature = true;');
    const approval = detail.approvals[0];
    expect(approval).toMatchObject({ operation: 'git_push_branch', status: 'pending', simulated: false });
    expect(approval.detail.arguments).toEqual({ remote: `file://${remoteDir.replace(/\.git$/, '')}`, branch, commit, force: false });
    expect(await client.claim()).toMatchObject({ job: null }); // push is not queued until granted

    const decided = await api('POST', `/api/v1/approvals/${approval.id}/decision`, { decision: 'approve_once', argumentsHash: approval.argumentsHash });
    expect(decided.status).toBe(200);
    const push = await waitForClaim();
    expect(push.job).toMatchObject({ kind: 'git_push', stepKey: 'push_branch', push: { branch, commit, approvalId: approval.id } });

    // A different commit cannot use this grant.
    await expect(client.consumeGrant(push.job!.jobId, push.leaseToken!, { ...approval.detail.descriptor, arguments: { ...approval.detail.arguments, commit: 'f'.repeat(40) } })).rejects.toMatchObject({ status: 403 });

    expect(await runJob(push.job!, push.leaseToken!, deps(), new AbortController().signal)).toMatchObject({ outcome: 'succeeded', pushed: true });
    expect(branchOnRemote(branch)).toBe(commit);
    expect((await run(runId)).run.status).toBe('succeeded');
    // The grant was single-use.
    await expect(client.consumeGrant(push.job!.jobId, push.leaseToken!, approval.detail.descriptor)).rejects.toBeTruthy();
  });

  it('rejects changes outside the allowed paths: nothing committed, rejected diff kept for review', async () => {
    const { runId, outcome } = await startPlanImplement('Tamper with package.json FAKE:outside');
    expect(outcome.outcome).toBe('failed');
    expect(outcome.reason).toMatch(/outside the allowed paths \(src\/\): package\.json/);
    expect(() => execFileSync('git', ['rev-parse', '--verify', `chaosmos/${runId}`], { cwd: repoPath, stdio: 'ignore' })).toThrow();
    const detail = await run(runId);
    expect(detail.run.status).toBe('failed');
    expect(detail.artifacts.map((a: { name: string }) => a.name)).toContain('patch.rejected.diff');
    expect(detail.approvals).toHaveLength(0);
  });

  it('rejects a symlink even inside an allowed path', async () => {
    const { outcome } = await startPlanImplement('Link to the system FAKE:symlink');
    expect(outcome).toMatchObject({ outcome: 'failed' });
    expect(outcome.reason).toMatch(/src\/link \(symlink\)/);
  });

  it('fails a write step that changed nothing', async () => {
    expect((await startPlanImplement('Do nothing FAKE:nochange')).outcome).toMatchObject({ outcome: 'failed', reason: expect.stringMatching(/without changing any files/) });
  });

  it('a denied push keeps the branch local and cancels the run', async () => {
    const { runId } = await startPlanImplement('Add a feature but do not publish it');
    const approval = (await run(runId)).approvals[0];
    expect((await api('POST', `/api/v1/approvals/${approval.id}/decision`, { decision: 'deny', argumentsHash: approval.argumentsHash, reason: 'not yet' })).status).toBe(200);
    await waitFor(async () => (await run(runId)).run.status === 'cancelled');
    expect(await client.claim()).toMatchObject({ job: null });
    expect(branchOnRemote(`chaosmos/${runId}`)).toBeUndefined();
    expect(execFileSync('git', ['rev-parse', '--verify', `chaosmos/${runId}`], { cwd: repoPath }).toString()).toBeTruthy(); // still local
  });

  it('refuses to push if the branch moved after approval, or if the host policy disallows pushing', async () => {
    const { runId } = await startPlanImplement('Add a feature, then move the branch');
    const approval = (await run(runId)).approvals[0];
    await api('POST', `/api/v1/approvals/${approval.id}/decision`, { decision: 'approve_once', argumentsHash: approval.argumentsHash });
    const push = await waitForClaim();
    const noPush = { ...policy, projects: policy.projects.map((p) => (p.id === PUSH_PROJECT ? { ...p, allowPush: false } : p)) };
    expect(checkJob(push.job!, noPush)).toMatchObject({ ok: false, reason: expect.stringMatching(/Pushing is not enabled/) });
    execFileSync('git', ['branch', '-f', `chaosmos/${runId}`, 'main'], { cwd: repoPath });
    expect(await runJob(push.job!, push.leaseToken!, deps(), new AbortController().signal)).toMatchObject({ outcome: 'failed', reason: expect.stringMatching(/moved since approval/) });
    expect(branchOnRemote(`chaosmos/${runId}`)).toBeUndefined();
    expect((await run(runId)).run.status).toBe('failed');
  });

  async function waitForClaim() {
    for (let i = 0; i < 100; i++) {
      const c = await client.claim();
      if (c.job) return c;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('no job became claimable');
  }
});
