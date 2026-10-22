# ADR-0007: Single-owner token held by the web proxy (v0 auth)

**Status:** accepted for local single-owner use only (2026-10-21)

**Context:** "Auth on every route" is required before OIDC/passkey exists. The browser must not hold a control-plane credential, and mutations must not be forgeable cross-site.

**Decision:** The control plane generates a 256-bit owner token (`local-run-data/owner-token`, 0600) and requires `Authorization: Bearer` on every `/api` route except host enrollment (one-time ticket) and heartbeats (per-host credential, stored hashed). The Next.js `/api/*` route handler reads the token server-side and forwards requests; it refuses mutations whose `Origin` host differs from the request `Host` or whose `Sec-Fetch-Site` is not `same-origin`, and refuses host-daemon endpoints entirely. Both servers bind 127.0.0.1.

**Consequences:** anyone with local access to the machine is the owner — acceptable for a private single-owner MVP, **not** for any network exposure. Replace with OIDC/passkey + MFA, TLS and private networking before binding beyond localhost.

**Verification:** integration tests (401 without/with wrong token, wrong host credential, revoked host) and E2E (cross-origin POST 403, host endpoints 403 via proxy). E2E caught that comparing `Origin` with Next's normalized `nextUrl.origin` (`localhost`) rejected legitimate `127.0.0.1` requests — fixed by comparing against the `Host` header.
