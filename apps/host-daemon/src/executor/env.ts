import os from 'node:os';

/**
 * Environment for provider and git child processes. Allowlist only: the
 * daemon's own env may hold API keys, desktop-app session variables or a
 * proxy base URL, none of which a provider run should inherit. Without
 * ANTHROPIC_API_KEY, Claude Code falls back to its own stored login.
 */
const PASS_THROUGH = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL'] as const;
export const SAFE_PATH = '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';

export function childEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { PATH: SAFE_PATH, TERM: 'dumb', NO_COLOR: '1' };
  for (const key of PASS_THROUGH) if (source[key]) env[key] = source[key];
  env.HOME ??= os.homedir();
  return env;
}
