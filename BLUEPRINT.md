# AetherOps — Product + Engineering Blueprint

**One-line pitch:** A real-time control room for coordinating Claude Code, Codex, Gemini and Grok agents across your Mac and isolated cloud workers, with truthful flow visualization, review gates, and persistent history.

## North-star experience

User opens a dark premium dashboard. A **New Mission** prompt creates a workflow. The routing map draws the live path Intake → Plan → Implement/Review (parallel provider nodes) → Verify → Approval → PR. Each completed real action emits an event. Pulses follow those events. Clicking a node reveals the actual agent terminal, tests, diff and artifacts. The app stays useful from mobile, even if the local Mac goes offline.

### Three visual/product modes

1. **AetherOps Control Room (default):** Screenshot-faithful, high-level routing map, approval queue, run/host health, compact metrics.
2. **Forge Workspace:** Developer dense, split Ghostty terminals, issue/branch/test/diff inspectors and agent comparison. A workspace inside the same app, not a separate product.
3. **Synapse Explorer (later):** Relationship/causal graph over workers, agents, workflows, artifacts and dependencies. Optional visual lens, not a second orchestrator.

## In-scope vs out-of-scope

| Now / early MVP | Later or explicitly excluded |
|---|---|
| Private owner login, connected Mac worker, one cloud Linux worker | Public open-registration SaaS or regulated client data |
| Four provider adapter modules with capability gates; first runnable pair before all four | Universal shared provider sessions or unified chain-of-thought |
| Worktree-per-agent, review diff, test report and PR approval | Autonomous production deployments / arbitrary host shell access |
| Durable run events, live flow, replay basics, meaningful statuses | Adaptive routing claimed from nonexistent historical metrics |
| Interactive terminal only behind authenticating gateway | Browser terminal renderer used as shell backend |
| Event-derived KPIs with provenance | Fabricated cost, success rate or user productivity metrics |

## MVP job story

> As the owner, I want to submit a repository task and assign two coding agents different roles, see each step in a live routing visualization, inspect their work, and authorize a safe next action without hopping between four terminals.

**First functional demonstration (controlled disposable repo):**
1. Enter goal, repo, allowed local/cloud host and execution policy.
2. Start a DAG with a plan step and two parallel branches with isolated worktrees.
3. Show verified session states and tool events as the branches run.
4. Persist every run event and replay after refresh/reconnect.
5. Collect artifacts: plan, diff, test output, reviewer summary.
6. Enforce user approval for Git merge/PR actions; show denied action in audit history.
7. Display exact vs estimated vs unknown token/cost without guessing.

## Interaction model

- Global left nav: Overview, Missions, Workflow Studio, Agent Workspace, Fleet, Approvals, Analytics, History, Settings.
- Every run has a stable URL. The drawer/inspector follows selection and can be deep-linked.
- Top-right alerts prioritize blocked work and disconnected hosts.
- Run controls indicate scope: stop step / cancel mission / approve once / deny.
- All actions report progress and error states; no fake success toast.
- On mobile, lead with approvals, run status, and compact graph; terminal read-only until explicitly unlocked.

## Core entities

Owner → Project → Repository → WorkflowVersion → Run → StepRun → AgentSession / Host → Event / Approval / Artifact / Metric. The **RunEvent** ledger is the observability source of truth; projections produce graph state and KPI queries. Terminal byte streams are separate from normalized events.

## Hybrid topology

```
Browser/PWA
  └─(HTTPS, SSE, scoped WS)─> Private Cloud Control Plane
                                ├─ Auth, Projects, DAG Scheduler, Policy
                                ├─ PostgreSQL + Outbox + Artifact Index
                                └─ Worker Gateway
                                    ├─ outbound secure connection → Mac Runtime
                                    └─ outbound secure connection → Linux Runtime
Mac/Linux Runtime → CLI/SDK adapters → isolated repo workspace → tests/patches/artifacts
```

**Reconnect semantics:** pending jobs that have not started can be claimed when a suitable host is online. Active jobs remain bound to their host; after loss of contact, state becomes *disconnected/unknown*. Never assume an in-progress agent transfers to another machine.

## Recommended implementation architecture

- `apps/web`: Next.js App Router + React + Tailwind + shadcn/ui.
- `apps/control-plane`: Fastify typed HTTP, events/SSE, WS gateway, scheduler.
- `apps/host-daemon`: Node TS host agent, process supervisor, PTY, heartbeat, worktrees.
- `packages/contracts`: Zod schemas, versioned API events and DTOs.
- `packages/adapters`: Claude, Codex, Gemini, Grok backends behind capability flags.
- `packages/orchestration`: DAG validation, scheduling, retries, state projections.
- `packages/policy`: authorization, approval-grant scope and policy evaluation.
- `packages/ui` / `telemetry` / `db`: reusable UI, read models, migrations.

## What makes it better than an Orca-like terminal manager?

**AetherOps is an execution observability + policy product** rather than merely a host for multiple terminal panes. You can explain *which* provider did *what*, *which action* was approved, *what artifacts* were produced, *how long it took*, and *what failed*. Terminal panes remain available when needed, but users don't have to babysit them.

## Visual target priorities

Reference supplied: `references/aetherops-ui-reference.png`. Reproduce the hierarchy first; then improve density and accessibility.

1. Saturated violet/cyan ribbon-based routing map dominates center-left.
2. Compact four-metric row with distinct labels and explicit provenance.
3. Approval queue right side, cost pulse beneath (if spending data actually exists).
4. Agent health and alerts/activity beneath main map.
5. High contrast readable text, generous whitespace, moderate glow, exact state labels.

Do not reuse the screenshot's dollar values or percentages as if they were true. Empty state must be excellent when no workers or CLI sessions are connected.

## Hard success gates

- Security and approval boundaries tested before enabling remote command execution.
- At least two provider integrations prove real structured lifecycle + reproducible artifacts, or plainly document capability limitations.
- One Mac worker + one cloud Linux worker can register and route future eligible jobs independently (hybrid gate).
- UI reload does not lose durable run state; sequential event cursor ensures no duplicate replay.
- Browser closure does not terminate host session.
- Incident states and unknown costs never appear as success / $0.

## Delivery sequencing

- **P0 / baseline:** design tokens, screen prototype, fixture event ledger and replay.
- **P1 / execution:** host daemon, real first provider + second provider, terminal, worktrees.
- **P2 / hybrid:** cloud worker, policy, event connection/disconnection/approval semantics.
- **P3 / workflow:** durable DAG, all supported provider adapters, artifacts and review.
- **P4 / polish:** mobile approvals, analytics/replay, observability and hardening.

For deeper requirements, read `docs/PRODUCT_REQUIREMENTS.md`; for step-by-step tasks see `docs/IMPLEMENTATION_ROADMAP.md`.
