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
    /** Refuse to run unless the CLI reports a subscription login (owner approved plan quota, not per-token billing). */
    requireSubscription: z.boolean().default(true),
  })
  .strict();

export const CodexPolicySchema = z
  .object({
    /** Off until the owner opts in on this host (`enable-provider codex`). */
    enabled: z.boolean().default(false),
    model: z.string().regex(/^[A-Za-z0-9._-]{1,60}$/).optional(),
    maxTimeoutMinutes: z.number().int().min(1).max(60).default(10),
    requireSubscription: z.boolean().default(true),
  })
  .strict();

const Argv = z.array(z.string().min(1).max(200)).min(1).max(20);

/** Owner-set commands the host runs on an agent branch before asking for push approval. Argv only, never a shell. */
export const ChecksPolicySchema = z
  .object({
    setup: z.array(Argv).max(4).default([]),
    test: z.array(Argv).min(1).max(4),
    timeoutMinutes: z.number().int().min(1).max(30).default(10),
  })
  .strict();
export type ChecksPolicy = z.infer<typeof ChecksPolicySchema>;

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
          /** Owner opt-in: run these on every agent branch. Runs repo code as the owner — not sandboxed. */
          checks: ChecksPolicySchema.optional(),
        }).strict(),
      )
      .max(50)
      .default([]),
    providers: z.object({ claude: ClaudePolicySchema.optional(), codex: CodexPolicySchema.optional() }).strict().default({}),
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
export function allowProject(policy: HostPolicy | undefined, project: Omit<PolicyProject, 'allowPush' | 'checks'> & { allowPush?: boolean }, workspaceRoot = defaultWorkspaceRoot()): HostPolicy {
  const base: HostPolicy = policy ?? { version: 1, workspaceRoot, projects: [], providers: { claude: ClaudePolicySchema.parse({}) } };
  const check = resolveWithinRoot(base.workspaceRoot, project.repoPath);
  if (!check.ok) throw new Error(`Repository ${project.repoPath} is ${check.reason === 'outside_root' ? 'outside' : 'not found under'} the workspace root ${base.workspaceRoot}`);
  const previous = base.projects.find((p) => p.id === project.id);
  return { ...base, projects: [...base.projects.filter((p) => p.id !== project.id), { ...project, allowPush: project.allowPush ?? previous?.allowPush ?? false, ...(previous?.checks ? { checks: previous.checks } : {}), repoPath: check.resolved }] };
}

/** Set or clear (checks undefined) the host-run checks of an allowlisted project. */
export function setProjectChecks(policy: HostPolicy, projectId: string, checks: ChecksPolicy | undefined): HostPolicy {
  const project = policy.projects.find((p) => p.id === projectId);
  if (!project) throw new Error(`Project ${projectId} is not allowlisted; run allow-project first.`);
  const { checks: _old, ...rest } = project;
  const next: PolicyProject = checks ? { ...rest, checks: ChecksPolicySchema.parse(checks) } : rest;
  return { ...policy, projects: policy.projects.map((p) => (p.id === projectId ? next : p)) };
}

/** What the control plane may know: ids and labels, never local paths. */
export function advertisedProjects(policy: HostPolicy | undefined): HostProject[] {
  return (policy?.projects ?? []).map(({ id, name, remote }) => (remote ? { id, name, remote } : { id, name }));
}

export type JobMode = 'read' | 'write' | 'push';

export type ClaudePolicy = z.infer<typeof ClaudePolicySchema>;
export type CodexPolicy = z.infer<typeof CodexPolicySchema>;
export type AgentSettings = { provider: 'claude'; settings: ClaudePolicy } | { provider: 'codex'; settings: CodexPolicy };

export type JobDecision =
  | { ok: true; mode: JobMode; project: PolicyProject; repoPath: string; timeoutMinutes: number; agent?: AgentSettings }
  | { ok: false; reason: string };

/** Turn a provider on or off for this host; first enable seeds conservative defaults. */
export function setProviderEnabled(policy: HostPolicy, provider: 'claude' | 'codex', enabled: boolean, model?: string): HostPolicy {
  const providers = { ...policy.providers };
  if (provider === 'claude') providers.claude = ClaudePolicySchema.parse({ ...(providers.claude ?? {}), enabled, ...(model ? { model } : {}) });
  else providers.codex = CodexPolicySchema.parse({ ...(providers.codex ?? {}), enabled, ...(model ? { model } : {}) });
  return { ...policy, providers };
}

/** Re-check every job against local policy before anything is created or spawned. */
export function checkJob(job: JobSpec, policy: HostPolicy): JobDecision {
  if (!/^run_[A-Za-z0-9_-]{4,80}$/.test(job.runId) || !/^[a-z][a-z0-9_]{0,40}$/.test(job.stepKey)) return { ok: false, reason: 'Job identifiers are malformed.' };
  const project = policy.projects.find((p) => p.id === job.projectId);
  if (!project) return { ok: false, reason: `Project ${job.projectId} is not in this host's allowlist.` };
  const repo = resolveWithinRoot(policy.workspaceRoot, project.repoPath);
  if (!repo.ok) return { ok: false, reason: `Repository for ${job.projectId} is ${repo.reason === 'outside_root' ? 'outside the workspace root' : 'missing'}.` };
  if (!existsSync(path.join(repo.resolved, '.git'))) return { ok: false, reason: `Repository for ${job.projectId} is not a git checkout.` };
  if (job.kind === 'git_push') {
    if (!project.allowPush || !project.remote) return { ok: false, reason: `Pushing is not enabled for ${job.projectId} in the host policy.` };
    if (!job.push || job.sideEffectClass !== 'external-write') return { ok: false, reason: 'Push job is missing its approved target.' };
    return { ok: true, mode: 'push', project, repoPath: repo.resolved, timeoutMinutes: job.timeoutMinutes };
  }

  let agent: AgentSettings;
  if (job.provider === 'claude') agent = { provider: 'claude', settings: policy.providers.claude ?? ClaudePolicySchema.parse({ enabled: false }) };
  else if (job.provider === 'codex') agent = { provider: 'codex', settings: policy.providers.codex ?? CodexPolicySchema.parse({}) };
  else return { ok: false, reason: `No live runner for ${job.provider ?? 'this provider'} on this host.` };
  if (!agent.settings.enabled) return { ok: false, reason: `${agent.provider === 'claude' ? 'Claude Code' : 'Codex'} execution is disabled in the host policy.` };

  let mode: JobMode;
  if (job.sideEffectClass === 'read-only') mode = 'read';
  else if (job.sideEffectClass === 'repo-write') {
    const paths = normalizeAllowedPaths(job.allowedPaths);
    if (!paths.ok) return { ok: false, reason: paths.reason };
    mode = 'write';
  } else return { ok: false, reason: `Agent steps may not perform ${job.sideEffectClass} on this host.` };
  return { ok: true, mode, project, repoPath: repo.resolved, timeoutMinutes: Math.min(job.timeoutMinutes, agent.settings.maxTimeoutMinutes), agent };
}
