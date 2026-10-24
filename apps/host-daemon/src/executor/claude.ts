import type { ClaudePolicy } from '../policy';

/**
 * The only Claude Code command line this host will run, built from host
 * policy. Nothing from the job spec reaches argv — the goal travels on stdin,
 * so it can never be parsed as a flag.
 * Flags verified against `claude --help` (2.1.306) and
 * https://code.claude.com/docs/en/headless (checked 2026-10-22).
 */

export const READ_ONLY_TOOLS = ['Read', 'Glob', 'Grep'] as const;
/** Write steps add file editing only — still no shell, web or MCP tools. */
export const WRITE_TOOLS = [...READ_ONLY_TOOLS, 'Edit', 'Write'] as const;

export function claudeArgs(policy: ClaudePolicy, mode: 'read' | 'write' = 'read'): string[] {
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    // No user/project hooks, plugins, CLAUDE.md or MCP servers from the host.
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    // Read-only tool set; anything that would prompt is denied, not asked.
    '--tools', (mode === 'write' ? WRITE_TOOLS : READ_ONLY_TOOLS).join(','),
    // acceptEdits: file edits inside the working directory proceed; with no
    // shell tool and --restricted, writes outside it are denied, not asked.
    '--permission-mode', mode === 'write' ? 'acceptEdits' : 'dontAsk',
    '--permission-prompts', 'none',
    '--no-session-persistence',
    '--effort', policy.effort,
    '--max-budget-usd', String(policy.maxBudgetUsd),
  ];
  if (policy.model) args.push('--model', policy.model);
  return args;
}

/** Bypass switches this host never passes (asserted in tests and by the fake agent). */
export const FORBIDDEN_FLAGS = ['--dangerously-skip-permissions', '--allow-dangerously-skip-permissions', 'bypassPermissions', '--permission-prompt-tool'];
