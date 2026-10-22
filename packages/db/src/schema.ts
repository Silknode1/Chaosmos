import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * Durable control-plane schema (DATA_API_CONTRACTS.md). run_events is the
 * append-only observability ledger; runs/step_runs are projections written in
 * the same transaction as the event that produced them.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' });

export const projects = pgTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  sensitivity: text('sensitivity').notNull().default('internal'),
  repoRoot: text('repo_root'),
  localOnly: boolean('local_only').notNull().default(false),
  allowedHosts: jsonb('allowed_hosts').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  simulated: boolean('simulated').notNull().default(false),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const hosts = pgTable('hosts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind').notNull(), // mac | linux
  os: text('os').notNull(),
  arch: text('arch'),
  simulated: boolean('simulated').notNull().default(false),
  credentialHash: text('credential_hash'),
  enrolledAt: ts('enrolled_at'),
  lastHeartbeatAt: ts('last_heartbeat_at'),
  revokedAt: ts('revoked_at'),
  maxConcurrent: integer('max_concurrent').notNull().default(2),
  daemonVersion: text('daemon_version'),
  resources: jsonb('resources').$type<Record<string, number>>(),
  adapters: jsonb('adapters').$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
  runningSteps: jsonb('running_steps').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  executionEnabled: boolean('execution_enabled').notNull().default(false),
  /** Allowlisted projects reported by the host's own policy file (ids + labels only). */
  projects: jsonb('projects').$type<{ id: string; name: string; remote?: string }[]>().notNull().default(sql`'[]'::jsonb`),
});

/**
 * Live dispatch queue (pull model). A host claims a job, receives a one-time
 * lease token (stored hashed), renews the lease with heartbeats and may only
 * report events for the job it holds.
 */
export const jobs = pgTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    runId: text('run_id').notNull().references(() => runs.id),
    stepKey: text('step_key').notNull(),
    stepRunId: text('step_run_id').notNull(),
    hostId: text('host_id').notNull(),
    provider: text('provider').notNull(),
    projectId: text('project_id').notNull(),
    status: text('status').notNull(), // queued | leased | running | succeeded | failed | cancelled | lost
    spec: jsonb('spec').notNull(),
    attempt: integer('attempt').notNull().default(1),
    leaseTokenHash: text('lease_token_hash'),
    leaseExpiresAt: ts('lease_expires_at'),
    cancelRequested: boolean('cancel_requested').notNull().default(false),
    outcome: jsonb('outcome'),
    createdAt: ts('created_at').notNull(),
    claimedAt: ts('claimed_at'),
    finishedAt: ts('finished_at'),
  },
  (t) => [uniqueIndex('jobs_run_step_attempt').on(t.runId, t.stepKey, t.attempt), index('jobs_host_status_idx').on(t.hostId, t.status)],
);

export const enrollmentTickets = pgTable('enrollment_tickets', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: ts('created_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  usedByHostId: text('used_by_host_id'),
});

export const workflows = pgTable('workflows', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  latestVersion: integer('latest_version').notNull(),
});

