import { z } from 'zod';
import { HostProjectSchema, SideEffectClassSchema } from './domain';
import { ProviderIdSchema, type ProviderId } from './providers';

/** POST /api/v1/missions */
export const SIMULATION_SCENARIOS = ['nominal', 'step_failure', 'host_disconnect'] as const;
export const SimulationScenarioSchema = z.enum(SIMULATION_SCENARIOS);
export type SimulationScenario = z.infer<typeof SimulationScenarioSchema>;

export const MissionInputSchema = z
  .object({
    goal: z.string().trim().min(8, 'Describe the goal in at least 8 characters').max(2000),
    projectId: z.string().min(1),
    workflowId: z.string().min(1).default('parallel-code-review'),
    executionMode: z.enum(['simulated', 'live']),
    runMode: z.enum(['single', 'compare', 'parallel_roles']).default('parallel_roles'),
    hostPreference: z.enum(['mac', 'cloud', 'auto']).default('auto'),
    roles: z
      .object({
        plan: ProviderIdSchema,
        implement: ProviderIdSchema,
        review: ProviderIdSchema,
      })
      .default({ plan: 'claude', implement: 'codex', review: 'gemini' }),
    timeoutMinutes: z.number().int().min(1).max(240).default(30),
    allowedPaths: z.array(z.string().min(1)).max(20).default(['src/', 'tests/']),
    scenario: SimulationScenarioSchema.default('nominal'),
  })
  .strict();
export type MissionInput = z.infer<typeof MissionInputSchema>;

/** POST /api/v1/approvals/:id/decision */
export const ApprovalDecisionInputSchema = z
  .object({
    decision: z.enum(['approve_once', 'deny']),
    /** Must equal the approval's argumentsHash — binds the decision to the exact operation shown. */
    argumentsHash: z.string().min(16),
    reason: z.string().max(500).optional(),
  })
  .strict();
export type ApprovalDecisionInput = z.infer<typeof ApprovalDecisionInputSchema>;

/** POST /api/v1/hosts/enroll — performed by the host daemon with a one-time ticket. */
export const HostEnrollInputSchema = z
  .object({
    ticket: z.string().min(20),
    name: z.string().min(1).max(80),
    kind: z.enum(['mac', 'linux']),
    os: z.string().min(1),
    arch: z.string().min(1),
    daemonVersion: z.string().min(1),
  })
  .strict();
export type HostEnrollInput = z.infer<typeof HostEnrollInputSchema>;

export const HeartbeatInputSchema = z
  .object({
    daemonVersion: z.string(),
    resources: z.object({ cpus: z.number(), memoryBytes: z.number(), loadAvg1m: z.number() }),
    /** Job ids the daemon is executing; each heartbeat renews their leases. */
    runningSteps: z.array(z.string()).default([]),
    adapters: z.array(z.unknown()),
    executionEnabled: z.boolean().default(false),
    projects: z.array(HostProjectSchema).max(50).default([]),
  })
  .strict();
export type HeartbeatInput = z.infer<typeof HeartbeatInputSchema>;

export interface HeartbeatResponse {
  ok: true;
  status?: string;
  /** Jobs on this host the owner asked to cancel. */
  cancelJobs: string[];
  /** Jobs the host reported as running that it no longer holds a lease for (lapsed, finished, unknown): stop them. */
  revokedJobs: string[];
}

// ── Live execution: control plane ⇄ host daemon (pull model) ───────────────

/**
 * What the scheduler hands a host. Deliberately data-only: the host builds the
 * provider command line from its own templates and policy, never from this.
 */
export const JOB_CONTEXT_MAX_BYTES = 64 * 1024;
export const AGENT_BRANCH_PREFIX = 'chaosmos/';

