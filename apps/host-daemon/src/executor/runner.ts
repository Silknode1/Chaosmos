import { spawn, type ChildProcess } from 'node:child_process';
import os from 'node:os';
import { createInterface } from 'node:readline';
import { claudeResultOf, normalizeClaudeStreamLine, redactString, type NormalizeContext } from '@chaosmos/adapters';
import { AGENT_BRANCH_PREFIX, JOB_ARTIFACT_MAX_BYTES, type JobFinishInput, type JobSpec, type RunEventInput } from '@chaosmos/contracts';
import { checkChangedPaths, gitPushDescriptor, normalizeRemote } from '@chaosmos/policy';
import { JobsApiError, type JobsClient } from '../jobs-client';
import { checkJob, type HostPolicy, type PolicyProject } from '../policy';
import { claudeArgs, implementPrompt, planPrompt, READ_ONLY_TOOLS, WRITE_TOOLS } from './claude';
import { childEnv } from './env';
import { branchCommit, commitToBranch, createWorktree, pushBranch, remoteUrl, removeWorktree, stageChanges, type Worktree } from './workspace';

export interface RunnerDeps {
  client: Pick<JobsClient, 'postEvents' | 'postArtifact' | 'finish' | 'consumeGrant'>;
  policy: HostPolicy;
  hostId: string;
  /** Absolute path of the provider CLI found by the probe. */
  claudeBin: string;
  log?: (msg: string) => void;
  /** Grace period between SIGINT and SIGTERM when stopping a run. */
  killGraceMs?: number;
}

const tilde = (p: string) => p.replace(os.homedir(), '~');

/** Abort reason meaning the control plane no longer recognizes the lease. */
export const LEASE_LOST = 'lease_lost';

/**
 * Execute one leased job end to end. Never throws: every path ends in exactly
 * one `finish` call (unless the lease is gone, in which case the control
 * plane has already decided the step is unknown).
 */
