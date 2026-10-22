# AetherOps — Hybrid AI Command Center

**Product requirements + technical implementation blueprint · v1.0 · October 20, 2026**

## 0. Executive decision

Build a **private, browser-first hybrid command center** that runs multiple coding agents on a Mac and cloud Linux worker through a shared cloud control plane. Preserve the reference UI's midnight/navy surfaces, violet/cyan luminous routing flows, compact KPI strip, right-side approvals and cost pulse, and bottom agent-health/activity panes. Every telemetry animation must be backed by actual events; demo records must be visibly marked simulated.

**The product's core task:** Submit a coding job, split it between two providers, run in separate Git worktrees, watch live activity, review diffs/tests, approve a merge, and persist the complete history. Design hybrid capability from day one, but avoid a premature full cloud platform.

**V1 definition:** one owner, one Mac node, one cloud Linux node, four CLI adapters with capability-based availability, one project at a time per worktree, sequential/parallel DAG steps, private remote access, persistent runs, actionable approvals, live graph, and credible metrics. The first end-to-end demonstration can launch with two providers, then add the other two before calling the broader MVP complete.

**Not in V1:** generic marketplace, multi-tenant client hosting, storing raw customer legal/medical records, unrestricted browser-exposed shells, fully autonomous production deployments, cross-provider shared chain-of-thought, or unbounded autonomous agent spawning.

## 1. Product goals, outcomes and success metrics

### Primary jobs-to-be-done
1. Start or resume agents from any authenticated browser/device.
2. Run Claude Code, Codex, Gemini CLI, and Grok on connected hosts without needing four separate apps.
3. Assign independent research/implementation/review/testing steps to different agents with explicit handoffs.
4. Monitor actual agent events and states in a workflow graph and timeline.
5. Safely inspect/approve commands, diffs, PR creation and deployments.
6. Analyze success rate, latency, token usage, estimated or billed cost when available, and time saved.

### Acceptance gates for functional V1
- Two different providers execute a workflow with at least one parallel branch, producing independently verifiable artifacts.
- Mac and cloud worker both register securely; jobs can be routed intentionally to either.
- User can observe events within ~2 seconds under normal connectivity (target, not SLA).
- All steps have durable lifecycle state and event sequence; page reload reconnects with event replay without duplicate task execution.
- Killing browser does not kill the host process; killing host marks runs disconnected/unknown, never falsely completed.
- A destructive command and PR merge cannot execute without matching explicit authorization.
- Each agent has isolated worktree and mutable filesystem scope; cloud tasks have stronger container isolation.
- Every run has a diff, test status (if tests configured), chronological event trace and artifact manifest.
- UI distinguishes exact, estimated and unavailable spending; it never invents zero-dollar usage.
- Full keyboard navigation and a reduced-motion graph alternative are available.

### Primary metric definitions
- Completion rate = runs reaching `succeeded` / terminal runs, excluding cancellations separately.
- Workflow duration = UTC completion timestamp − start timestamp; include queue time separately.
- Agent availability = host heartbeat and adapter readiness, not merely process running.
- Approval turnaround = approval resolution timestamp − request timestamp.
- Cost = measured provider billing if available; otherwise derived estimate tagged with method/model/rate/date; subscription CLIs show `not available` unless verifiable.
- Quality = objective tests, lint, review outcome, acceptance criteria; no arbitrary percentage of AI 'correctness'.

## 2. Experience and visual design system

### Visual language
Reference: image supplied by the user: dark premium futuristic operations dashboard, left sidebar, full-width KPI strip, large center-left glowing workflow ribbons, right review queue/cost pulse, lower agent-health/system alerts.

- Canvas: `#0B1020` (background) and `#111A2C` (primary panel).
- Elevated surface: `#17233A`; inset terminal: `#080E19`.
- Primary violet: `#805CF5`, lavender `#B16BFF`; live telemetry cyan: `#26BCE3`; success mint: `#2CCFAF`.
- Warning amber: `#F3B45A`; dangerous coral: `#F16C81`; text `#EDF2FC`; subdued text `#93A4BE`.
- Typography: Inter or Geist for content; JetBrains Mono for terminals/IDs/measurements. Numerals tabular.
- Radius: 12px cards, 16px main visualization; 8px small controls. Low-contrast 1px dividers rather than nested cards.
- Motion: event-driven pulses (400–900 ms), animated flow only for actual running work; idle flow remains subtle. Motion never communicates status solely by color. Support prefers-reduced-motion.
- Top-nav heights: 64px; desktop sidebar 224–244px; content gutter 24px; consistent 8px spacing scale.

