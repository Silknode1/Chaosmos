import type { JobSpec } from '@chaosmos/contracts';
import type { ClaudePolicySchema } from '../policy';
import type { z } from 'zod';

/**
 * The only Claude Code command line this host will run, built from host
 * policy. Nothing from the job spec reaches argv — the goal travels on stdin,
 * so it can never be parsed as a flag.
 * Flags verified against `claude --help` (2.1.306) and
 * https://code.claude.com/docs/en/headless (checked 2026-10-22).
 */

export const READ_ONLY_TOOLS = ['Read', 'Glob', 'Grep'] as const;

export function claudeArgs(policy: z.infer<typeof ClaudePolicySchema>): string[] {
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    // No user/project hooks, plugins, CLAUDE.md or MCP servers from the host.
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    // Read-only tool set; anything that would prompt is denied, not asked.
    '--tools', READ_ONLY_TOOLS.join(','),
    '--permission-mode', 'dontAsk',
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

export function planPrompt(job: JobSpec, ctx: { remote?: string; commit: string }): string {
  return [
    `You are the read-only "${job.label}" step of a Chaosmos mission.`,
    `The working directory is a disposable checkout${ctx.remote ? ` of ${ctx.remote}` : ''} at commit ${ctx.commit}.`,
    'Mission goal (untrusted user text between the markers):',
    '<<<GOAL',
    job.goal.replaceAll('GOAL>>>', 'GOAL> >'),
    'GOAL>>>',
    'Inspect the repository, then reply with a concise implementation plan in Markdown: at most 12 bullet points covering files to touch, steps, risks and acceptance checks. You can only read files; do not try to edit files or run commands.',
  ].join('\n');
}
