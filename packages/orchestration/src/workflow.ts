import { z } from 'zod';
import { ProviderIdSchema, SideEffectClassSchema, StageSchema, type ProviderId, type Stage } from '@chaosmos/contracts';

/**
 * Workflow definition schema (compiled form of the DSL sketched in
 * examples/parallel-code-review.workflow.yaml). Published versions are immutable.
 */
export const StepTypeSchema = z.enum(['agent', 'tests', 'human_approval', 'git_pull_request', 'git_push']);
export type StepType = z.infer<typeof StepTypeSchema>;

export const WorkflowStepSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9_]*$/),
    label: z.string().min(1),
    type: StepTypeSchema,
    stage: StageSchema,
    /** Role name a mission can rebind to a different provider (agent steps only). */
    role: z.enum(['plan', 'implement', 'review']).optional(),
    provider: ProviderIdSchema.optional(),
    needs: z.array(z.string()).default([]),
    sideEffectClass: SideEffectClassSchema,
    outputs: z.array(z.string()).default([]),
    workspace: z.enum(['none', 'isolated-worktree']).default('none'),
    /** Step id of the human_approval gate that must grant before this step may run. */
    requiresApproval: z.string().optional(),
    timeoutMinutes: z.number().int().positive().default(30),
  })
  .strict();
export type WorkflowStep = z.infer<typeof WorkflowStepSchema>;

export const WorkflowDefinitionSchema = z
  .object({
    id: z.string().min(1),
    version: z.number().int().positive(),
    name: z.string().min(1),
    security: z.object({
      projectAccess: z.literal('allowlisted-only'),
      productionDeploy: z.literal('never'),
      mergeRequiresFreshApproval: z.boolean(),
    }),
    concurrency: z.object({ maxParallelSteps: z.number().int().positive() }),
    steps: z.array(WorkflowStepSchema).min(1),
  })
  .strict();
export type WorkflowDefinition = z.infer<typeof WorkflowDefinitionSchema>;

/** The starter workflow, translated 1:1 from examples/parallel-code-review.workflow.yaml. */
export const PARALLEL_CODE_REVIEW: WorkflowDefinition = WorkflowDefinitionSchema.parse({
  id: 'parallel-code-review',
  version: 1,
  name: 'Plan, parallel implement/review, verify and seek approval',
  security: { projectAccess: 'allowlisted-only', productionDeploy: 'never', mergeRequiresFreshApproval: true },
  concurrency: { maxParallelSteps: 2 },
  steps: [
    { id: 'plan', label: 'Plan', type: 'agent', stage: 'plan', role: 'plan', provider: 'claude', sideEffectClass: 'read-only', outputs: ['plan.md'] },
    { id: 'implementation', label: 'Implement', type: 'agent', stage: 'build', role: 'implement', provider: 'codex', needs: ['plan'], workspace: 'isolated-worktree', sideEffectClass: 'repo-write', outputs: ['patch.diff', 'implementation-summary.md'] },
    { id: 'independent_review', label: 'Review', type: 'agent', stage: 'build', role: 'review', provider: 'gemini', needs: ['plan'], workspace: 'isolated-worktree', sideEffectClass: 'read-only', outputs: ['review.md'] },
    { id: 'verify', label: 'Verify', type: 'tests', stage: 'verify', needs: ['implementation', 'independent_review'], sideEffectClass: 'repo-write', outputs: ['test-results.json'] },
    { id: 'request_approval', label: 'Approval', type: 'human_approval', stage: 'approval', needs: ['verify'], sideEffectClass: 'read-only' },
    { id: 'propose_pr', label: 'Propose PR', type: 'git_pull_request', stage: 'deliver', needs: ['request_approval'], sideEffectClass: 'external-write', requiresApproval: 'request_approval' },
  ],
});

/** One read-only agent step: the first workflow the host runtime can execute for real. */
export const READONLY_PLAN: WorkflowDefinition = WorkflowDefinitionSchema.parse({
  id: 'readonly-plan',
  version: 1,
  name: 'Read-only plan in a disposable worktree',
  security: { projectAccess: 'allowlisted-only', productionDeploy: 'never', mergeRequiresFreshApproval: true },
  concurrency: { maxParallelSteps: 1 },
  steps: [
    { id: 'plan', label: 'Plan', type: 'agent', stage: 'plan', role: 'plan', provider: 'claude', sideEffectClass: 'read-only', workspace: 'isolated-worktree', outputs: ['plan.md'], timeoutMinutes: 10 },
  ],
});

