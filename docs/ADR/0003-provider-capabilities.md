# ADR-0003: Capability-negotiated provider integrations

**Status:** accepted (2026-10-21) — `AdapterCapabilities` in `packages/contracts`, probes in `packages/adapters`; UI gates on probe results (Fleet, Composer).

**Context:** Claude, Codex, Gemini and Grok vary in SDKs, headless streams, approvals, resume and usage availability.

**Decision:** Versioned provider adapters expose a common minimal interface and capability flags; UI gates unavailable features and labels unknown cost instead of pretending all vendors behave the same.

**Consequences:** More adapter tests, less breakage from vendor changes.

**Verification:** contract fixtures for each supported version; probe ready/missing/unknown and downgrade UI features.
