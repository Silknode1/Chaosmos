#!/usr/bin/env bash
# Read-only diagnostic. Does not install, authenticate, download, start servers or access secrets.
set -uo pipefail
printf '\nAetherOps environment preflight (read only)\n===========================================\n'
printf 'OS: '; uname -s 2>/dev/null || true
printf 'Arch: '; uname -m 2>/dev/null || true
for bin in node npm pnpm bun git docker claude codex gemini grok tailscale; do
  if command -v "$bin" >/dev/null 2>&1; then
    printf '\n%s: FOUND at %s\n' "$bin" "$(command -v "$bin")"
    # Avoid executing provider CLIs, which might trigger updates or auth. Versions should be probed manually.
    if [[ "$bin" == node || "$bin" == npm || "$bin" == pnpm || "$bin" == bun || "$bin" == git ]]; then
      "$bin" --version 2>&1 | head -n 2 || true
    fi
  else
    printf '\n%s: not found\n' "$bin"
  fi
done
printf '\nNo credentials or authentication state have been inspected.\n'
printf 'Read docs/DECISIONS_AND_QUESTIONS.md to set up runtime safely.\n'