### UX principles
- Primary screen is a control room, not a generic BI dashboard. Workflow map should dominate.
- Use real counts with click-through: every KPI answers 'what is behind this number?'.
- Surface blocked items above vanity stats; one tap should resolve an approval with complete context.
- Terminal interaction is an opt-in operation with clearly shown host, repo, branch and environment.
- Filters persist in URLs: project, date range, node, provider and status.
- Empty states teach the next action, not decorative fake data.

### Screen A — Overview / Mission Control (`/overview`)
**Purpose:** Understand what is running, where attention is needed, and whether work is healthy.

Desktop composition (1440×1024 reference):
- 228px left sidebar with Overview, Projects, Runs, Workflow Studio, Agents, Approvals, Analytics, Settings; pinned node status at bottom.
- Header: AetherOps title, universal command search, node connectivity pill, notifications, account menu; primary CTA `New Mission`.
- Four KPI cards: Active Runs, Successful Runs (selected period), Approval Queue, Spend (measured/estimated toggle). Each drillable.
- Main 2-column region: **65% routing map** / **35% approval queue**.
- Routing map: Intake → Plan → Implement (Claude / Grok branches) → Verify (Gemini / Codex) → Approval → PR; flowing edge pulses represent `step.started`, `handoff`, `step.completed`; click edges to see event list.
- Right approvals list: action, affected resources, risk, requesting agent, time waiting; clickable details.
- Bottom: Agent Health (readiness/host/last event), activity timeline, optional cost pulse mini-chart.

Interactions: hover exposes event counts; click node opens details drawer; `Live / Replay` switch; project scope filter; low-frequency redraw with 60 FPS transitions only when active. On narrow screens the graph becomes swipeable and the approvals inbox gets priority.

### Screen B — Mission Composer (`/missions/new`)
**Purpose:** Create a safe task in under 60 seconds.

- Command-like goal input, project/repository selector, execution policy, optional attached issue link.
- Choice between `Single agent`, `Compare agents` or `Parallel roles`.
- Provider selector displays actual installed/ready providers per host; host selector supports Local Mac / Cloud VM / Auto.
- Constraints: max duration, budget ceiling when enforceable, directories, allowed tools, merge/deploy prohibition, approvals needed.
- Preview the execution DAG and policy summary before starting.
- CTA `Start Mission`; created run has stable URL and durable ID.

### Screen C — Live Mission / Workspace (`/runs/:id`)
**Purpose:** Manage a single run without losing context.

- Header: workflow name, run state, elapsed time, host, branch, provider, pause/cancel.
- Top horizontal DAG with live node state and clickable steps.
- Three-pane developer layout: left agent sessions/worktree list (20%), center Ghostty terminal/editor tabs (50%), right inspector (30%): task brief, events, diff, test report, approvals, artifact files.
- Optional `Compare` mode splits center pane into two provider outputs with side-by-side diffs.
- Safely scoped terminal WebSocket route, reconnect with scrollback snapshot and live stream. Mark terminal explicitly `connected`, `reconnecting`, or `offline`.
- Command execution and approval history accessible without relying on terminal escape sequences.

### Screen D — Workflow Studio (`/workflows`)
**Purpose:** Define reproducible DAGs with editable paths.

- React Flow based canvas with nodes: Prompt, Agent Task, Parallel Fork, Condition, Test, Review, Human Approval, Artifact, PR, Notification.
- Each node defines inputs, artifacts, provider requirements, timeout, retry policy and permissions.
- Side panel validates cycles, missing context, impossible host requirements, unbounded concurrency, and missing approval gates.
- Separate **Design**, **Test Run**, **Live Monitor** tabs to avoid conflating editing with execution.
- Version workflows immutably; running jobs reference published version.
- First templates: implement → test → review → approve PR; compare three agents; GitHub issue triage → implementation; research → document.

