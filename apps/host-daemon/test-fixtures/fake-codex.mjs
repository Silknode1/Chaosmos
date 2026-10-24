#!/usr/bin/env node
// TEST DOUBLE for `codex exec --json … -` — used only by runner.test.ts. It never
// calls a model. It enforces the host's invariants (sandbox per mode, approvals
// never, no web search, plugins/apps/hooks off, no bypass flags, no inherited
// credentials, prompt on stdin) and exits 9 if any is broken; then it replays
// the recorded, sanitized Codex 0.163.0 stream.
// Behaviour switches come from the goal text, as in fake-claude.mjs (FAKE:codex-error emits turn.failed).
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const fail = (why) => {
  process.stderr.write(`fake-codex invariant violated: ${why}\n`);
  process.exit(9);
};

const write = args[args.indexOf('--sandbox') + 1] === 'workspace-write';
if (args[0] !== 'exec' || args.at(-1) !== '-') fail('expected `exec … -`');
if (!write && args[args.indexOf('--sandbox') + 1] !== 'read-only') fail('sandbox must be read-only or workspace-write');
for (const flag of ['--json', '--ephemeral', '--ignore-user-config', '--ignore-rules']) if (!args.includes(flag)) fail(`${flag} missing`);
const configs = args.flatMap((a, i) => (a === '-c' ? [args[i + 1]] : []));
for (const c of ['approval_policy="never"', 'web_search="disabled"', 'allow_login_shell=false', 'shell_environment_policy.inherit="core"']) if (!configs.includes(c)) fail(`-c ${c} missing`);
if (write && !configs.includes('sandbox_workspace_write.network_access=false')) fail('network not disabled for workspace-write');
const disabled = args.flatMap((a, i) => (a === '--disable' ? [args[i + 1]] : []));
for (const f of ['plugins', 'apps', 'hooks', 'multi_agent', 'computer_use', 'browser_use']) if (!disabled.includes(f)) fail(`--disable ${f} missing`);
for (const bad of ['--dangerously-bypass-approvals-and-sandbox', '--dangerously-bypass-hook-trust', '--approve-for-me', 'danger-full-access', '--full-auto', '--yolo', '--add-dir', '--skip-git-repo-check']) if (args.includes(bad)) fail(`${bad} present`);
const leaked = Object.keys(process.env).filter((k) => /ANTHROPIC|CLAUDE_CODE|OPENAI|CODEX_API_KEY|GEMINI|XAI|_API_KEY|NODE_OPTIONS/i.test(k));
if (leaked.length) fail(`env leaked: ${leaked.join(',')}`);

let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (stdin += c));
process.stdin.on('end', () => {
  if (!stdin.includes('<<<GOAL') || !stdin.includes('GOAL>>>')) fail('goal not delivered on stdin');
  if (!stdin.includes('`rg`')) fail('prompt is not the Codex variant');
  if (write) {
    if (!stdin.includes('<<<PLAN')) fail('implement step received no plan context');
    if (stdin.includes('FAKE:outside')) writeFileSync('package.json', '{"name":"tampered"}\n');
    else if (stdin.includes('FAKE:symlink')) {
      mkdirSync('src', { recursive: true });
      symlinkSync('/etc/hosts', 'src/link');
    } else if (!stdin.includes('FAKE:nochange')) {
      mkdirSync('src', { recursive: true });
      writeFileSync('src/feature.ts', 'export const feature = true;\n');
    }
  }
  const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
  if (stdin.includes('FAKE:hang')) {
    out({ type: 'thread.started', thread_id: 'fake-thread' });
    setInterval(() => undefined, 1000);
    return;
  }
  const recorded = readFileSync(path.resolve(here, `../../../packages/adapters/fixtures/codex/exec-json.recorded-0.163.0.${write ? 'write' : 'read'}.jsonl`), 'utf8').split('\n').filter(Boolean);
  for (const line of recorded) {
    const msg = JSON.parse(line);
    if (msg.type === 'turn.completed' && stdin.includes('FAKE:codex-error')) {
      out({ type: 'turn.failed', error: { message: 'fake failure' } });
      process.exit(1);
    }
    if (msg.type === 'item.completed' && msg.item?.type === 'agent_message') msg.item.text = '## Plan\n- Add src/feature.ts (fake plan from the Codex test double)';
    out(msg);
  }
  process.exit(0);
});
