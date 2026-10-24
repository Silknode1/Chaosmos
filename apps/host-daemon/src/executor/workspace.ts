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
    execFile('git', args, { cwd, env: childEnv(), timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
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

export interface StagedChanges {
  files: { path: string; mode: string }[];
  diff: string;
  stat: string;
}

/** Stage everything the agent changed and describe it (paths, modes, unified diff). */
export async function stageChanges(worktreePath: string): Promise<StagedChanges> {
  await git(['add', '-A'], worktreePath);
  const raw = await git(['diff', '--cached', '--raw', '--no-renames', '-z'], worktreePath);
  const parts = raw.split('\0').filter(Boolean);
  const files: StagedChanges['files'] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    // ":<oldmode> <newmode> <oldsha> <newsha> <status>" then the path
    const meta = parts[i]!.split(' ');
    files.push({ path: parts[i + 1]!, mode: meta[1] ?? '' });
  }
  const diff = await git(['diff', '--cached', '--no-color', '--no-ext-diff'], worktreePath);
  const stat = await git(['diff', '--cached', '--stat', '--no-color'], worktreePath);
  return { files, diff, stat };
}

/** Commit the staged change onto a new local branch. Never touches the default branch. */
export async function commitToBranch(worktreePath: string, branch: string, agentLabel: string, message: string): Promise<string> {
  await git(['switch', '--create', branch], worktreePath);
  const author = { GIT_AUTHOR_NAME: `Chaosmos agent (${agentLabel})`, GIT_AUTHOR_EMAIL: 'chaosmos-agent@users.noreply.github.com' };
  await gitWithEnv(['-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-q', '-m', message], worktreePath, author);
  return git(['rev-parse', 'HEAD'], worktreePath);
}

export async function branchCommit(repoPath: string, branch: string): Promise<string | undefined> {
  return git(['rev-parse', '--verify', `refs/heads/${branch}^{commit}`], repoPath).catch(() => undefined);
}

export async function remoteUrl(repoPath: string, name = 'origin'): Promise<string | undefined> {
  return git(['remote', 'get-url', name], repoPath).catch(() => undefined);
}

/** Plain fast-forward push of one branch to the same name. No force, no tags. */
export async function pushBranch(repoPath: string, branch: string): Promise<void> {
  await gitWithEnv(['push', '--no-follow-tags', 'origin', `refs/heads/${branch}:refs/heads/${branch}`], repoPath, { GIT_TERMINAL_PROMPT: '0' }, 120_000);
}

function gitWithEnv(args: string[], cwd: string, extra: Record<string, string>, timeout = 30_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, env: { ...childEnv(), ...extra }, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`git ${args.find((a) => !a.startsWith('-') && !a.includes('=')) ?? ''} failed: ${(stderr || err.message).trim().slice(0, 300)}`));
      else resolve(stdout.trim());
    });
  });
}
