# Data model and API contracts — initial design

## Data entities

| Entity | Important fields | Constraints |
|---|---|---|
| `users` | id, role, authSubject, createdAt | private owner initially |
| `projects` | id, name, sensitivity, allowedHosts, repoRoot | project allowlist, `local-only` support |
| `hosts` | id, name, os, registeredAt, lastHeartbeatAt, revokedAt, maxConcurrent | last heartbeat is not proof active task survived |
| `host_adapters` | hostId, provider, installedVersion, readiness, capabilities, lastCheckedAt | unique `(hostId,provider)` |
| `workflows` | id, name, latestVersionId | templates separate from runs |
| `workflow_versions` | id, workflowId, version, publishedAt, definitionJson | immutable after publish |
| `runs` | id, workflowVersionId, projectId, status, createdAt, startedAt, endedAt | always durable |
| `step_runs` | id, runId, stepDefinitionId, hostId, status, leaseExpiresAt, attempt | idempotent state transitions |
| `agent_sessions` | id, stepRunId, provider, externalSessionRef, hostId, status | no leaked auth tokens |
| `worktrees` | id, stepRunId, repoCommit, path, branch, cleanupState | per-step distinct mutable dirs |
| `run_events` | id, runId, stepRunId, sequence, occurredAt, ingestedAt, source, type, payload | unique `(runId,sequence)` and `id` |
| `approvals` | id, operationHash, runId, hostId, principal, status, scope, expiresAt | TTL + one-time use |
| `artifacts` | id, stepRunId, kind, objectKey, sha256, size, visibility | signed retrieval |
| `cost_observations` | id, runId, provider, currency, amount, provenance, model, rateVersion | unknown is not numeric zero |
| `audit_log` | id, principal, action, target, outcome, occurredAt | append-only policy actions |
| `outbox` | id, eventId, deliveredAt, attempts | transactional outbox |

## Proposed HTTP API

**Auth on every route; authorization is enforced server-side.** Idempotency keys required on mutations. Use Zod to validate all payloads; generated OpenAPI once implemented.

```
POST   /api/v1/missions                     create validated run
GET    /api/v1/runs?projectId=&status=     list filtered runs
GET    /api/v1/runs/:id                     snapshot, DAG and lastSequence
GET    /api/v1/runs/:id/events?afterSequence=42
GET    /api/v1/runs/:id/stream?afterSequence=42  SSE stream replay+tail
POST   /api/v1/runs/:id/cancel
GET    /api/v1/hosts                        heartbeat + capabilities
POST   /api/v1/hosts/enrollment-tickets   one-use enrollment ticket
GET    /api/v1/approvals?status=pending
POST   /api/v1/approvals/:id/decision
POST   /api/v1/terminal/:sessionId/ticket  scoped short-lived token
GET    /api/v1/artifacts/:id/download      signed URL (authorized)
GET    /api/v1/metrics?projectId=&period=
GET    /api/v1/workflows
POST   /api/v1/workflows/:id/publish
```

Use a separate WebSocket endpoint for interactive PTY after obtaining ticket; enforce origin, host binding, single-session access and frame limits.

## Example normalized run event

```json
{
  "id":"evt_20261020_0004",
  "runId":"run_demo_001",
  "stepRunId":"step_impl_001",
  "hostId":"host_local_demo",
  "provider":"claude",
  "type":"step.started",
  "sequence":4,
  "occurredAt":"2026-10-20T14:00:08Z",
  "ingestedAt":"2026-10-20T14:00:08Z",
  "source":"runtime",
  "correlationId":"corr_demo_001",
  "simulated":true,
  "payload":{"task":"Implement bounded demo change"}
}
```

## Event data principles

- Store timestamps in UTC, render in browser-local time.
- Never treat model-generated text as authoritative process status.
- Structured event retention bounded; large recordings/artifacts stored separately.
- Event sequence strictly increasing per run; emit first with sequence 1; `afterSequence` is exclusive.
- Keep financial provenance values (`billed`, `estimated`, `unknown`) explicit; never add unknown amounts to numeric totals.
