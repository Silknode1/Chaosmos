#!/usr/bin/env node
// TEST DOUBLE for `claude -p …` — used only by runner.test.ts. It never calls a
// model. It enforces the host's invariants (read-only flags, no bypass flags,
// no inherited credentials, goal on stdin) and exits 9 if any is broken; then
// it replays the recorded, redacted Claude Code 2.1.306 stream.
// Behaviour switches come from the goal text: FAKE:hang waits until signalled,
// FAKE:error emits an error result and exits 1.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const fail = (why) => {
  process.stderr.write(`fake-claude invariant violated: ${why}\n`);
  process.exit(9);
};

const pairs = [['--output-format', 'stream-json'], ['--tools', 'Read,Glob,Grep'], ['--permission-mode', 'dontAsk'], ['--permission-prompts', 'none']];
for (const [flag, value] of pairs) if (args[args.indexOf(flag) + 1] !== value || !args.includes(flag)) fail(`${flag} ${value} missing`);
for (const flag of ['-p', '--verbose', '--safe-mode', '--restricted', '--strict-mcp-config', '--no-session-persistence']) if (!args.includes(flag)) fail(`${flag} missing`);
for (const bad of ['--dangerously-skip-permissions', '--allow-dangerously-skip-permissions', 'bypassPermissions', '--permission-prompt-tool', '--bare']) if (args.includes(bad)) fail(`${bad} present`);
const leaked = Object.keys(process.env).filter((k) => /ANTHROPIC|CLAUDE_CODE|OPENAI|GEMINI|XAI|_API_KEY|NODE_OPTIONS/i.test(k));
if (leaked.length) fail(`env leaked: ${leaked.join(',')}`);

let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (stdin += c));
process.stdin.on('end', () => {
  if (!stdin.includes('<<<GOAL') || !stdin.includes('GOAL>>>')) fail('goal not delivered on stdin');
  if (args.some((a) => stdin.includes(a) && a.length > 20)) fail('prompt text appears in argv');
  if (stdin.includes('FAKE:hang')) {
    process.stdout.write(`${JSON.stringify({ type: 'system', subtype: 'init', session_id: 'fake-session', model: 'fake', tools: ['Glob', 'Grep', 'Read'] })}\n`);
    setInterval(() => undefined, 1000);
    return;
  }
  const recorded = readFileSync(path.resolve(here, '../../../packages/adapters/fixtures/claude/stream-json.recorded-2.1.306.jsonl'), 'utf8').split('\n').filter(Boolean);
  for (const line of recorded) {
    const msg = JSON.parse(line);
    if (msg.type === 'result') {
      if (stdin.includes('FAKE:error')) {
        Object.assign(msg, { subtype: 'error_during_execution', is_error: true });
        delete msg.result;
      } else msg.result = '## Plan\n- Add CONTRIBUTING.md (fake plan from the test double)\n- token sk-ant-FAKE0123456789abcdef must be redacted';
    }
    process.stdout.write(`${JSON.stringify(msg)}\n`);
  }
  process.exit(stdin.includes('FAKE:error') ? 1 : 0);
});