### Screen E — Agent Fleet & Hosts (`/fleet`)
**Purpose:** Know what can execute and why.

- Hosts cards: Mac / cloud worker, OS, available resources, last heartbeat, running tasks, queue, worktree capacity, connectivity status.
- Provider matrix: Claude, Codex, Gemini, Grok by installed binary, version, authenticated readiness, supported protocol, tool permissions and capability tests.
- Each provider has `Verify` action (safe no-op), `Run healthcheck`, environment and selected model capability (do not assume entitlement).
- Never show secrets or copy provider tokens to the cloud by default.

### Screen F — Approval Center (`/approvals`)
**Purpose:** Safely unblock work.

- Inbox grouped by severity: read-only requests, network access, filesystem writes outside scope, secrets, production operations, PR merge, deploy.
- Detail view must show exact command/tool arguments, requesting agent, machine, directory, target resource, risk rationale, suggested least-privilege scope, relevant diff.
- Choices: Deny, Approve Once, Approve Time-Limited Scope where policy permits; some categories always require fresh approval.
- Idempotent decision tokens, TTL, audit logs, and authorization verified by host runtime before action.

### Screen G — Analytics / Cost Pulse (`/analytics`)
**Purpose:** Optimize throughput and quality, not gamify fake performance.

- Charts: cumulative runs, success/failure/retry rates, latency percentiles, queue duration, provider/tool utilization, test pass trends, cost breakdown with provenance.
- Compare by project/provider/node/task type and period; sparklines on dashboard link here.
- Show unknown spend distinctly; estimated cost confidence and rate source tooltip.
- Export JSON/CSV for events and metrics.

### Screen H — History & Replay (`/history`)
**Purpose:** Trace what happened and recover context.

- Search runs by prompt/project/agent/PR/status/date.
- Replay: timeline scrubber rehydrates graph state using persisted ordered events, with terminal snapshots/log segments where available.
- Diff viewer + final artifact manifest + test/approval history; ability to clone old run configuration, not silently reexecute.

### Screen I — Mobile Companion (responsive PWA)
**Purpose:** Track and unblock work when away from the desk.

- Bottom tabs: Live, Runs, Approvals, Fleet.
- Default home prioritizes alerts and approvals; large graph becomes compact vertical DAG.
- Read-only terminal by default; explicit `Enable interactive terminal` action requires stronger confirmation.
- Push notification permissions opt-in; actions deep-link to authenticated approval detail.
- No dense analytics grid on mobile; relevant metric summaries only.

## 3. Hybrid system architecture

### Core components
```
Browser (Next.js UI / PWA)
  |  HTTPS REST/GraphQL? (start with typed REST) / SSE dashboard / WS terminal
  v
Cloud API & Auth (Fastify + TypeScript)
  |---- Postgres (source of truth, outbox, run events)
  |---- Scheduler / DAG state machine
  |---- Approval & Policy service
  |---- Artifact metadata and object-storage signer
  |---- Metrics reducer and projections
  |---- Worker connection gateway (mTLS / rotated node tokens)
              | outbound secured session             | outbound secured session
              v                                      v
       Mac Host Daemon                        Cloud Linux Host Daemon
         | Agent Adapters                       | Container executor
         | PTYs and session supervisor          | Agent Adapters + PTYs
         | Git Worktrees                        | Git Worktrees
         | Local keychain/credentials           | Scoped per-run credentials
              \______________________________________/
                         Git PRs, artifacts, test outputs
```

