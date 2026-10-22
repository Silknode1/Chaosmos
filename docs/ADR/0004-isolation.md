# ADR-0004: Git worktrees versus security sandboxes

**Status:** proposed

**Context:** Multiple coding agents must avoid write conflicts without allowing malicious shell actions to escape to other projects or host secrets.

**Decision:** Use per-step worktrees as a source-management mechanism; enforce OS-level scopes and runtime policy. Cloud tasks use isolated unprivileged containers and scoped tokens; no claim that worktrees alone secure the host.

**Consequences:** Mac runner is a trusted/developer-operated execution host requiring stricter permission prompts and explicit project root allowlist.

**Verification:** symlink traversal, cross-workspace mutations, unauthorized secret read and cloud mount/network tests.
