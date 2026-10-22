# ADR-0008: Three visual directions as views over one data layer

**Status:** accepted (2026-10-21)

**Context:** The brief asks for three focused design variations (AetherOps, Forge, Synapse) with the screenshot-faithful AetherOps as the baseline. Static mockups would drift from real behavior.

**Decision:** Directions are switchable at runtime (`data-direction` on `<html>`, persisted in localStorage, deep-linkable with `?direction=`). They re-map the same semantic tokens and render different compositions of the same `LiveStore` (snapshot + SSE, shared reducer). AetherOps = routing ribbons/KPIs/approvals; Forge = per-agent structured-event consoles with diff/tests/gate inspector; Synapse = control plane → hosts → providers → runs relationship graph.

**Consequences:** every direction is functional and truthful by construction; design exploration costs real components. Forge consoles show structured events and say so — they are not PTY output.

**Verification:** `docs/screenshots/direction-*-1440.png`; E2E covers the AetherOps baseline.
