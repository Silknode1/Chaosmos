# Systems architecture and execution boundaries

## Architecture style

**Browser-first UI + private control plane + outbound-connected workers.** The cloud orchestrates, but local/code-bearing hosts execute. Each agent step has its own workspace, policy scope, run/step ID, PTY/SDK session and resource limits. Proposed TypeScript monorepo uses pnpm workspaces/turborepo only if the environment justifies the additional tooling.

```
apps/web                   Next.js UI, event projections, ghostty-web renderer
apps/control-plane         Fastify server, auth, Postgres API, outbox + scheduler
apps/host-daemon           macOS/Linux agent runtime, process/PTY manager, Git worktrees
packages/contracts         Zod request/response/event types; versioned
packages/ui                screenshot-aligned components and tokens
packages/orchestration     workflow validator, scheduler, run/step state machine
packages/adapters          vendor-specific worker execution adapters
packages/policy            host + server policy enforcement and approvals
packages/db                SQL schema/migrations/read models
packages/telemetry         metrics derivation and event to graph reducers
infra                      Compose, Tailscale/private connectivity docs, optional IaC
```

## Control-plane API and event gateway

- REST for tasks, host registry, workflow publishing, approvals, artifacts and metrics.
- SSE for read-only dashboard event updates; immutable event replay via cursor for reload.
- WebSocket for **authorized PTY** interactive traffic with per-session short-lived ticket, Origin validation, TTL, idle timeout and session-scoped host binding.
- Postgres is source of truth for business state and normalized events. Write state transition + outbox event in the same DB transaction; broadcast at-least-once from outbox; clients dedupe `(runId, sequence)`.
- Auth: OIDC/passkey + MFA for non-local; initially one owner. Private network alone is not user authorization.

## Worker transport

Workers make outbound authenticated, encrypted connections. Workers enroll once using owner-issued short-lived enrollment material, then rotate device credentials. Heartbeats declare versions, CPU/RAM, open capacity, known projects, adapter readiness; never send CLI credentials. Strict host/project allowlist prevents arbitrary remote shell exposure. Scheduler issues signed, scope-limited execution tickets; worker independently verifies before launch and before sensitive side effects.

**Disconnected Mac:** control plane reflects stale/disconnected host. Running local tasks are *unknown* until reacquired and reconciled; cannot be teleported to cloud. May run a new, separate retry only for explicit restartable/idempotent steps with portable Git SHA and artifacts and appropriate authorization.

## Mac vs Linux isolation

- **Mac MVP:** per-step Git worktree under approved root, dedicated unprivileged runner where possible, environment and process restrictions, no ambient secret copying. Clearly state macOS workstation-based command isolation limitations.
- **Linux cloud:** ephemeral unprivileged containers with bounded CPU/RAM/disk, restricted mounts, network allowlist, no host Docker socket, timeouts, artifact scan and cleanup. Containers are not automatically a perfect security boundary; harden for adversarial code before third-party clients.
- **Git worktree is a version control separation, not a security sandbox.**

## Realtime data flow

1. CLI/SDK emits vendor event and/or PTY output.
2. Host adapter validates/parser normalizes vendor stream to `RunEvent` v1 and redacts secrets.
3. Worker sends event with unique `eventId` and host-local sequence; control plane acknowledges receipt.
4. Transaction stores normalized envelope plus append-only run sequence, updates current step state and outbox.
5. SSE read clients consume snapshot + `afterSequence`, dedupe IDs, update flow/health/analytics projections.
6. Terminal data bypasses business event reducer; transport through guarded per-session WebSocket, with optional policy-approved bounded scrollback recordings.

## Scheduling

Use Postgres row leases and transactional claims first, not a speculative Kafka cluster. Filter eligible workers by project allowlist, required OS/CLI/SDK version, security classification, data residency, resource headroom and online heartbeat. Only then rank by preference and cost. Bound concurrency globally and per host; initial 2 running agent steps/host.

## Failure matrix

| Failure | Visible state | Recovery |
|---|---|---|
| Browser closes | Run unchanged | Reattach with event cursor and terminal ticket |
| UI SSE disconnect | `Reconnecting` | Replay `afterSequence`, dedupe by `(runId,sequence)` |
| Agent exits non-zero | Step `failed` with actual exit code | Human retry or configured safe idempotent retry |
| Mac host heartbeat lost | Host `disconnected`, active steps `unknown` | Reconcile actual process and session status when host returns |
| Approval pending | Step `waiting_for_approval` | Authorized approve/deny or TTL expiry |
| Cloud worker restarts | Step `lost` or `unknown` pending reconciliation | Clean sandbox, reconstruct from snapshot only when safe |
| Event duplicated | No extra UI transition | Unique event ID + sequence constraints |
| Git worktree conflict | Step `blocked` with diff | Human intervention or explicit resolution workflow |

## Infrastructure recommendation

Prototype: Docker Compose for API/Postgres on a private single VM, web in same deployment if convenient, Mac daemon on owner device. Production-minded private beta: reverse-proxied HTTPS (and Tailscale for private reachability), backups, log retention, object storage for large artifacts. Costs depend on provider selections and workload and should be evaluated after usage is measured.
