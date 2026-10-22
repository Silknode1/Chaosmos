# ADR-0005: Hybrid worker reconnect and honest unknown states

**Status:** proposed

**Context:** Worker availability is intermittent; client reconnect and worker reconnect are distinct problems. In-progress PTY sessions are not portable.

**Decision:** Heartbeat and assigned-run reconciliation determine status; when a Mac disappears, mark active work disconnected/unknown. Resume only if same worker confirms state; portable restartable steps may be relaunched from pinned commit as a new attempt.

**Consequences:** Some workflows wait for owners, but prevents false success and duplicate side effects.

**Verification:** mid-step network loss, host crash, replay after reconnect and no duplicate PR creation.
