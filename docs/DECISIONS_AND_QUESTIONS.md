# Decisions and open questions

## Defaults already selected (change only with rationale)

| Topic | Default | Why |
|---|---|---|
| Product | AetherOps hybrid AI command center | Integrated orchestrator + telemetry, not just terminal UI |
| Audience | Single private owner | Reduce first-ship security and business scope |
| First runtime | Mac local daemon | Reuses existing code and CLI setups without cloud costs |
| Hybrid | One cloud Linux worker after local slice | Architectural flexibility without premature complexity |
| Frontend | Next.js + React + Tailwind + shadcn | Fast polished UI and maintainable components |
| Server | TypeScript + Fastify + Postgres | Durable events and typed APIs |
| Terminal | ghostty-web + separately implemented PTY | Quality rendering; proper process separation |
| Visual map | D3/SVG for Sankey, React Flow for editable DAG | Each library used for its strength |
| Network | Private access; no unrestricted shell endpoint | Safe MVP boundary |
| Execution | Scoped Git worktrees, containers in cloud | Avoid conflicting writes, then stronger isolation |
| Autonomy | Explicit approvals for merges/deploys/destructive actions | Prevent agent self-authorization |
| Demo mode | Clearly labeled SIMULATED | Trustworthy telemetry |

## Decisions to ask when execution requires them

1. **Actual access:** Can Work interact with a checked-out repo or the Mac? If not, deliver portable code and guide local run—do not claim it connected.
2. **Provider readiness:** Which provider CLIs are installed/logged in, and what auth modes may be used? Prefer capability probes, not credential collection via chat.
3. **First host:** Mac only in early demo or cloud control-plane location already provisioned?
4. **Cloud provider/budget:** Defer until actual hybrid milestone and estimated monthly spending can be compared.
5. **First repository:** disposable fixture repo by default; any real business repo requires explicit authorization.
6. **Customer data:** Remains excluded until separate privacy/compliance review.

## Architecture decision records (ADR)

Every important deviation should be logged in `docs/ADR/NNNN-short-name.md`:

```
# ADR NNNN: Title
Status: proposed | accepted | superseded
Context: trade-off and constraints
Decision: implementation choice
Consequences: benefits, risks, alternatives, rollback
Verification: evidence and test
```

## Initial ADR suggestions

- ADR-0001: Append-only events + outbox vs pure WebSocket ephemeral state.
- ADR-0002: Ghostty renderer vs PTY/worker runtime boundary.
- ADR-0003: Capability-negotiated CLI adapters vs universal abstraction.
- ADR-0004: Worktree separation vs sandbox security boundary.
- ADR-0005: Mac + Linux hybrid worker coordination and reconnect semantics.


## Implementation deviations and decisions (2026-10-21, first build session)

| Topic | Spec default | As built | Why |
|---|---|---|---|
| Product name | AetherOps | **Chaosmos**; "AetherOps Control Room" is the default visual direction | Owner instruction |
| Monorepo tooling | pnpm/turborepo if justified | npm workspaces, packages consumed as TS source (no build step) | pnpm not installed; 9 packages don't justify turborepo yet |
| Database | PostgreSQL | PGlite by default, Postgres via `DATABASE_URL` | ADR-0006 |
| Auth | OIDC/passkey | Single-owner token held by web proxy | ADR-0007 — local only |
| Routing map | D3 Sankey | Custom SVG with a deterministic layered layout; lanes follow artifact lineage | Full control of ribbon look; no D3 layout needed for a fixed DAG |
| Charts | Recharts | Custom SVG (cost pulse, analytics bars, sparklines) | Three small charts; avoids a dependency |
| Components | shadcn/ui | Hand-built primitives (`components/ui/primitives.tsx`) | No CLI scaffolding/downloads; precise match to the reference |
| Workflow editor | React Flow | Read-only Studio; editor is a later milestone | Keep slice narrow |
| Tablet 1024–1279px | Map + approvals two-column | Approvals stacked above full-width map | Sidebar stays fixed ≥1024px; revisit with a collapsible sidebar |
| Visual QA browser | Playwright-managed Chromium | Reuses cached headless shell when the expected revision is missing | Avoid unapproved downloads (`scripts/chromium.mjs`) |
| Session status | update `templates/SESSION_STATUS.md` | Filled copy at `SESSION_STATUS.md`; template kept | Template stays reusable |

**Lane semantics on the routing map:** agent steps sit on their provider's lane; non-agent steps (tests, approval, PR) inherit the lanes of their inputs, so each build branch's artifacts are traced through verify → approval → PR → deliver. Widths are runs-in-window; labels are shares of runs that reached the source, shown as `n/d` below 3 runs.

**Owner answers (2026-10-22):**

1. **Quota.** Claude Code runs may use the owner's subscription quota.
   - At first the CLI was signed in with a Console API key ("/login managed key"). The owner switched it to their claude.ai Pro login before any run.
   - The host probe now reports which method each CLI uses (`authMethod`).
   - The composer shows who pays before a live mission starts.
2. **Repository.** The disposable repository is `github.com/Silknode1/Chaosmos`. It is public and currently holds one README commit.
   - It is cloned to `~/ChaosmosWorkspaces/repos/Silknode1-Chaosmos`, which the host policy allowlists as `proj_silknode1_chaosmos`.
   - Agents work in per-step worktrees under `~/ChaosmosWorkspaces/worktrees/`, never in the Chaosmos source tree.
   - Nothing is pushed.
3. **Codex and Gemini.** Both are now installed from the vendors' npm packages: `@openai/codex@0.163.0` and `@google/gemini-cli@0.65.0`.
   - Codex is signed in with an API key, so it bills per token.
   - Gemini has `GEMINI_API_KEY` in the owner's shell, which the host runtime deliberately does not pass to children.
   - Neither has a live runner yet.

**Owner answers (2026-10-22, second round):**
1. **Codex:** the owner will sign in with their ChatGPT account, replacing the stored API key. Codex runs must wait until `codex login status` reports a ChatGPT login.
2. **Gemini:** the owner will sign in with Google. The host keeps not forwarding `GEMINI_API_KEY`, so worker runs use the Google login.
3. **Write steps:** an implement step **may commit to a local branch** in the disposable clone when needed. Pushing to the public repository and opening a PR stay separately approval-gated.
