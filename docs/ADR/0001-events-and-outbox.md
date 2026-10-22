# ADR-0001: Durable events and transactional outbox

**Status:** accepted (2026-10-21) — implemented in `apps/control-plane/src/services/{ingest,outbox}.ts`; verified by the duplicate-event, exclusive-cursor and SSE replay tests.

**Context:** The routing graph, approval queue, timeline and historical replay must agree even when browsers disconnect. In-memory-only WebSockets lose events and cannot reconstruct state.

**Decision:** Use Postgres for append-only `run_events`, workflow state and a transactional outbox. Ingest under a transaction; clients consume cursor-based replay plus push events. Add unique IDs and per-run sequences for dedupe.

**Consequences:** More schema work at MVP time, but deterministic recovery, honest telemetry and better testability. Later Redis/NATS is optional, not prerequisite.

**Verification:** refresh/reconnect/out-of-order/duplicate and worker-disconnect tests.