### Recommended initial stack
- Web: Next.js App Router, React, TypeScript, Tailwind, shadcn/ui, TanStack Query, Zustand for transient interaction state.
- Workflow canvas: `@xyflow/react` for editable DAG; custom SVG/D3 curves for the screenshot-like *read-only* operations flow; Motion for tasteful transitions.
- Analytics: Recharts or lightweight canvas plotting; avoid expensive per-event re-render of entire graph.
- Cloud services: Node 22+ / TypeScript, Fastify API, Postgres, Drizzle ORM, Zod validation, Pino logs, OpenTelemetry traces.
- Scheduler: Postgres transaction-based queue, row leases (`FOR UPDATE SKIP LOCKED`) with idempotent claim and backoff. Redis/NATS only once scale measurements justify it.
- Workers: TypeScript daemon on macOS/Linux; optional small Rust helper if PTY/sandbox controls prove necessary. Use `node-pty` or a stable PTY subsystem with platform smoke tests. `ghostty-web` solely renders the browser terminal.
- Isolation: Git worktree for every coding agent; ephemeral rootless containers (and stronger isolation as required) for cloud. Worktrees are not security sandboxes.
- Storage: Postgres structured events; S3-compatible bucket for large logs/artifacts and snapshots; append-only, tamper-evident audit entry design for sensitive actions.
- Private access: Tailscale Serve for private endpoints; cloud control plane can use app-level auth + TLS even over private transport; no Funnel for private MVP.
- Shipping: Docker Compose for cloud service in the prototype; CI for tests and builds; normal OS user LaunchAgent/service for local daemon.

### Hybrid routing and availability
- Control plane stores each registered host's `capabilities`, `authReadiness`, `resources`, `tags`, `lastHeartbeatAt`, `maxConcurrentJobs`, and `allowedProjects`.
- Scheduler filters for mandatory capability/host constraints, privacy/data-residency restrictions, project-local files, limits, and observed availability; only then optimizes preference/cost/latency.
- Prefer Mac for private existing repositories and interactive jobs; cloud for isolated, repeatable unattended tasks with deploy-safe credentials.
- When Mac is offline: show `Disconnected` after missed heartbeats and `Lost` after grace period. Cloud jobs may continue; Mac jobs remain unconfirmed. Never pretend to transfer in-progress shell state.
- Reassignment is only possible for eligible **restartable** steps where input commit, artifact references and idempotency are fully portable; re-run on cloud from snapshot, not transparent migration.
- Agent host must reject assignments for unauthorized projects, incompatible capabilities, expired credentials or insufficient resource quota.

### Control versus data plane
- Commands and approvals pass through control plane after authorization.
- Terminal I/O is a per-session encrypted WebSocket multiplexed or tunneled through an authorized gateway; it must not be persisted as if it were a structured agent event.
- Provider auth/session material remains on the owning host where possible. Cloud worker secrets come from scoped credential provisioning, not copied Mac config directories.
- Artifact transfer is a separate restricted storage interface; prefer Git commits/patches for code and signed manifests/checksums for files.

## 4. Provider adapter contract

**Key invariant:** a common *interface*, not a fantasy universal CLI protocol. Capability discovery is explicit; adapters may lack pause/resume, detailed usage, or fine-grained approvals.

Recommended methods:
```
interface AgentAdapter {
  probe(host): Promise<AdapterCapabilities>;
  start(input, context): Promise<SessionHandle>;
  streamEvents(session, cursor?): AsyncIterable<AgentEvent>;
  sendInput?(session, message): Promise<void>;
  answerApproval?(session, approval): Promise<void>;
  interrupt?(session): Promise<void>;
  resume?(saved): Promise<SessionHandle>;
  terminate(session, reason): Promise<void>;
  exportArtifacts(session): Promise<ArtifactManifest>;
}
```

- Claude Code: prefer Claude Agent SDK for structured lifecycle events/tool control; maintain CLI PTY fallback for direct interactive work. Validate local auth/licensing separately.
- Codex: prefer app-server JSON-RPC for threads, turns, event streams, approval requests; CLI fallback for one-off execution.
- Grok: ACP (`grok agent stdio`) when supported and tested; headless `--output-format streaming-json` for batch-style runs; no automatic `--always-approve` in standard security mode.
- Gemini: `-p` headless with `--output-format stream-json` or documented spelling `stream-json`/`streaming-json` as confirmed against installed version. Parse `init`, `message`, `tool_use`, `tool_result`, `error`, and `result` events. Maintain versioned schema adapters and a test fixture.
- All adapters must report differences between "provider progress", "terminal text", "internal tool call", "backend tool action", and "host process status".

