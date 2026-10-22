import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { resolveWithinRoot } from '@chaosmos/policy';
import { childEnv } from './env';

/**
 * Per-step git worktrees (ARCHITECTURE.md: "per-step distinct mutable dirs").
 * A worktree is a convenience for isolation of *files*, not a security
 * boundary — containment is enforced by path checks and the provider's
 * read-only tool set.
 */

function git(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, env: childEnv(), timeout: 30_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`git ${args[0]} failed: ${(stderr || err.message).trim().slice(0, 300)}`));
      else resolve(stdout.trim());
    });
  });
}

export interface Worktree {
  path: string;
  commit: string;
}

export async function createWorktree(opts: { workspaceRoot: string; repoPath: string; runId: string; stepKey: string; attempt: number }): Promise<Worktree> {
  const parent = path.join(opts.workspaceRoot, 'worktrees', opts.runId);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const parentCheck = resolveWithinRoot(opts.workspaceRoot, parent);
  if (!parentCheck.ok) throw new Error(`Worktree parent escapes the workspace root (${parentCheck.reason})`);
  const target = path.join(parentCheck.resolved, `${opts.stepKey}-${opts.attempt}`);
  if (existsSync(target)) throw new Error('Worktree already exists for this step attempt; refusing to reuse it');
  const commit = await git(['rev-parse', '--verify', 'HEAD^{commit}'], opts.repoPath);
  await git(['worktree', 'add', '--detach', target, commit], opts.repoPath);
  const check = resolveWithinRoot(opts.workspaceRoot, target);
  if (!check.ok) {
    await removeWorktree(opts.repoPath, target).catch(() => undefined);
    throw new Error(`Worktree resolved outside the workspace root (${check.reason})`);
  }
  return { path: check.resolved, commit };
}

export async function removeWorktree(repoPath: string, worktreePath: string): Promise<void> {
  await git(['worktree', 'remove', '--force', worktreePath], repoPath);
}
