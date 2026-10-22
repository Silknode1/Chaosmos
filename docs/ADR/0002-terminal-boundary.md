# ADR-0002: ghostty-web is renderer, not runtime

**Status:** proposed

**Context:** Native-quality terminal UI needs separate process execution, permissions, streams and reconnect semantics.

**Decision:** Run PTY sessions inside authenticated host daemon; expose scoped stream through gateway; embed `ghostty-web` in frontend. Keep structured provider events separate from raw PTY output.

**Consequences:** More backend work, but clear threat boundary and rich terminal fidelity. Never expose demo server to the public internet.

**Verification:** direct browser access to worker rejected; cross-session ticket test; detached browser session survives.
