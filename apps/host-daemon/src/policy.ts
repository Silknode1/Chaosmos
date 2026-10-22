import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { HostProjectSchema, type HostProject, type JobSpec } from '@chaosmos/contracts';
import { normalizeAllowedPaths, resolveWithinRoot } from '@chaosmos/policy';

/**
 * Host-side execution policy (SECURITY.md: "Worker runtime verifies policies at
 * tool/process execution time"). This file — not the control plane — decides
 * which repositories exist on this machine and what may run against them.
 */

export const ClaudePolicySchema = z
  .object({
    enabled: z.boolean().default(true),
    /** Model alias passed to --model; omit to use the CLI's default. */
    model: z.string().regex(/^[A-Za-z0-9._-]{1,60}$/).optional(),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('low'),
    /** Claude Code's own --max-budget-usd guard (its client-side estimate). */
    maxBudgetUsd: z.number().positive().max(20).default(0.5),
    maxTimeoutMinutes: z.number().int().min(1).max(60).default(10),
  })
  .strict();

export const HostPolicySchema = z
  .object({
    version: z.literal(1),
    /** Every repository and worktree must resolve inside this directory. */
    workspaceRoot: z.string().min(1),
    projects: z
      .array(
        HostProjectSchema.extend({
          repoPath: z.string().min(1),
          /** Owner opt-in: approved agent branches may be pushed to this project's `remote`. */
          allowPush: z.boolean().default(false),
        }).strict(),
      )
      .max(50)
      .default([]),
    providers: z.object({ claude: ClaudePolicySchema.optional() }).strict().default({}),
  })
  .strict();
export type HostPolicy = z.infer<typeof HostPolicySchema>;
export type PolicyProject = HostPolicy['projects'][number];

export const policyPath = (stateDir: string) => path.join(stateDir, 'policy.json');
export const defaultWorkspaceRoot = () => path.join(os.homedir(), 'ChaosmosWorkspaces');

export function loadPolicy(stateDir: string): HostPolicy | undefined {
  const file = policyPath(stateDir);
  if (!existsSync(file)) return undefined;
  return HostPolicySchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export function savePolicy(stateDir: string, policy: HostPolicy): string {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const file = policyPath(stateDir);
  writeFileSync(file, `${JSON.stringify(HostPolicySchema.parse(policy), null, 2)}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return file;
}

/** Add or replace one allowlisted project; the repo must already sit inside the workspace root. */
export function allowProject(policy: HostPolicy | undefined, project: Omit<PolicyProject, 'allowPush'> & { allowPush?: boolean }, workspaceRoot = defaultWorkspaceRoot()): HostPolicy {
  const base: HostPolicy = policy ?? { version: 1, workspaceRoot, projects: [], providers: { claude: ClaudePolicySchema.parse({}) } };
  const check = resolveWithinRoot(base.workspaceRoot, project.repoPath);
  if (!check.ok) throw new Error(`Repository ${project.repoPath} is ${check.reason === 'outside_root' ? 'outside' : 'not found under'} the workspace root ${base.workspaceRoot}`);
  const previous = base.projects.find((p) => p.id === project.id);
  return { ...base, projects: [...base.projects.filter((p) => p.id !== project.id), { ...project, allowPush: project.allowPush ?? previous?.allowPush ?? false, repoPath: check.resolved }] };
}

/** What the control plane may know: ids and labels, never local paths. */
export function advertisedProjects(policy: HostPolicy | undefined): HostProject[] {
  return (policy?.projects ?? []).map(({ id, name, remote }) => (remote ? { id, name, remote } : { id, name }));
}

export type JobMode = 'read' | 'write' | 'push';

export type JobDecision =
  | { ok: true; mode: JobMode; project: PolicyProject; repoPath: string; timeoutMinutes: number; claude: z.infer<typeof ClaudePolicySchema> }
  | { ok: false; reason: string };

/** Re-check every job against local policy before anything is created or spawned. */
export function checkJob(job: JobSpec, policy: HostPolicy): JobDecision {
  if (!/^run_[A-Za-z0-9_-]{4,80}$/.test(job.runId) || !/^[a-z][a-z0-9_]{0,40}$/.test(job.stepKey)) return { ok: false, reason: 'Job identifiers are malformed.' };
  const project = policy.projects.find((p) => p.id === job.projectId);
  if (!project) return { ok: false, reason: `Project ${job.projectId} is not in this host's allowlist.` };
  const repo = resolveWithinRoot(policy.workspaceRoot, project.repoPath);
  if (!repo.ok) return { ok: false, reason: `Repository for ${job.projectId} is ${repo.reason === 'outside_root' ? 'outside the workspace root' : 'missing'}.` };
  if (!existsSync(path.join(repo.resolved, '.git'))) return { ok: false, reason: `Repository for ${job.projectId} is not a git checkout.` };
  const claude = policy.providers.claude ?? ClaudePolicySchema.parse({ enabled: false });

  let mode: JobMode;
  if (job.kind === 'git_push') {
    if (!project.allowPush || !project.remote) return { ok: false, reason: `Pushing is not enabled for ${job.projectId} in the host policy.` };
    if (!job.push || job.sideEffectClass !== 'external-write') return { ok: false, reason: 'Push job is missing its approved target.' };
    mode = 'push';
  } else {
    if (job.provider !== 'claude') return { ok: false, reason: `No live runner for ${job.provider ?? 'this provider'} on this host.` };
    if (!claude.enabled) return { ok: false, reason: 'Claude Code execution is disabled in the host policy.' };
    if (job.sideEffectClass === 'read-only') mode = 'read';
    else if (job.sideEffectClass === 'repo-write') {
      const paths = normalizeAllowedPaths(job.allowedPaths);
      if (!paths.ok) return { ok: false, reason: paths.reason };
      mode = 'write';
    } else return { ok: false, reason: `Agent steps may not perform ${job.sideEffectClass} on this host.` };
  }
  return { ok: true, mode, project, repoPath: repo.resolved, timeoutMinutes: Math.min(job.timeoutMinutes, claude.maxTimeoutMinutes), claude };
}
