# AetherOps — Work Starter Kit

**Version:** 1.0  
**Prepared:** 2026-10-20  
**Purpose:** Move the AetherOps plan, reference screenshot and implementation constraints into ChatGPT Work or a coding workspace without losing intent.

## What this is

A portable **product and engineering specification pack**, **not a functioning application**. No secrets, credentials, provider subscriptions, or production infrastructure are included. The mock events and example workflows are **illustrative fixtures**, not evidence of live agent activity. The reference image was supplied by the project owner.

AetherOps is a **private, browser-first, hybrid AI agent command center** with: live graph/map of agent work, Ghostty-web terminals, CLI/SDK integrations for Claude Code, Codex, Gemini CLI and Grok, Git worktree isolation, approvals, run history, and both local Mac and cloud Linux execution hosts.

## Fastest handoff to Work

1. Download the ZIP from this conversation; attach the ZIP to a **new Work task**. If Work cannot read ZIP attachments, unzip locally and attach at least `WORK_HANDOFF_PROMPT.md`, `BLUEPRINT.md`, `docs/PRODUCT_REQUIREMENTS.md`, `docs/DESIGN_SYSTEM.md`, `docs/ARCHITECTURE.md`, and `references/aetherops-ui-reference.png`.
2. Paste the complete contents of `WORK_HANDOFF_PROMPT.md` into Work as the task prompt.
3. Ask Work to **inspect the source image and the actual available tools/hosts**, then make the smallest necessary environment decisions; do not claim it can access your Mac unless a real connection exists.
4. Start with **M0 design + contracts, then a visually faithful interactive demo** using clearly labeled simulated events. Progress to real host execution only after credentials, runtime access and security gates are in place.
5. Request an initial screenshot comparison and a clickable, testable local preview before investing in advanced orchestration.

## File map (read order)

| Path | Why it matters |
|---|---|
| `WORK_HANDOFF_PROMPT.md` | Self-contained task for ChatGPT Work, with milestones and behavioral constraints |
| `BLUEPRINT.md` | Product thesis, system boundaries, screens, MVP, trade-offs |
| `docs/PRODUCT_REQUIREMENTS.md` | Full prior hybrid PRD, preserved for detailed requirements |
| `docs/DESIGN_SYSTEM.md` | Style tokens, UI hierarchy, motion, reference matching |
| `docs/SCREEN_SPECIFICATIONS.md` | Screen-level content, empty/loading/error and mobile behaviors |
| `docs/ARCHITECTURE.md` | Hybrid control / execution architecture, repo and deployment choices |
| `docs/AGENT_ADAPTERS.md` | Claude/Codex/Gemini/Grok integration and capability probes |
| `docs/EVENTS_AND_WORKFLOWS.md` | Durable DAG/events, approval edge conditions, analytics derivation |
| `docs/DATA_API_CONTRACTS.md` | Data entities, endpoint map, DB constraints and query examples |
| `docs/SECURITY.md` | Threat model, least privilege, isolation, terminal/approval safety |
| `docs/IMPLEMENTATION_ROADMAP.md` | Ordered milestones with explicit objective exit criteria |
| `docs/TESTING_AND_QA.md` | Unit, contract, E2E, security, visual and recovery checks |
| `docs/DECISIONS_AND_QUESTIONS.md` | Defaults, assumptions, open decisions and ADR instructions |
| `docs/UPSTREAM_REFERENCES.md` | Vendor and library documentation that must be rechecked at implementation |
| `AGENTS.md`, `CLAUDE.md` | Reusable instructions for coding agents working in this repo |
| `config/design-tokens.json` | Machine-readable design tokens |
| `config/agent-capabilities.sample.json` | Illustrative capability records for provider discovery |
| `examples/parallel-code-review.workflow.yaml` | Proposed workflow DSL sample, not a deployed schema |
| `fixtures/demo-events.jsonl` | Explicitly simulated live-flow/replay fixture |
| `schemas/run-event.schema.json` | Validatable normalized event envelope schema |
| `diagrams/*.mmd` | Mermaid system/dataflow diagrams |
| `scripts/preflight.sh` | Read-only Mac/Linux local tool probes—no installation or authentication |
| `.env.example` | Variable names with placeholders only—never put secrets in Git |
| `templates/SESSION_STATUS.md` | Repeatable Work/Codex progress checkpoint |
| `references/aetherops-ui-reference.png` | User-provided UI design reference |

## Immediate definition of success

A user submits one safe coding task, two agent sessions in separate worktrees execute or simulate concurrently, the event-driven routing map updates, the run remains navigable after refresh, logs and artifacts are inspectable, and an approval gate prevents PR merge until explicitly authorized. A real two-provider smoke test follows only when host + provider credentials are available and allowed.

## Rules of engagement

- Never invent live metrics, CLI features, cost, host connectivity or success. Label mock data *SIMULATED*.
- Do not trigger provider billing, third-party writes, deployment, downloads or login flows without appropriate authorization.
- Do not expose raw macOS terminals publicly, forward tokens to the cloud by default, or run unknown commands without restrictions.
- For source UI likeness, match the **visual hierarchy**, not its fictional $48,320 metrics.
- Never imply Git worktrees are security boundaries; cloud workloads need real isolation.

## After first Work session

Fill `templates/SESSION_STATUS.md` with the repo URL/path, screenshots, commands run, open blockers, and next sprint tasks. Replace assumptions with measured facts as integrations are built.