export async function runJob(job: JobSpec, lease: string, deps: RunnerDeps, signal: AbortSignal): Promise<JobFinishInput> {
  const log = deps.log ?? (() => undefined);
  const counter = { next: 1 };
  const ctx: NormalizeContext = { runId: job.runId, stepRunId: job.stepRunId, hostId: deps.hostId, correlationId: job.correlationId, simulated: false, idPrefix: job.jobId, counter };
  const finish = async (input: JobFinishInput): Promise<JobFinishInput> => {
    await withRetry(() => deps.client.finish(job.jobId, lease, input)).catch((e) => log(`finish not recorded: ${String(e)}`));
    return input;
  };

  const decision = checkJob(job, deps.policy);
  if (!decision.ok) {
    log(`refused ${job.jobId}: ${decision.reason}`);
    return finish({ outcome: 'refused', reason: decision.reason });
  }
  if (decision.mode === 'push') return runPush(job, lease, deps, decision.project, decision.repoPath, counter, finish);
  const write = decision.mode === 'write';

  let worktree: Worktree;
  try {
    worktree = await createWorktree({ workspaceRoot: deps.policy.workspaceRoot, repoPath: decision.repoPath, runId: job.runId, stepKey: job.stepKey, attempt: job.attempt });
  } catch (e) {
    return finish({ outcome: 'failed', reason: `Workspace setup failed: ${(e as Error).message}`.slice(0, 500) });
  }

  // Ordered, batched event delivery. Lease loss aborts the process.
  let queue: RunEventInput[] = [];
  let sending = Promise.resolve();
  let leaseLost = false;
  const stopController = new AbortController();
  const flush = () => {
    if (!queue.length) return sending;
    const batch = queue.splice(0, 200);
    sending = sending.then(() =>
      withRetry(() => deps.client.postEvents(job.jobId, lease, batch)).then(
        () => undefined,
        (e: unknown) => {
          log(`events not delivered: ${String(e)}`);
          if (e instanceof JobsApiError && e.leaseLost) {
            leaseLost = true;
            stopController.abort();
          }
        },
      ),
    );
    return sending;
  };
  const push = (events: RunEventInput[]) => {
    queue.push(...events);
    if (queue.length >= 50) void flush();
  };
  const ticker = setInterval(() => void flush(), 300);

  push([
    {
      id: `${job.jobId}_${counter.next++}`,
      runId: job.runId,
      stepRunId: job.stepRunId,
      hostId: deps.hostId,
      type: 'step.started',
      occurredAt: new Date().toISOString(),
      source: 'runtime',
      simulated: false,
      provider: 'claude',
      correlationId: job.correlationId,
      payload: {
        worktree: tilde(worktree.path),
        repoCommit: worktree.commit,
        mode: 'headless',
        tools: write ? [...WRITE_TOOLS] : [...READ_ONLY_TOOLS],
        permissionMode: write ? 'acceptEdits' : 'dontAsk',
        ...(write ? { allowedPaths: job.allowedPaths } : {}),
        timeoutMinutes: decision.timeoutMinutes,
      },
    },
  ]);

  const args = claudeArgs(decision.claude, decision.mode);
  log(`running ${job.jobId} (${job.runId}/${job.stepKey}) in ${tilde(worktree.path)}: claude ${args.join(' ')}`);
  const child = spawn(deps.claudeBin, args, { cwd: worktree.path, env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
  const promptCtx = { remote: decision.project.remote, commit: worktree.commit };
  child.stdin.end(write ? implementPrompt(job, promptCtx) : planPrompt(job, promptCtx));

  let result: { text?: string; isError: boolean } | undefined;
  let stderrBytes = 0;
  child.stderr.on('data', (chunk: Buffer) => (stderrBytes += chunk.length)); // content stays on the host
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    result = claudeResultOf(line) ?? result;
    push(normalizeClaudeStreamLine(line, ctx));
  });

  let stopReason: 'cancelled' | 'timed_out' | undefined;
  const stop = (why: 'cancelled' | 'timed_out') => {
    if (stopReason || child.exitCode !== null) return;
    stopReason = why;
    log(`stopping ${job.jobId}: ${why}`);
    terminate(child, deps.killGraceMs ?? 5000);
  };
  const timer = setTimeout(() => stop('timed_out'), decision.timeoutMinutes * 60_000);
  const onAbort = () => {
    if (signal.reason === LEASE_LOST) leaseLost = true;
    stop('cancelled');
  };
  signal.addEventListener('abort', onAbort, { once: true });
  stopController.signal.addEventListener('abort', onAbort, { once: true });

  const exit = await new Promise<{ code: number | null; error?: string }>((resolve) => {
    child.once('error', (e) => resolve({ code: null, error: e.message }));
    child.once('close', (code) => resolve({ code }));
  });
  clearTimeout(timer);
  signal.removeEventListener('abort', onAbort);
  lines.close();
  clearInterval(ticker);
  await flush();
  await sending;

  const upload = (name: string, kind: 'plan' | 'patch' | 'summary', content: string) =>
    withRetry(() => deps.client.postArtifact(job.jobId, lease, { name, kind, content: truncate(redactString(content)) })).catch((e) => log(`artifact ${name} not stored: ${String(e)}`));
  const cleanup = () => removeWorktree(decision.repoPath, worktree.path).catch((e) => log(`worktree cleanup failed: ${String(e)}`));

  const exitCode = exit.code;
  const agentOk = !leaseLost && !stopReason && !exit.error && exitCode === 0 && !!result && !result.isError;
  if (agentOk && !write && result?.text) await upload('plan.md', 'plan', result.text);

  if (agentOk && write) {
    // The host, not the agent, decides what gets committed: stage, check paths, then commit to a new local branch.
    try {
      const staged = await stageChanges(worktree.path);
      if (!staged.files.length) {
        await cleanup();
        return finish({ outcome: 'failed', exitCode, reason: 'The agent finished without changing any files.', repoCommit: worktree.commit });
      }
      const changedFiles = staged.files.map((f) => f.path);
      const paths = checkChangedPaths(staged.files, job.allowedPaths);
      await upload(paths.ok ? 'patch.diff' : 'patch.rejected.diff', 'patch', `${staged.stat}\n\n${staged.diff}`);
      if (result?.text) await upload('implementation-summary.md', 'summary', result.text);
      if (!paths.ok) {
        await cleanup();
        const shown = paths.violations.slice(0, 5).join(', ');
        return finish({ outcome: 'failed', exitCode, reason: `Changes outside the allowed paths (${job.allowedPaths.join(', ')}): ${shown}${paths.violations.length > 5 ? ` and ${paths.violations.length - 5} more` : ''}. Nothing was committed.`.slice(0, 500), repoCommit: worktree.commit, changedFiles });
      }
      const branch = `${AGENT_BRANCH_PREFIX}${job.runId}`;
      const commit = await commitToBranch(worktree.path, branch, `Chaosmos ${job.runId}: ${job.goal.split('\n')[0]!.slice(0, 60)}\n\nWritten by Claude Code in the "${job.label}" step of Chaosmos run ${job.runId}.\nAllowed paths: ${job.allowedPaths.join(', ')}`);
      await cleanup(); // the branch stays in the clone; only the worktree directory goes
      return finish({ outcome: 'succeeded', exitCode, repoCommit: commit, branch, changedFiles });
    } catch (e) {
      await cleanup();
      return finish({ outcome: 'failed', exitCode, reason: `Could not record the change: ${(e as Error).message}`.slice(0, 500), repoCommit: worktree.commit });
    }
  }

  await cleanup();
  if (leaseLost) return { outcome: 'failed', reason: 'Lease lost; the control plane marks this step unknown.' };
  if (stopReason) return finish({ outcome: stopReason, exitCode, reason: stopReason === 'timed_out' ? `Stopped after the ${decision.timeoutMinutes}-minute limit.` : 'Stopped at the owner’s request.', repoCommit: worktree.commit });
  if (exit.error) return finish({ outcome: 'failed', exitCode, reason: `Could not start Claude Code: ${exit.error}`.slice(0, 500), repoCommit: worktree.commit });
  if (agentOk) return finish({ outcome: 'succeeded', exitCode, repoCommit: worktree.commit });
  const reason = !result ? `Claude Code exited ${exitCode} without a result${stderrBytes ? ' (stderr kept on host)' : ''}.` : result.isError ? 'Claude Code reported an error result.' : `Claude Code exited ${exitCode}.`;
  return finish({ outcome: 'failed', exitCode, reason, repoCommit: worktree.commit });
}

