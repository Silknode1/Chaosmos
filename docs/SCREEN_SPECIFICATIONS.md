# Screen-by-screen UX specifications

The screen and state behavior below should be used for prototypes, testing and implementation review. All route names are proposed and can be revised through an ADR.

## 1 — Overview `/overview`

**Question answered:** What is running right now and what needs me? A dominant `RoutingMap` with `Live / Replay` and project/date filter; active runs and hosts, waiting approvals, successful terminal runs and cost where attributable. Clicking any metric opens filtered runs. Approval queue is actionable. Clicking a visual branch opens step event details, rather than merely changing a tooltip.

**Empty:** `Connect your first worker` and `Create a demo mission` (clearly marked simulated). **Offline:** last heartbeat and unknown active task states, never assume success. **Error:** preserve last known event sequence and offer retry.

## 2 — Mission Composer `/missions/new`

One principal prompt textarea, project/repo pick, run mode (`single`, `compare`, `parallel roles`), host preference (`Mac`, `Cloud`, `Auto`), provider picker constrained by real capability discovery, task budget/timeout, allowed project directories and explicit approval summary. A preflight preview shows DAG, planned side effects and predicted data access. CTA `Start Mission` disabled for impossible runtime/policy combinations. Save as reusable template optional.

## 3 — Run Detail `/runs/:runId`

Header: goal, actor, project, status, host, branch(es), elapsed and trace ID; cancellation is distinct from completion. Mini-DAG with timestamped stage status. Work area has tabs `Terminal`, `Events`, `Diff`, `Tests`, `Artifacts`, `Approvals`; desktop can pin terminal and inspector simultaneously. When changing provider panes, terminal scrollback and focus persist. Terminal reconnect receives snapshot + stream where backend supports it; show `output unavailable` explicitly when recording disabled.

## 4 — Agent Workspace `/workspace/:runId`

Developer mode: split Ghostty panes for concurrently running agents, Git branch/worktree selectors, commands provenance panel, diff/test viewer and an embedded app preview when safely proxied. Ensure a separate accessible approval surface—do not hide blocked actions in terminal logs. No silent terminal sharing across projects.

## 5 — Workflow Studio `/workflows`

Versioned workflow library with published states. Editor uses React Flow: prompt/agent, fork, condition, test, human approval, artifact, Git PR. Left node palette, central editable canvas, right typed config inspector. Validation catches cycles, missing outputs, permissions, impossible host requirements, and unbounded parallelism. `Test with simulated agents` is a clearly marked sandbox mode. Published workflows immutable; new revision via clone/version.

## 6 — Fleet `/fleet`

Host registration, heartbeat/status, OS, capacity, allowed projects, installed provider versions, authenticated readiness (yes/no/unknown), protocol features and capability tests. `Verify` runs non-mutating probe; do not expose token content or billing secrets. Disconnect host button revokes enrollment/session credentials.

## 7 — Approvals `/approvals`

Sorted queue prioritized by impact and wait time. Each request displays exact command/tool, run, actor, host, cwd, file/resource target, scope, TTL and risk. Actions Deny or Approve Once; time-bounded scoped approval optional for allowlisted categories; production deployment never auto-granted. Approvals expire if target payload, run, host, or worktree changes. Add audit details explaining enforcement.

## 8 — Analytics `/analytics`

Trend in completed/failed/cancelled jobs, p50/p95 job time, queue wait, provider/host utilization, incident causes and cost separated into `billed`, `estimated`, `unknown`. Users can filter by project/provider/time range, export JSON/CSV and drill into the exact run set underlying a stat. No opaque model 'quality score'; use test outcomes, review acceptance, and explicit human ratings.

## 9 — History `/history`

Searchable runs with status/host/provider filters. Replay panel uses persisted event cursor, complete terminal recording when available, artifacts manifest, versioned policy and approval/audit timeline. Cloning prior mission opens composer with safe editable parameters; never auto-rerun immediately.

## 10 — Settings `/settings`

User/session security, GitHub connection optional, project allowlists, node enrollment/revocation, provider adapter configuration without exposing credentials, artifact retention, cost provenance methodology, application updates and export/delete options.

## Mobile PWA priorities

Approvals and run health before dense graphs. Use compact steps and human-readable status. Terminal defaults read-only with reauthentication for interactive capability. Support interrupted network with graceful stale-data display, never queues unverified approval decisions offline.

## Instrumentation everywhere

All clickable elements have a real outcome, not an inert decorative state. Use `runId`, `stepId`, `hostId`, `eventSequence`, `adapter` to connect UI to auditable records. Event provenance and timestamps are visible on detail inspection.