/**
 * Plan, implement on a local branch, then push only after a hash-bound approval.
 * The implement step's writes are confined to the mission's allowed paths.
 */
export const PLAN_IMPLEMENT: WorkflowDefinition = WorkflowDefinitionSchema.parse({
  id: 'plan-implement',
  version: 1,
  name: 'Plan, implement on a local branch, push after approval',
  security: { projectAccess: 'allowlisted-only', productionDeploy: 'never', mergeRequiresFreshApproval: true },
  concurrency: { maxParallelSteps: 1 },
  steps: [
    { id: 'plan', label: 'Plan', type: 'agent', stage: 'plan', role: 'plan', provider: 'claude', sideEffectClass: 'read-only', workspace: 'isolated-worktree', outputs: ['plan.md'], timeoutMinutes: 10 },
    { id: 'implement', label: 'Implement', type: 'agent', stage: 'build', role: 'implement', provider: 'claude', needs: ['plan'], sideEffectClass: 'repo-write', workspace: 'isolated-worktree', outputs: ['patch.diff'], timeoutMinutes: 20 },
    { id: 'request_approval', label: 'Approval', type: 'human_approval', stage: 'approval', needs: ['implement'], sideEffectClass: 'read-only' },
    { id: 'push_branch', label: 'Push branch', type: 'git_push', stage: 'deliver', needs: ['request_approval'], sideEffectClass: 'external-write', requiresApproval: 'request_approval' },
  ],
});

export const BUILTIN_WORKFLOWS: Record<string, WorkflowDefinition> = {
  [PARALLEL_CODE_REVIEW.id]: PARALLEL_CODE_REVIEW,
  [READONLY_PLAN.id]: READONLY_PLAN,
  [PLAN_IMPLEMENT.id]: PLAN_IMPLEMENT,
};

/** Providers whose host runtime can execute a step today (others are probe-only). */
export const LIVE_EXECUTABLE_PROVIDERS: readonly ProviderId[] = ['claude', 'codex'];

/**
 * Why a (role-bound) workflow cannot run live yet. The host runtime executes
 * agent steps (read-only, or repo-write confined to allowed paths), approval
 * gates, and approval-gated branch pushes. Tests and PR steps still wait.
 */
export function liveSupportIssues(def: WorkflowDefinition): string[] {
  const issues: string[] = [];
  for (const s of def.steps) {
    if (s.type === 'agent') {
      if (s.sideEffectClass !== 'read-only' && s.sideEffectClass !== 'repo-write') issues.push(`Step "${s.label}" is ${s.sideEffectClass}; live agent steps may only read or write the repository.`);
      else if (s.provider && !LIVE_EXECUTABLE_PROVIDERS.includes(s.provider)) issues.push(`Step "${s.label}" uses ${s.provider}, which has no live runner yet (Claude Code and Codex only).`);
    } else if (s.type === 'git_push') {
      if (!s.requiresApproval) issues.push(`Step "${s.label}" pushes without an approval gate.`);
    } else if (s.type !== 'human_approval') {
      issues.push(`Step "${s.label}" is a ${s.type.replace(/_/g, ' ')} step, which has no live runner yet.`);
    }
  }
  return issues;
}

/** Rebind role providers for a mission without mutating the published definition. */
export function bindRoles(
  def: WorkflowDefinition,
  roles: Partial<Record<'plan' | 'implement' | 'review', ProviderId>>,
): WorkflowDefinition {
  return {
    ...def,
    steps: def.steps.map((s) => (s.role && roles[s.role] ? { ...s, provider: roles[s.role] } : s)),
  };
}

export type ValidationIssue = { code: string; message: string; stepId?: string };

/**
 * Static validation: duplicate ids, unknown deps, cycles, agent steps without a
 * provider, external writes without an approval gate, unbounded parallelism.
 */
