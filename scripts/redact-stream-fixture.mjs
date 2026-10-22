#!/usr/bin/env node
// Turn a recorded provider NDJSON stream into a committable fixture:
// keeps structure, event types, tool names, counts and usage numbers; removes
// model text, tool output, session/uuid identifiers and home-directory paths.
//   node scripts/redact-stream-fixture.mjs <raw.jsonl> <fixture.jsonl>
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('usage: node scripts/redact-stream-fixture.mjs <raw.jsonl> <fixture.jsonl>');
  process.exit(1);
}

const home = os.homedir();
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ids = new Map();
const placeholder = (id) => {
  if (!ids.has(id)) ids.set(id, `00000000-0000-4000-8000-${String(ids.size + 1).padStart(12, '0')}`);
  return ids.get(id);
};
const TEXT_KEYS = new Set(['text', 'thinking', 'result', 'signature']);
const OPAQUE_KEYS = new Set(['tool_use_result', 'tool_result_meta']);

function scrubString(s) {
  return s.split(home).join('/Users/REDACTED').replace(UUID, placeholder);
}

function walk(value, key, parent) {
  if (typeof value === 'string') {
    if (TEXT_KEYS.has(key)) return `[redacted ${key}: ${value.length} chars]`;
    // tool_result.content may be a plain string of file/command output
    if (key === 'content' && parent?.type === 'tool_result') return `[redacted tool output: ${value.length} chars]`;
    return scrubString(value);
  }
  if (Array.isArray(value)) {
    if (key === 'content' && parent?.type === 'tool_result') return [{ type: 'text', text: `[redacted tool output: ${JSON.stringify(value).length} chars]` }];
    return value.map((v) => walk(v, key, parent));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (OPAQUE_KEYS.has(k)) out[k] = '[redacted]';
      else if (k === 'input' && value.type === 'tool_use') out[k] = walk(v, k, value);
      else out[k] = walk(v, k, value);
    }
    return out;
  }
  return value;
}

const lines = readFileSync(input, 'utf8').split('\n').filter((l) => l.trim());
const redacted = lines.map((l) => JSON.stringify(walk(JSON.parse(l), '', undefined)));
writeFileSync(output, `${redacted.join('\n')}\n`);
const leaks = redacted.filter((l) => l.includes(home) || /sk-[A-Za-z0-9]/.test(l));
console.log(`${lines.length} lines → ${output}; ${ids.size} identifiers replaced; leak check: ${leaks.length ? 'FAILED' : 'clean'}`);
process.exit(leaks.length ? 2 : 0);
