# Security, privacy and command authorization

**Current scope:** private, single-owner development tool. No medical/patient data, legal case content, payroll/client books or unrestricted customer records in v1. Any future regulated-data handling requires a fresh privacy/compliance architecture review and relevant vendor agreements.

## Trust boundaries

1. Browser and user-supplied project text are untrusted from the executor's perspective.
2. Control plane can authorize scheduling but has no reason to possess Mac CLI credentials.
3. Worker runtime verifies policies at tool/process execution time, not just UI time.
4. Agent outputs, third-party code, README files and retrieved web content can contain prompt injection.
5. Cloud workspace has stronger isolation and narrower credentials than a developer Mac.

## Threats and mitigations

| Threat | Mandatory protection |
|---|---|
| Cross-project terminal attach | Owner auth + project/run/session-scope WS ticket; host policy cross-check |
| Leaked CLI credentials | Never upload `$HOME` configs; OS credential storage; scrub logs/fixtures |
| Prompt-injected repository text | Untrusted input label; tools authorization independent of model instructions |
| Unapproved destructive action | Command/tool permissions evaluated by host, intent-specific approval token |
| Approval replay/mismatch | One-use token bound to exact action hash, run, worktree, host, user, TTL |
| Host-side arbitrary path access | Canonical path and symlink checks, approved root; low-privilege OS identity |
| Docker privilege escape | Rootless/user namespaces, no privileged containers, no host Docker socket |
| Tool network exfiltration | Network allowlists, egress control for cloud sandboxes, secret scoping |
| CSRF/WebSocket hijack | CSRF/Origin validation, SameSite cookies, scoped WS token, idle expiry |
| Fake usage/quality claims | Event provenance, unknown values displayed as unknown, metric documentation |
| Host disconnect + duplicate execution | Reconcile before reassign; never blind retry side-effect steps |

## Default permissions

- Repository read in explicitly allowed paths; working tree writes only in per-agent workspace.
- External network and destructive shell operations disabled absent explicit host policy/approval.
- Secrets never exposed to browser, prompts, images, artifacts or model logs by default.
- PR creation, merge and deploy are independently gated and audited (even if CLI says allowed).
- Interactive terminals require owner authentication, session-scoped ticket and explicit host association.
- Desktop browser initially supports interactive PTY when unlocked; mobile PTY begins read-only.
- Worker enrollment token short-lived and one-use; node credentials rotate and can be revoked.

## Approval object

A request includes `requestedBy`, `runId`, `stepRunId`, `hostId`, `workspaceId`, `operation`, `argumentsHash`, `resource`, `riskLevel`, `expiresAt`, `policyVersion`. Decision must include approving principal and issue a scoped one-time grant, auditable and confirmed on host. Changing arguments invalidates prior authorization. Never use blanket vendor bypass flags.

## Data retention

Persist minimal structured event data. Limit terminal recordings; allow disabling recordings. Encrypt backups/object storage; apply TTLs to temporary artifacts and auth tickets. Implement export/delete, access and audit records before multi-user expansion. Track data sensitivity for each project and prevent cloud scheduling of `local-only` tasks.

## Release-blocking negative tests

1. Deny high-risk command with no approval; verify no host execution.
2. Approve command A, attempt command B with same token; reject.
3. Try attach to other run's terminal; reject.
4. Malicious symlink points worktree path outside approved root; reject.
5. Missed heartbeat mid-process; UI shows unknown/disconnected, not success.
6. Unknown cloud credential; worker refuses start.
7. Reconnect duplicate SSE event; no double transition.
8. Fixture marked simulated cannot be inserted as billed metric.
