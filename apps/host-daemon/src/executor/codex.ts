import type { CodexPolicy } from '../policy';

/**
 * The only Codex command line this host will run, built from host policy.
 * Nothing from the job spec reaches argv — the prompt travels on stdin (`-`).
 * Flags verified against `codex exec --help` (0.163.0), `codex features list`,
 * https://developers.openai.com/codex/noninteractive and the config reference
 * (checked 2026-10-22). Recorded output: packages/adapters/fixtures/codex/.
 *
 * Codex runs shell commands inside its own sandbox: read-only for plans,
 * workspace-write with network off for implement steps. That sandbox limits
 * writes and network; Chaosmos has not verified its read limits, so treat the
 * agent as able to read what the owner's user can read. The host's path check
 * still decides what gets committed.
 */

/** Features that would load MCP servers, plugins, hooks, browsers or sub-agents. */
export const CODEX_DISABLED_FEATURES = [
  'plugins',
  'remote_plugin',
  'apps',
  'hooks',
  'multi_agent',
  'browser_use',
  'browser_use_external',
  'computer_use',
  'image_generation',
  'in_app_browser',
  'skill_mcp_dependency_install',
  'tool_suggest',
] as const;

export function codexArgs(policy: CodexPolicy, mode: 'read' | 'write'): string[] {
  const args = [
    'exec',
    '--json',
    '--ephemeral',
    // No user config.toml (its MCP servers, profiles, model overrides) and no execpolicy rules files.
    '--ignore-user-config',
    '--ignore-rules',
    '--color', 'never',
    '--sandbox', mode === 'write' ? 'workspace-write' : 'read-only',
    ...(mode === 'write' ? ['-c', 'sandbox_workspace_write.network_access=false'] : []),
    // Anything that would need approval fails instead of asking.
    '-c', 'approval_policy="never"',
    '-c', 'web_search="disabled"',
    '-c', 'allow_login_shell=false',
    '-c', 'shell_environment_policy.inherit="core"',
    ...CODEX_DISABLED_FEATURES.flatMap((f) => ['--disable', f]),
  ];
  if (policy.model) args.push('--model', policy.model);
  args.push('-'); // prompt from stdin
  return args;
}

/** Switches this host never passes (asserted in tests and by the fake agent). */
export const FORBIDDEN_CODEX_FLAGS = ['--dangerously-bypass-approvals-and-sandbox', '--dangerously-bypass-hook-trust', '--approve-for-me', 'danger-full-access', '--full-auto', '--yolo', '--add-dir', '--worktree', '--skip-git-repo-check'];