**Adapter capability flags:** `supportsStructuredEvents`, `supportsResume`, `supportsInteractiveInput`, `supportsToolApprovals`, `supportsUsage`, `supportsInterrupt`, `supportsPromptBudget`, `requiresPty`, `supportedPlatforms`.

**Session identity:** AetherOps run ID and step ID are permanent; provider session/thread IDs may remain host-scoped and are stored only as opaque references. Do not share provider conversation context automatically between vendors. Handoffs are explicit, redacted artifact bundles plus short structured task summaries.

## 5. Orchestration engine

### Workflow DSL example
```
workflow: code-change-review-v1
steps:
  - id: plan
    type: agent
    provider: claude
    output: plan.md
  - id: implement
    needs: [plan]
    type: agent
    provider: codex
    workspace: worktree:implement
  - id: independent_review
    needs: [plan]
    type: agent
    provider: gemini
    workspace: worktree:review
  - id: verify
    needs: [implement, independent_review]
    type: tests
  - id: approval
    needs: [verify]
    type: human_approval
  - id: propose_pr
    needs: [approval]
    type: git_pull_request
```

Graph is a versioned, acyclic execution definition. Node dependency policy: `all_success`, `any_success`, `always` (restricted). Validate before publishing.

### Run lifecycle
- Workflow run: `created → queued → running → [waiting_for_approval | degraded] → succeeded | failed | cancelled`.
- Step run: `pending → ready → leased → running → succeeded | failed | skipped | cancelled | lost`.
- Leases expire, and scheduler validates heartbeat before requeuing. A side-effecting step can never blindly retry; use explicit retryable/idempotent action markers.
- `cancel` requested from UI is a distinct event from `process_terminated`; display pending cancellation until host acknowledges.
- On reconnect, client obtains snapshot + events after last acknowledged sequence (`seq`) to prevent gaps/duplicates.
- Agent process stdout/stderr and structured provider event stream have separate adapters; runtime can capture both.
- Use event correlation IDs across run/step/host/provider/trace for observability.

### Normalized event envelope
```ts
type RunEvent = {
  id: string;                 // globally unique and deduplicated
  runId: string;
  stepRunId?: string;
  hostId?: string;
  sessionId?: string;
  provider?: 'claude'|'codex'|'gemini'|'grok';
  type: string;               // e.g. step.started, tool.started, approval.requested
  sequence: number;           // monotonically increasing per run
  occurredAt: string;
  ingestedAt: string;
  source: 'adapter'|'runtime'|'scheduler'|'user';
  correlationId?: string;
  payload: Record<string, unknown>; // schema-specific, size-limited and redacted
};
```

### Visualization projections
- **Sankey/Flow mode:** node widths represent step counts; edge thickness represents completed execution path counts over selected window; animated particles are real recent transition events; failures shown distinctly. Do not imply percentages without a defined denominator.
- **Graph mode:** workflow DAG as topology; node color/status maps to actual lifecycle; current run highlighted; worker/provider icon overlays.
- **Timeline mode:** ordered event list and spans; duration bars; replay historical state as of any timestamp.
- All views derive from stored events + projections and support consistent filters and drill-downs.

### Shared artifacts and conflict management
- Each concurrent coding step gets unique `refs/aether/<run>/<step>` branch and separate worktree. Never have agents mutate the same working tree concurrently.
- Shared context is immutable pinned commit + explicit artifacts (`task.json`, design docs, structured review report, test results).
- Merge conflict resolution is an explicit user-visible step, not an arbitrary last-writer-wins write.
- Implement `output_artifact` contracts and validate inputs between steps.

## 6. Security design / threat model

### Trust boundaries
1. Browser is untrusted client; all permissions are server-enforced and rechecked at execution host.
2. Control plane is trusted to schedule and authorize but should not need raw local credentials.
3. Local worker has access only to allowed repositories and commands for user's chosen scope.
4. Cloud worker is low-trust ephemeral compute: restricted containers, non-root runtime, bounded CPU/RAM/storage, network policies, least-privileged tokens.
5. Third-party repos, issues, web content and agent-generated text are untrusted data; may contain prompt injection.

