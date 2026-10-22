# ADR-0006: Embedded PGlite by default, PostgreSQL via DATABASE_URL

**Status:** accepted (2026-10-21)

**Context:** ADR-0001 requires Postgres semantics (transactions, row locks, unique constraints, transactional outbox). A local Postgres 18 exists on the owner's Mac, but writing a new database into it is an unasked side effect, and the repo must run on any machine with only Node installed.

**Decision:** `packages/db` opens **PGlite** (Postgres compiled to WASM) persisted under `local-run-data/control-plane-db` unless `DATABASE_URL` is set, in which case it uses postgres.js. One Drizzle schema and one generated migration set serve both drivers. Tests use in-memory PGlite.

**Consequences:** zero-setup durable store and fast integration tests. PGlite is single-connection: code must never query the outer `db` inside a `db.transaction()` callback (it waits on itself) — services pass `tx` explicitly and write post-transaction audit entries outside the callback. Multi-process deployment (separate scheduler/workers) requires `DATABASE_URL`.

**Verification:** control-plane integration suite runs on PGlite; the dev server persists across restarts with seeded data intact.
