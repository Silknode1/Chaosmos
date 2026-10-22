import { z } from 'zod';
import { AdapterCapabilitiesSchema, ProviderIdSchema } from './providers';

// ── Lifecycle vocabularies (EVENTS_AND_WORKFLOWS.md) ────────────────────────

export const RUN_STATUSES = [
  'created',
  'queued',
  'running',
  'waiting_for_approval',
  'succeeded',
  'failed',
  'cancelled',
  'unknown',
] as const;
export const RunStatusSchema = z.enum(RUN_STATUSES);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const TERMINAL_RUN_STATUSES: ReadonlySet<RunStatus> = new Set(['succeeded', 'failed', 'cancelled']);

export const STEP_STATUSES = [
  'pending',
  'ready',
  'leased',
  'running',
  'waiting_for_approval',
  'succeeded',
  'failed',
  'skipped',
  'cancelled',
  'lost',
  'unknown',
] as const;
export const StepStatusSchema = z.enum(STEP_STATUSES);
export type StepStatus = z.infer<typeof StepStatusSchema>;

export const ApprovalStatusSchema = z.enum(['pending', 'granted', 'denied', 'expired']);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

export const RiskLevelSchema = z.enum(['low', 'medium', 'high', 'critical']);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const HostStatusSchema = z.enum(['online', 'stale', 'disconnected', 'revoked', 'simulated']);
export type HostStatus = z.infer<typeof HostStatusSchema>;

export const CostProvenanceSchema = z.enum(['billed', 'estimated', 'unknown']);
export type CostProvenance = z.infer<typeof CostProvenanceSchema>;

export const SideEffectClassSchema = z.enum(['read-only', 'repo-write', 'external-write', 'deploy']);
export type SideEffectClass = z.infer<typeof SideEffectClassSchema>;

/** Columns of the operations routing map. */
export const STAGES = ['intake', 'plan', 'build', 'verify', 'approval', 'deliver'] as const;
export const StageSchema = z.enum(STAGES);
export type Stage = z.infer<typeof StageSchema>;

// ── Records returned by the control plane ───────────────────────────────────

export const StepRunSchema = z.object({
  id: z.string(),
  runId: z.string(),
  stepKey: z.string(),
  label: z.string(),
  stage: StageSchema,
  provider: ProviderIdSchema.optional(),
  hostId: z.string().optional(),
  status: StepStatusSchema,
  attempt: z.number().int(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  worktree: z.string().optional(),
  lastEventSequence: z.number().int(),
});
export type StepRun = z.infer<typeof StepRunSchema>;

export const RunSchema = z.object({
  id: z.string(),
  goal: z.string(),
  workflowId: z.string(),
  workflowVersion: z.number().int(),
  projectId: z.string(),
  status: RunStatusSchema,
  mode: z.enum(['simulated', 'live']),
  simulated: z.boolean(),
  hostId: z.string().optional(),
  createdAt: z.string(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  lastSequence: z.number().int(),
  correlationId: z.string().optional(),
});
export type Run = z.infer<typeof RunSchema>;

export const ApprovalSchema = z.object({
  id: z.string(),
  runId: z.string(),
  stepRunId: z.string().optional(),
  hostId: z.string().optional(),
  operation: z.string(),
  argumentsHash: z.string(),
  resource: z.string(),
  riskLevel: RiskLevelSchema,
  requestedBy: z.string(),
  requestedAt: z.string(),
  expiresAt: z.string(),
  policyVersion: z.string(),
  status: ApprovalStatusSchema,
  decidedBy: z.string().optional(),
  decidedAt: z.string().optional(),
  reason: z.string().optional(),
  simulated: z.boolean(),
  detail: z.record(z.string(), z.unknown()),
});
export type Approval = z.infer<typeof ApprovalSchema>;

/**
 * A repository a host has allowlisted in its own policy file. The control plane
 * only learns ids and labels — the local path never leaves the host.
 */
export const HostProjectSchema = z
  .object({
    id: z.string().regex(/^proj_[a-z0-9_]{2,60}$/),
    name: z.string().min(1).max(120),
    remote: z.string().url().optional(),
  })
  .strict();
export type HostProject = z.infer<typeof HostProjectSchema>;

export const HostSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['mac', 'linux']),
  os: z.string(),
  arch: z.string().optional(),
  status: HostStatusSchema,
  simulated: z.boolean(),
  lastHeartbeatAt: z.string().optional(),
  enrolledAt: z.string().optional(),
  revokedAt: z.string().optional(),
  maxConcurrent: z.number().int(),
  daemonVersion: z.string().optional(),
  resources: z
    .object({ cpus: z.number().optional(), memoryBytes: z.number().optional(), loadAvg1m: z.number().optional() })
    .optional(),
  adapters: z.array(AdapterCapabilitiesSchema),
  /** The daemon was started with execution enabled (both this and ENABLE_REAL_EXECUTION are required). */
  executionEnabled: z.boolean().default(false),
  projects: z.array(HostProjectSchema).default([]),
});
export type Host = z.infer<typeof HostSchema>;

export const ArtifactSchema = z.object({
  id: z.string(),
  runId: z.string(),
  stepRunId: z.string().optional(),
  kind: z.enum(['plan', 'patch', 'review', 'test-report', 'log', 'summary', 'other']),
  name: z.string(),
  sha256: z.string(),
  size: z.number().int(),
  simulated: z.boolean(),
  createdAt: z.string(),
  preview: z.string().optional(),
});
export type Artifact = z.infer<typeof ArtifactSchema>;

export const AuditEntrySchema = z.object({
  id: z.string(),
  principal: z.string(),
  action: z.string(),
  target: z.string(),
  outcome: z.enum(['allowed', 'denied', 'error']),
  occurredAt: z.string(),
  detail: z.record(z.string(), z.unknown()),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