/**
 * Push an approved agent branch. The host re-derives remote, branch and
 * commit from the real repository, has the control plane verify and burn the
 * single-use grant for exactly that operation, and only then runs `git push`.
 */
async function runPush(
  job: JobSpec,
  lease: string,
  deps: RunnerDeps,
  project: PolicyProject,
  repoPath: string,
  counter: { next: number },
  finish: (input: JobFinishInput) => Promise<JobFinishInput>,
): Promise<JobFinishInput> {
  const target = job.push!;
  const current = await branchCommit(repoPath, target.branch);
  if (current !== target.commit) return finish({ outcome: 'failed', reason: current ? `Branch ${target.branch} moved since approval (now ${current.slice(0, 12)}); request a fresh approval.` : `Branch ${target.branch} does not exist in the clone.` });
  const url = await remoteUrl(repoPath);
  if (!url || normalizeRemote(url) !== normalizeRemote(project.remote!)) return finish({ outcome: 'failed', reason: 'The clone’s origin does not match the allowlisted remote; refusing to push.' });

  const descriptor = gitPushDescriptor({ runId: job.runId, stepRunId: job.stepRunId, hostId: deps.hostId, projectId: job.projectId, remote: url, branch: target.branch, commit: current });
  try {
    await deps.client.consumeGrant(job.jobId, lease, descriptor);
  } catch (e) {
    return finish({ outcome: 'failed', reason: `Push grant rejected — nothing was pushed (${e instanceof JobsApiError ? e.code : 'error'}: ${(e as Error).message})`.slice(0, 500) });
  }
  const started: RunEventInput = { id: `${job.jobId}_${counter.next++}`, runId: job.runId, stepRunId: job.stepRunId, hostId: deps.hostId, type: 'step.started', occurredAt: new Date().toISOString(), source: 'runtime', simulated: false, correlationId: job.correlationId, payload: { operation: 'git_push_branch', branch: target.branch, commit: target.commit, remote: normalizeRemote(url) } };
  await withRetry(() => deps.client.postEvents(job.jobId, lease, [started])).catch(() => undefined);
  try {
    await pushBranch(repoPath, target.branch);
  } catch (e) {
    return finish({ outcome: 'failed', reason: `git push failed: ${(e as Error).message}`.slice(0, 500), branch: target.branch, repoCommit: target.commit, pushed: false });
  }
  return finish({ outcome: 'succeeded', exitCode: 0, branch: target.branch, repoCommit: target.commit, pushed: true });
}

function terminate(child: ChildProcess, graceMs: number): void {
  child.kill('SIGINT');
  const t = setTimeout(() => child.exitCode === null && child.kill('SIGTERM'), graceMs);
  t.unref();
}

function truncate(text: string): string {
  if (Buffer.byteLength(text) <= JOB_ARTIFACT_MAX_BYTES) return text;
  const marker = '\n\n[truncated by host: exceeded 64 KB]';
  return Buffer.from(text).subarray(0, JOB_ARTIFACT_MAX_BYTES - marker.length - 8).toString('utf8').replace(/�+$/, '') + marker;
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let delay = 500;
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const retryable = !(e instanceof JobsApiError) || e.retryable;
      if (!retryable || i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
}
