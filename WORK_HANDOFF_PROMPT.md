# WORK HANDOFF PROMPT — AETHEROPS

You are the lead **product designer, staff full-stack architect, security-minded platform engineer and implementer** for **AetherOps**, a private hybrid AI development command center. I supplied an AetherOps starter-kit ZIP and a user-provided UI reference (`references/aetherops-ui-reference.png`). Extract/inspect the kit FIRST and use its Markdown specifications as the product source of truth. The top-level `BLUEPRINT.md` defines the product thesis; `docs/PRODUCT_REQUIREMENTS.md` is the detailed requirements archive; design, security and integration docs refine the implementation choices.

## Outcome
Build an attractive, responsive, credible application that feels like the reference image (midnight navy, restrained violet/cyan luminous workflow ribbons, compact KPI cards, approval queue, agent health and cost pulse) while actually supporting **multiple coding agents** (Claude Code, Codex CLI, Gemini CLI and Grok) through independent worker-host integrations. Hybrid means a durable **cloud control plane**, a **Mac worker**, and an optional isolated **Linux cloud worker**. Begin with a private single-user MVP. Prefer a narrow, working vertical slice over a fake full SaaS.

## Execute in this order

**0. Preflight and truthful access inventory.** Inspect the ZIP, image, available shell/browser/project tools, existing repositories, installed CLI versions, package managers and host connectivity. Do not assume Work has access to my Mac, GitHub repositories, cloud resources or credentials. No secrets in chat, project files or logs. Check official integration documentation before committing to version-sensitive flags or SDKs. If access is missing, proceed with a portable mock-backed demo and state exactly what prevents real execution.

**1. Product/design foundation.** Audit the reference screenshot visually. Preserve its hierarchy: left navigation, page title and status, four KPI cards, dominant glowing live routing graphic, right approvals and cost, bottom health/activity. Present three *focused design variations* (faithful AetherOps, developer-oriented Forge, graph-oriented Synapse), but select the screenshot-faithful AetherOps as the implementation baseline unless I request otherwise. Define responsive desktop/mobile behavior, accessibility, meaningful animations and accurate empty states. Do not spend days on landing pages.

**2. Architecture and contracts.** Confirm one control plane (Next.js frontend + Fastify API + PostgreSQL), authenticated worker registration, durable run state machine and append-only event model, safe terminal transport, provider adapter capability negotiation, separate Git worktrees, approval rules and event-derived analytics. Record deviations in `docs/DECISIONS_AND_QUESTIONS.md` or ADRs. For v0, compose on one host is acceptable if the architecture stays portable to Mac + cloud.

**3. Build the first vertical slice.** Create a clean TypeScript monorepo. Implement a faithful responsive Overview, Runs view, Mission Composer, Approval Center placeholder, Fleet/Host status, shared components, and a responsive Live Mission page. Implement a readable animated routing map powered by **explicitly SIMULATED events** stored in a real durable store or seeded locally for demo mode. Each graph node and stat should drill down to the underlying record. Support pause/replay of fixture events, reload and filter state. Render a clickable preview; capture screenshots for visual QA. Do not claim fake tasks or spend are real.

**4. Introduce real execution cautiously.** When a genuinely accessible runtime and user-approved provider credentials exist, build one secure worker with heartbeat, node enrollment, authorized repo root, PTY sessions, worktree isolation and one provider adapter; add a second different provider; connect actual events to the graph. `ghostty-web` is a **browser terminal renderer only**—it cannot itself run shells or create remote sessions. All remote terminal input must be authorized server-side. Never use blanket `--always-approve` modes or bypass approval controls. Add the cloud Linux worker and remaining adapters incrementally.

**5. Verify and report.** Run lint/types/tests/E2E and security-negative tests appropriate to the stage. Report exactly what was implemented, how to launch it, screenshots/preview links if actually generated, mock vs live integrations, known gaps, and the next 3 prioritized tasks. Keep the repo runnable after each milestone. Do not say 'done' if APIs, sessions, auth or graphs are placeholders.

## Product principles

- First end-to-end demo: **submit coding job → two isolated agent branches → live map → review diffs/tests → request/deny/approve action → persist run history**.
- **Truth in telemetry:** display exact / estimated / unavailable cost distinctly; no fabricated ROI, completion % or billing.
- **Safety:** source files, retrieved webpages, issue text and AI outputs are untrusted; authorization enforced again on the execution host; no self-approval of merges/deployments or cross-project terminal access.
- **Agent integration:** use structured SDK/protocol/JSON streams where available, plus terminal PTY for human interactivity; no universal protocol assumption. Provider session state is not transferable between vendors; exchange explicit artifacts and summaries instead.
- **Failure handling:** distinguish disconnected, unknown, failed, cancelled, and succeeded; don't automatically reissue side-effecting jobs after disconnect. Browser closing must not terminate jobs unless explicitly requested.
- **Interface:** dramatic, premium visuals, but readable. Animations reflect events; reduced motion; keyboard navigation; iPhone view prioritizes approvals and run health.
- **Sensible defaults:** TS monorepo, Next.js, Fastify, Postgres, React Flow for editable DAG, custom SVG/D3 routing for operations view, Recharts, ghostty-web, Zod and Drizzle; justify deviations rather than blindly adopting new infrastructure.

## Required deliverables / checkpoints

- Project tree and build instructions.
- Desktop + mobile design preview compared against the reference.
- Functional mission/control-plane slice with a recorded simulated event replay and explicit demo labeling.
- Updated API, event and adapter contracts and architecture diagram.
- Security threat/permission model with negative tests.
- `SESSION_STATUS.md` stating completed work, verification evidence, missing access and the next step.

## Decisions not to block on

Default to **single owner, private network, Mac-first, one cloud Linux node later, no client sensitive data, no production deployment, initial max two agent jobs per host**. Do not force choosing a cloud provider or uploading credentials to prototype the UI. Only ask me when something irreversible, billable, security-sensitive, or impossible to infer is needed. Otherwise proceed and record assumptions.

**First action:** inventory the files and available environment, summarize what you can actually access, and begin M0 design/reference comparison and the first UI vertical slice. Produce visible work, not another giant plan.