export const workflowVersions = pgTable(
  'workflow_versions',
  {
    id: text('id').primaryKey(),
    workflowId: text('workflow_id').notNull().references(() => workflows.id),
    version: integer('version').notNull(),
    definition: jsonb('definition').notNull(),
    publishedAt: ts('published_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('workflow_versions_wf_version').on(t.workflowId, t.version)],
);

export const runs = pgTable(
  'runs',
  {
    id: text('id').primaryKey(),
    workflowId: text('workflow_id').notNull(),
    workflowVersion: integer('workflow_version').notNull(),
    projectId: text('project_id').notNull().references(() => projects.id),
    goal: text('goal').notNull(),
    status: text('status').notNull(),
    mode: text('mode').notNull(), // simulated | live
    simulated: boolean('simulated').notNull(),
    hostId: text('host_id'),
    correlationId: text('correlation_id'),
    config: jsonb('config').notNull().default(sql`'{}'::jsonb`),
    projection: jsonb('projection').notNull(),
    lastSequence: integer('last_sequence').notNull().default(0),
    createdAt: ts('created_at').notNull(),
    startedAt: ts('started_at'),
    endedAt: ts('ended_at'),
  },
  (t) => [index('runs_status_idx').on(t.status), index('runs_created_idx').on(t.createdAt)],
);

export const stepRuns = pgTable(
  'step_runs',
  {
    id: text('id').primaryKey(),
    runId: text('run_id').notNull().references(() => runs.id),
    stepKey: text('step_key').notNull(),
    label: text('label').notNull(),
    stage: text('stage').notNull(),
    provider: text('provider'),
    hostId: text('host_id'),
    status: text('status').notNull(),
    attempt: integer('attempt').notNull().default(1),
    worktree: text('worktree'),
    startedAt: ts('started_at'),
    endedAt: ts('ended_at'),
    lastEventSequence: integer('last_event_sequence').notNull(),
  },
  (t) => [uniqueIndex('step_runs_run_step').on(t.runId, t.stepKey)],
);

export const runEvents = pgTable(
  'run_events',
  {
    /** Global ledger cursor for the cross-run stream. */
    cursor: bigserial('cursor', { mode: 'number' }).primaryKey(),
    id: text('id').notNull().unique(),
    runId: text('run_id').notNull().references(() => runs.id),
    stepRunId: text('step_run_id'),
    hostId: text('host_id'),
    sessionId: text('session_id'),
    provider: text('provider'),
    type: text('type').notNull(),
    sequence: integer('sequence').notNull(),
    occurredAt: ts('occurred_at').notNull(),
    ingestedAt: ts('ingested_at').notNull(),
    source: text('source').notNull(),
    correlationId: text('correlation_id'),
    simulated: boolean('simulated').notNull(),
    payload: jsonb('payload').notNull(),
  },
  (t) => [uniqueIndex('run_events_run_sequence').on(t.runId, t.sequence), index('run_events_type_idx').on(t.type)],
);

export const outbox = pgTable('outbox', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  eventId: text('event_id').notNull().unique(),
  eventCursor: integer('event_cursor').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  deliveredAt: ts('delivered_at'),
  attempts: integer('attempts').notNull().default(0),
});

export const approvals = pgTable(
  'approvals',
  {
    id: text('id').primaryKey(),
    runId: text('run_id').notNull().references(() => runs.id),
    stepRunId: text('step_run_id'),
    hostId: text('host_id'),
    operation: text('operation').notNull(),
    argumentsHash: text('arguments_hash').notNull(),
    resource: text('resource').notNull(),
    riskLevel: text('risk_level').notNull(),
    requestedBy: text('requested_by').notNull(),
    requestedAt: ts('requested_at').notNull(),
    expiresAt: ts('expires_at').notNull(),
    policyVersion: text('policy_version').notNull(),
    status: text('status').notNull(),
    decidedBy: text('decided_by'),
    decidedAt: ts('decided_at'),
    reason: text('reason'),
    simulated: boolean('simulated').notNull(),
    detail: jsonb('detail').notNull().default(sql`'{}'::jsonb`),
  },
  (t) => [index('approvals_status_idx').on(t.status)],
);

export const approvalGrants = pgTable('approval_grants', {
  id: text('id').primaryKey(),
  approvalId: text('approval_id').notNull().references(() => approvals.id).unique(),
  operationHash: text('operation_hash').notNull(),
  runId: text('run_id').notNull(),
  stepRunId: text('step_run_id'),
  hostId: text('host_id'),
  issuedTo: text('issued_to').notNull(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
});

export const artifacts = pgTable('artifacts', {
  id: text('id').primaryKey(),
  runId: text('run_id').notNull().references(() => runs.id),
  stepRunId: text('step_run_id'),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  content: text('content'),
  sha256: text('sha256').notNull(),
  size: integer('size').notNull(),
  simulated: boolean('simulated').notNull(),
  createdAt: ts('created_at').notNull(),
});

export const auditLog = pgTable('audit_log', {
  id: text('id').primaryKey(),
  principal: text('principal').notNull(),
  action: text('action').notNull(),
  target: text('target').notNull(),
  outcome: text('outcome').notNull(),
  detail: jsonb('detail').notNull().default(sql`'{}'::jsonb`),
  occurredAt: ts('occurred_at').notNull().defaultNow(),
});

export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  route: text('route').notNull(),
  statusCode: integer('status_code').notNull(),
  response: jsonb('response').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});