export const JobSpecSchema = z
  .object({
    jobId: z.string().regex(/^job_[A-Za-z0-9_-]+$/),
    /** `agent` runs a provider CLI; `git_push` pushes an approved local branch (no model involved). */
    kind: z.enum(['agent', 'git_push']).default('agent'),
    runId: z.string(),
    stepKey: z.string(),
    stepRunId: z.string(),
    label: z.string(),
    provider: ProviderIdSchema.optional(),
    projectId: z.string(),
    goal: z.string().max(2000),
    sideEffectClass: SideEffectClassSchema,
    timeoutMinutes: z.number().int().min(1).max(240),
    correlationId: z.string().optional(),
    attempt: z.number().int().min(1),
    /** Repo-relative prefixes a write step may change; enforced by the host on the produced diff. */
    allowedPaths: z.array(z.string().min(1).max(200)).max(20).default([]),
    /** Upstream artifacts handed to this step (untrusted model output, e.g. the plan). */
    context: z.array(z.object({ name: z.string(), kind: z.string(), content: z.string().max(JOB_CONTEXT_MAX_BYTES) }).strict()).max(4).default([]),
    /** For git_push: the approved branch/commit and the approval whose single-use grant must match. */
    push: z.object({ branch: z.string().startsWith(AGENT_BRANCH_PREFIX).max(120), commit: z.string().regex(/^[0-9a-f]{40}$/), approvalId: z.string() }).strict().optional(),
  })
  .strict();
export type JobSpec = z.infer<typeof JobSpecSchema>;

export const JobClaimResponseSchema = z.object({
  job: JobSpecSchema.nullable(),
  leaseToken: z.string().optional(),
  leaseExpiresAt: z.string().optional(),
});
export type JobClaimResponse = z.infer<typeof JobClaimResponseSchema>;

/** POST /hosts/:id/jobs/:jobId/events — events must belong to the leased job. */
export const JobEventsInputSchema = z.object({ events: z.array(z.unknown()).min(1).max(200) }).strict();

export const JOB_ARTIFACT_MAX_BYTES = 64 * 1024;
export const JobArtifactInputSchema = z
  .object({
    name: z.string().regex(/^[A-Za-z0-9._-]{1,80}$/),
    kind: z.enum(['plan', 'patch', 'review', 'summary', 'log', 'other']),
    content: z.string().max(JOB_ARTIFACT_MAX_BYTES),
  })
  .strict();
export type JobArtifactInput = z.infer<typeof JobArtifactInputSchema>;

export const JOB_OUTCOMES = ['succeeded', 'failed', 'cancelled', 'timed_out', 'refused'] as const;
export const JobFinishInputSchema = z
  .object({
    outcome: z.enum(JOB_OUTCOMES),
    exitCode: z.number().int().nullable().optional(),
    reason: z.string().max(500).optional(),
    repoCommit: z.string().regex(/^[0-9a-f]{7,40}$/).optional(),
    /** Write steps: the local branch the host committed to and the files it changed. */
    branch: z.string().startsWith(AGENT_BRANCH_PREFIX).max(120).optional(),
    changedFiles: z.array(z.string().max(300)).max(500).optional(),
    pushed: z.boolean().optional(),
    /** Write steps: owner-configured checks the host ran on the committed branch. */
    checks: z
      .object({
        status: z.enum(['passed', 'failed', 'timed_out', 'error', 'not_configured']),
        durationMs: z.number().int().nonnegative().optional(),
        commands: z.array(z.string().max(300)).max(8).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type JobFinishInput = z.infer<typeof JobFinishInputSchema>;

/** POST /api/v1/missions/preflight — side-effect free readiness check for a live mission. */
export interface MissionPreflight {
  liveCapable: boolean;
  blockers: string[];
  hostId?: string;
  hostName?: string;
  /** How the chosen host's CLI authenticates, so the composer can say who pays. */
  authMethod?: 'subscription' | 'api_key' | 'unknown';
  /** Same, for every provider the mission's agent steps use. */
  providerAuth?: { provider: ProviderId; authMethod: 'subscription' | 'api_key' | 'unknown' }[];
}

export const ApiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
