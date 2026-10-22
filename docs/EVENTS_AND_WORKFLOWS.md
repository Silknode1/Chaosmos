# Workflow engine, event streams and live visualization

## Durable workflow model

Workflow definitions are **versioned DAGs**. One published workflow version supplies immutable task steps and dependency/branch policy. Every invocation creates a run and distinct step runs. A workflow step has `type`, `inputs`, `outputs`, `needs`, `providerRequirements`, `hostRequirements`, `timeout`, `retryPolicy`, `permissionPolicy`, `sideEffectClass`.

### Step lifecycle

`pending → ready → leased → running → succeeded | failed | skipped | cancelled | lost`. An approval-blocked step is `waiting_for_approval` with a persisted Approval record. A host's disappeared process is *unknown/disconnected* until reconciliation; don't automatically mark it completed.

### Idempotency

- Stable `runId`, `stepRunId`, idempotency key per mutating action.
- Enforce duplicate event dedupe by `eventId` and per-run monotonic `sequence`.
- API request, scheduler claims and worker action tickets have separate expiration semantics.
- Side-effecting steps (shell write, PR creation, merge, deployment) are never retried blindly. Require safe external operation ID or manual decision.

## Event taxonomy (v1)

`run.created`, `run.queued`, `run.started`, `run.cancel_requested`, `run.succeeded`, `run.failed`, `run.cancelled`, `step.ready`, `step.leased`, `step.started`, `step.completed`, `step.failed`, `step.lost`, `tool.started`, `tool.completed`, `tool.failed`, `approval.requested`, `approval.granted`, `approval.denied`, `approval.expired`, `artifact.created`, `test.completed`, `host.connected`, `host.disconnected`, `session.output_available`, `cost.observed`.

Normalize provider events into this taxonomy but **retain source + external event type** in redacted `payload` when permitted. Don't collapse process lifecycle and model text into a single fake state.

See `schemas/run-event.schema.json` for envelope fields and `fixtures/demo-events.jsonl` for simulated example.

## SSE and replay protocol

1. `GET /runs/:id` returns snapshot with `lastSequence`.
2. `GET /runs/:id/events?afterSequence=n` replays chronologically (inclusive/exclusive contract documented: use strictly **greater than** cursor).
3. SSE subscribes to committed outbox entries; browser tracks last seen sequence and dedupes on reconnection.
4. Snapshot and subscriptions must avoid race: connect with `afterSequence`, replay before accepting incremental events, or stream replay+tail through one endpoint.
5. Graph reprojects from ordered events; UI cannot rewrite authoritative statuses.

## Live routing visualizations

**Sankey/Flow:** aggregate by real step transitions over selected time window. Edge widths reflect eligible transition counts, not arbitrary model confidence; percentage labels require displayed denominator. Particle motion occurs on real new events, then settles.

**Run DAG:** nodes reflect one run. Pulses show new events and step state. This is the default when only one mission is selected and avoids meaningless Sankey percentages.

**Replay Timeline:** cursor over persisted event timestamps projects past state; a log trace and graph changes at the same instant. Offer pause/play/speed and step-to-next-event. All dates in ISO UTC in DB, localized in UI.

## Analytics equations

- `successRate = succeeded_terminal_runs / all_terminal_runs`, with cancelled separately; label period and exclusions.
- `durationMs = finishedAt - startedAt`; queue delay separate.
- `approvalWaitMs = resolvedAt - requestedAt`.
- `hostAvailability` based on heartbeat freshness/capability readiness, not inferred model health.
- `spend`: vendor-billed observation first; otherwise documented token×published price estimate (dated model and rate); else `unknown`. Never sum unknown as zero.
- `quality`: acceptance test outcome, merge rate, reviewer notes, concrete acceptance criteria—avoid fabricated '98.6% AI quality'.

## Example workflow

See `examples/parallel-code-review.workflow.yaml`. Treat it as a planning DSL sample: the orchestrator must first define its actual schema and compiler, not assume the YAML is executable. Branch steps operate from pinned repo commit in isolated worktrees; review gets explicit artifact handoff, not shared mutable file access.
