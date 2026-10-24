# ADR-0009: Live dispatch, a pull model with leases and host-side policy

**Status:** accepted (2026-10-22)

## Context

Real agent runs must start from the control plane, but the work itself executes on the owner's Mac. SECURITY.md sets the rules:
- the control plane never holds CLI credentials;
- the worker re-verifies policy at execution time;
- a lost heartbeat must yield *unknown*, never success;
- side-effecting steps are never retried blindly.

## Decision

**Pull, not push.** The host daemon (`run --execute`) dials out and calls `POST /hosts/:id/jobs/claim`. The scheduler leases at most one queued job to the host chosen at preflight.

**Leases.**
- A claim returns a one-time lease token. It is stored as a SHA-256 hash and is valid for 60 seconds.
- Heartbeats renew leases for the job ids the host says it is running.
- Heartbeat responses carry `cancelJobs` (owner cancellations) and `revokedJobs` (leases the control plane no longer recognizes).
- A sweep marks lapsed jobs `lost` and emits `host.disconnected`, which turns the step and run `unknown`. There is no automatic retry.

**Split of authority.**
- **Host:** may report only execution facts for the job it holds. The allowed event types are `step.started`, `tool.*`, `session.output_available` and `cost.observed` (never `billed`).
- **Event checks:** every event's ids must be namespaced by the job id and match its run, step and host, with `simulated: false` and source `adapter` or `runtime`.
- **Scheduler:** owns `step.ready`, `step.leased`, `step.completed`/`failed` (from the host's `finish` call) and all `run.*` verdicts.

**Host policy file** (`local-run-data/host-daemon/policy.json`, mode 0600):
- It is the allowlist. It covers the workspace root, the projects (each with a local repo path that must resolve inside the root, with symlinks resolved) and the provider limits (model, effort, `--max-budget-usd`, maximum timeout).
- The control plane learns only project ids and labels, through heartbeats.
- Every job is re-checked against this file before anything is created or spawned.

**Command line.** The host builds the command from its own template. Nothing from the job reaches argv, and the goal travels on stdin:

```
claude -p --output-format stream-json --verbose --safe-mode --restricted --strict-mcp-config
  --tools Read,Glob,Grep --permission-mode dontAsk --permission-prompts none --no-session-persistence
  --effort <policy> --max-budget-usd <policy> [--model <policy>]
```

- `--bare` is not used, because it ignores subscription logins.
- **Environment:** child processes get an allowlisted environment only: `HOME`, `USER`, `LOGNAME`, `SHELL`, `TMPDIR`, `LANG`, `LC_ALL`, plus a fixed `PATH`. API keys, desktop-session variables and proxy base URLs from the daemon's environment are dropped.

**Workspace.**
- Each step runs in a fresh `git worktree add --detach` at the repo's HEAD, under `<root>/worktrees/<runId>/<step>-<attempt>`.
- Read-only worktrees are removed afterwards.
- Worktrees isolate files, not security (ADR-0004).

**Output.**
- The final `result` text becomes a `plan.md` artifact. It is redacted on the host, capped at 64 KB, and shown in the UI as untrusted plain text.
- Model text never enters events.

## Addendum (2026-10-22): write steps and approved pushes

**Write steps.** `repo-write` agent steps run with Edit/Write added. The host, not the agent, decides what is committed:
1. It stages the diff.
2. It checks every changed path against the mission's allowed paths (no symlinks, no `..`).
3. It commits to `chaosmos/<runId>`, a new local branch. The default branch is never touched.

A violation fails the step, and the rejected diff is kept for review.

**Pushes.** A `git_push` step:
- follows a `human_approval` gate whose descriptor (`gitPushDescriptor`) binds remote, branch and commit;
- runs only after the host re-derives that descriptor from the real clone and the control plane burns the matching single-use grant;
- also needs per-project `allowPush` in the host policy.

## Addendum (2026-10-22, later): second provider and host checks

**Providers.** The host runs agent steps through one driver per provider: argv, stream normalizer, result tracker. Each driver is built only from host policy, and the prompt goes on stdin.
- **Claude Code** keeps file tools only.
- **Codex** relies on its own sandbox: `read-only` for plans; `workspace-write` with network off for implement steps.
  - Approvals, web search, plugins, apps and hooks are off.
  - Its sandbox does not limit reads.

Both providers are refused unless the CLI reports a subscription login, unless the owner sets `requireSubscription: false`.

**Checks.** After the commit and before any approval is requested, the host may run owner-configured `checks`:
- They are argv only, with no shell, the allowlisted env, a time limit and a process-group kill.
- A failure fails the step and no approval is requested.
- The result is reported in `finish.checks` and quoted in the approval rationale.
- The control plane does not re-run checks. They run the repository's code as the owner, unsandboxed, which is why they are per-project and opt-in.

## Consequences

- Only read-only agent steps on Claude Code are executable for now. `liveSupportIssues()` rejects other workflows at preflight, with reasons.
- Both switches must be on: the control plane's `ENABLE_REAL_EXECUTION=true` (`npm run dev:api:live`) and the daemon's `--execute` (`npm run daemon:execute`).
- Closing the browser does not stop a job. Owner cancellation reaches the host through the next heartbeat, which sends SIGINT and then SIGTERM.

## Verification

- `apps/control-plane/src/live.test.ts`: preflight, leases, 9 kinds of rejected host events, lapse leading to unknown, and cancellation.
- `apps/host-daemon/src/executor/runner.test.ts`: real HTTP, a temporary git repo, and a test-double CLI that fails if it sees bypass flags or inherited keys. It covers success, error, refusal, cancellation, lease loss and a symlink escape.
- One real run, recorded in `SESSION_STATUS.md`.