### Default policy
- Auth: passkeys or OIDC; require MFA for non-local access. Bind session to tenant/user/role; single-user owner mode first.
- Worker registration: short-lived enrollment token once, rotate node credentials, mutual authentication, node revocation, host allowlists.
- Terminal: per-session access token, short TTL, Origin/Host checks, WebSocket validation, rate limits, idle timeout, explicit interactive mode, size limits and encoded binary-safe payload.
- Filesystem: only checked-out worktree is writable by default, with no ambient access to home directories, cloud metadata endpoints, keychains or `/var/run/docker.sock`.
- Processes: run low privilege; block unbounded process spawn, mount/namespace escalation and shell command allow-all. Provider's `allow all` modes prohibited by default.
- External network: deny by default for high-risk steps; allow package registries/Git remotes per task via policy where needed. Acknowledge that generic shell sandboxing on macOS is harder than container isolation.
- Secrets: OS Keychain on Mac, managed encrypted secrets for cloud, not readable by browser. Keep secrets out of artifacts, transcripts, and model prompts where avoidable.
- Approvals: intent-specific with exact targets, scope, expiration, decision ID, server signature and host verification. Approvals for merges/deployments never inherited from general shell permission.
- Logging: payload redaction, retention periods, encryption at rest, audit `who / what / when / where / decision`.
- User data: keep private client/patient/case/accounting information out of V1; a future business product requires separate regulatory and vendor-assessment work.

### Mandatory negative tests
- Attempt command execution after UI-only approval bypass; must fail.
- Replay approval token for a different run/host/command; must fail.
- Attempt cross-project terminal attach; must fail.
- Feed untrusted README instructions to agent; cannot elevate policy permissions.
- Kill host mid-step; UI must show lost/disconnected, not completed; never duplicate destructive side effect.
- Attempt secret exfiltration via archived artifact or terminal log; redaction and permission tests catch agreed patterns.

## 7. Database and event storage

Initial tables:
- `users`, `sessions`, `hosts`, `host_capabilities`, `provider_adapters`.
- `projects`, `repositories`, `workflows`, `workflow_versions`, `workflow_steps`.
- `runs`, `step_runs`, `agent_sessions`, `worktrees`, `run_events` (append-only per-run sequence), `event_outbox`.
- `approvals`, `policy_rules`, `artifacts`, `test_results`, `cost_observations`, `audit_log`.

Important indexes: `(run_id, sequence)` unique on events, `(host_id,last_heartbeat_at)`, `(run_status, created_at)`, `(step_run_id,status)`, `(approval_status,created_at)`.

Durability: transactionally write state transition and outbox event. Event gateway broadcasts from outbox. On reconnect, use snapshot and `after_sequence` replay. Large terminal recordings stored separately with a bounded rotation/retention policy, not in the Postgres event rows.

## 8. API surface (first cut)

- `POST /api/v1/missions` — validate and queue run.
- `GET /api/v1/runs?projectId=&status=` — list filtered runs.
- `GET /api/v1/runs/:runId` — state and graph snapshot.
- `GET /api/v1/runs/:runId/events?afterSequence=` — ordered event replay.
- `GET /api/v1/stream?projectId=` — SSE dashboard live updates.
- `POST /api/v1/runs/:runId/cancel` — idempotent cancellation request.
- `POST /api/v1/approvals/:approvalId/decision` — authorized approval or denial.
- `GET /api/v1/hosts` — connected hosts with heartbeat/capabilities.
- `POST /api/v1/hosts/enrollment` — owner-only enrollment token.
- `POST /api/v1/workflows/:id/publish` — validate and version workflow.
- `POST /api/v1/terminal/sessions/:id/ticket` — scoped short-lived terminal ticket; WS upgrade endpoint separate.
- `GET /api/v1/artifacts/:id/download-url` — permission-checked expiring signed link.
- `GET /api/v1/metrics?...` — strongly typed aggregated stats with provenance.

Every mutating API requires auth, CSRF/Origin protection as applicable, idempotency key and structured audit. Validate all parameters; no direct arbitrary shell command API.