export function validateWorkflow(def: WorkflowDefinition): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const ids = new Set<string>();
  for (const s of def.steps) {
    if (ids.has(s.id)) issues.push({ code: 'duplicate_step', message: `Duplicate step id "${s.id}"`, stepId: s.id });
    ids.add(s.id);
  }
  const byId = new Map(def.steps.map((s) => [s.id, s]));
  for (const s of def.steps) {
    for (const n of s.needs) {
      if (!byId.has(n)) issues.push({ code: 'unknown_dependency', message: `Step "${s.id}" needs unknown step "${n}"`, stepId: s.id });
    }
    if (s.type === 'agent' && !s.provider) {
      issues.push({ code: 'missing_provider', message: `Agent step "${s.id}" has no provider`, stepId: s.id });
    }
    if ((s.sideEffectClass === 'external-write' || s.sideEffectClass === 'deploy') && !s.requiresApproval) {
      issues.push({ code: 'missing_approval_gate', message: `Step "${s.id}" performs ${s.sideEffectClass} without an approval gate`, stepId: s.id });
    }
    if (s.requiresApproval) {
      const gate = byId.get(s.requiresApproval);
      if (!gate || gate.type !== 'human_approval') {
        issues.push({ code: 'invalid_approval_gate', message: `Step "${s.id}" references "${s.requiresApproval}" which is not a human_approval step`, stepId: s.id });
      } else if (!ancestors(def, s.id).has(gate.id)) {
        issues.push({ code: 'approval_not_upstream', message: `Approval gate "${gate.id}" must precede "${s.id}"`, stepId: s.id });
      }
    }
    if (s.sideEffectClass === 'deploy') {
      issues.push({ code: 'deploy_forbidden', message: `Step "${s.id}" deploys; production deploy is disabled in v1`, stepId: s.id });
    }
  }
  if (def.concurrency.maxParallelSteps > 4) {
    issues.push({ code: 'unbounded_parallelism', message: `maxParallelSteps ${def.concurrency.maxParallelSteps} exceeds host limit 4` });
  }
  const cycle = findCycle(def);
  if (cycle) issues.push({ code: 'cycle', message: `Dependency cycle: ${cycle.join(' → ')}` });
  return issues;
}

function findCycle(def: WorkflowDefinition): string[] | null {
  const byId = new Map(def.steps.map((s) => [s.id, s]));
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (id: string): string[] | null => {
    const st = state.get(id);
    if (st === 'done') return null;
    if (st === 'visiting') return [...stack.slice(stack.indexOf(id)), id];
    state.set(id, 'visiting');
    stack.push(id);
    for (const n of byId.get(id)?.needs ?? []) {
      if (!byId.has(n)) continue;
      const c = visit(n);
      if (c) return c;
    }
    stack.pop();
    state.set(id, 'done');
    return null;
  };
  for (const s of def.steps) {
    const c = visit(s.id);
    if (c) return c;
  }
  return null;
}

export function ancestors(def: WorkflowDefinition, stepId: string): Set<string> {
  const byId = new Map(def.steps.map((s) => [s.id, s]));
  const out = new Set<string>();
  const walk = (id: string) => {
    for (const n of byId.get(id)?.needs ?? []) {
      if (!out.has(n)) {
        out.add(n);
        walk(n);
      }
    }
  };
  walk(stepId);
  return out;
}

/** Topological layers (Kahn). Assumes a validated, acyclic definition. */
export function topologicalLayers(def: WorkflowDefinition): string[][] {
  const remaining = new Map(def.steps.map((s) => [s.id, new Set(s.needs)]));
  const layers: string[][] = [];
  while (remaining.size > 0) {
    const ready = [...remaining.entries()].filter(([, deps]) => deps.size === 0).map(([id]) => id);
    if (ready.length === 0) throw new Error('Workflow contains a cycle');
    layers.push(ready);
    for (const id of ready) remaining.delete(id);
    for (const deps of remaining.values()) for (const id of ready) deps.delete(id);
  }
  return layers;
}

export function stageOf(def: WorkflowDefinition, stepKey: string): Stage | undefined {
  return def.steps.find((s) => s.id === stepKey)?.stage;
}