## 9. Development work packages and milestones

Estimates assume one competent full-stack developer aided by coding agents; uncertain provider edge cases, packaging and security may expand them. Run milestones independently; no promises tied to estimated weeks.

### M0 — Design and architecture freeze (3–5 focused days)
- Screenshot-based component inventory and desktop/mobile wireframes.
- Decide event taxonomy, policy matrix, run lifecycle and host trust model.
- Write ADRs for queue, terminal transport, host credential handling, provider adapters.
- Deliver Figma/visual designs, API contracts, threat model.
- Exit: UI layout, core flows, and data contracts approved.

### M1 — Dashboard and control-plane vertical slice (1–2 weeks)
- Next.js application shell and dark tokens; Overview live workflow map using **marked simulated events**.
- User auth, projects, Postgres tables, basic API, SSE replay from seeded event store.
- Workflow definitions and event projection library.
- Exit: reload/resume works and every UI status is traceable to an event, initially simulated.

### M2 — Real local execution (1–2 weeks)
- Install Mac host daemon and CLI capability probes.
- Codex app-server + one additional provider; PTY supervisor; Ghostty-web terminal.
- Git worktree and artifact manifest; allow-listed project roots.
- Exit: two providers perform bounded work on Mac, safely, while terminal and event views update in browser.

### M3 — Cloud worker and hybrid routing (1–2 weeks)
- Cloud Linux worker with ephemeral sandbox, private outbound authenticated connection, per-host policy and quotas.
- Remote worker health/heartbeat, manual host selection, basic automatic capability matching.
- Reconnect/disconnect/restartability handling; separate cloud secrets.
- Exit: one local run and one cloud run appear in the same graph, with correct host identity.

### M4 — Workflow orchestration, approvals, four providers (2–3 weeks)
- Durable versioned DAG runner, parallel forks, handoff artifacts, idempotent retries, cancellation.
- Provider adapters for Claude, Gemini, Grok and Codex with capability-specific degradation.
- Approval Center, diff/test inspector, PR creation behind approval.
- Exit: complete multi-provider task demonstrating all available integration modes and a safe human checkpoint.

### M5 — Production-minded polish and private beta (1–2 weeks)
- Cost provenance, analytics, run history/replay, responsive mobile approvals, keyboard access and reduced motion.
- E2E tests, chaos/disconnect tests, credential revocation, log redaction, backups, retention policy, UX performance pass.
- Exit: private beta genuinely usable, with no critical unauthorized shell/merge paths.

**Expected duration:** first useful local agent prototype after ~3–5 weeks; complete hybrid private MVP after roughly ~8–12+ weeks, depending on integration stability and developer availability. These are effort ranges, not delivery guarantees.

## 10. Testing strategy

- Unit: state machines, event reducers, policy evaluators, cost provenance, DAG validation.
- Contract: recorded provider event fixtures; versioned adapter capability probes.
- Integration: fake agent provider emitting outputs/approvals, real Postgres queue, local/remote workers.
- E2E: Playwright desktop/mobile; reconnect, keyboard, URL-filter behavior.
- Fault injection: network loss, host down, adapter crash, process orphan, token revocation, retry duplicate, partial artifact upload, corrupt out-of-order event.
- Security: CSRF, WebSocket Origin, RBAC, path traversal/symlinks, command injection, approval replay, secret leakage.
- Perf target: keep UI responsive at 10 concurrent sessions, thousands of events/day; virtualize timeline and batch graph transitions. Targets are starting benchmarks.

## 11. Technical repo structure

```
aetherops/
  apps/
    web/                   # Next.js dashboard/PWA
    control-plane/         # Fastify API, scheduler, SSE, WebSocket gateway
    host-daemon/           # local / cloud agent runtime
  packages/
    contracts/             # Zod + TypeScript API/event schemas
    db/                    # Drizzle schema and migrations
    orchestration/         # DAG compiler, evaluator, scheduler
    adapters/
      claude/
      codex/
      gemini/
      grok/
    terminal/              # ghostty-web wrapper and PTY transport protocol
    telemetry/             # event projections, metrics, cost provenance
    ui/                    # design system, shared components
    policy/                # approval and host permission validation
  infra/
    compose/                # single-VM dev setup
    terraform/              # optional later cloud IaC
  docs/
    PRODUCT.md
    ARCHITECTURE.md
    SECURITY.md
    DESIGN.md
    RUNBOOK.md
    ADR/
  tests/
    fixtures/
    e2e/
    fault-injection/
```

## 12. Feature priority and intentional exclusions

| Feature | MVP | Next | Later |
|---|---|---|---|
| Screenshot-inspired overview + real flow | Yes | | |
| Claude, Codex, Gemini, Grok adapters | Yes, capability-gated | | |
| Mac + one cloud Linux worker | Yes | | |
| Ghostty terminal + structured events | Yes | | |
| Isolated Git worktrees | Yes | | |
| Durable DAG and approvals | Yes | | |
| Run history, diff, tests | Yes | | |
| Graph + timeline visualization modes | Basic | Replay polish | |
| Smart routing based on observed outcomes | | Yes | |
| Agent Arena comparisons | | Yes | |
| Fully visual DAG builder | Basic templates | Yes | |
| Secure PWA approvals | Yes | Notifications | |
| Full provider billing reconciliation | | Yes | |
| Multi-tenant SaaS/compliance suite | | | Yes |
| Serverless scale-to-zero agent compute | | | Yes |
| Autonomous production deployment | | | Explicitly gated |

## 13. First development sprint — ordered checklist

- [ ] Capture reference as visual acceptance artifact and define screenshot comparison tolerances.
- [ ] Create monorepo skeleton, shared TypeScript and lint/test configuration.
- [ ] Implement design tokens, sidebar, shell, overview card components and status typography.
- [ ] Define `RunEvent`, statuses, API DTOs and DB migrations.
- [ ] Build simulated event fixture generator and persist/replay through Postgres.
- [ ] Render central live map from event-derived projections; add Live/Replay toggle.
- [ ] Add Approval Queue with genuine approval objects (initially fixture/denied-by-default).
- [ ] Implement secured first-run host enrollment and Mac daemon heartbeat.
- [ ] Add Codex structured adapter and second adapter, working in isolated repos.
- [ ] Wire real events to graph and Ghostty terminal; complete one end-to-end safe coding mission.

## 14. Decisions and open questions

**Working defaults:** private single owner; Next.js + TypeScript; Fastify API; Postgres with transactional queue; Mac M4 local host; first cloud worker an Ubuntu Linux VM; Tailscale private networking; GitHub for code sync; production deployment disabled in V1; initial task concurrency 2 per node, configurable.

**Confirm before sprint 2:**
1. Which hosting provider and monthly infrastructure budget? Start provider-neutral, compare after measuring worker runtimes.
2. Would you rather run agents using existing local CLI subscriptions where terms allow, or use separate provider API keys for clearer cost accounting? Support both when authorized; never assume commercial sharing rights.
3. Does cloud worker need access to any repos/data that cannot leave the Mac? Mark projects local-only.
4. Is the first demonstration target a real Shopify/Next.js repo or a clean disposable test repo? Start disposable, migrate after security tests.
5. Will external clients log into AetherOps in the next 3 months? Default no; single owner/private pilot minimizes auth and compliance scope.

## 15. Verified upstream references

- ghostty-web (terminal browser rendering): https://github.com/coder/ghostty-web
- Codex app-server and protocol: https://openai.com/index/unlocking-the-codex-harness/
- Codex integration options: https://developers.openai.com/blog/codex-as-a-platform
- Grok CLI headless and ACP: https://docs.x.ai/build/cli/headless-scripting
- Gemini CLI structured JSON events: https://geminicli.com/docs/cli/headless/
- Claude Agent SDK context: https://platform.claude.com/docs/en/cli-sdks-libraries/overview
- React Flow: https://reactflow.dev/
- Tailscale Serve (private): https://tailscale.com/docs/reference/tailscale-cli/serve

---

**Guiding principle:** Don't build a beautiful visual wrapper around unobservable shell commands. Build a durable multi-agent execution system with a beautiful, faithful visual interface on top.
