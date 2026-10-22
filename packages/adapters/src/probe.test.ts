import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeGeminiStreamLine } from './providers/gemini';
import { normalizeGrokStreamLine } from './providers/grok';
import { findOnPath, parseVersion } from './probe';
import type { NormalizeContext } from './types';

describe('parseVersion', () => {
  it.each([
    ['2.1.306 (Claude Code)', '2.1.306'],
    ['grok 0.9.14', '0.9.14'],
    ['codex-cli v0.47.0', '0.47.0'],
    ['gemini 1.2.3-nightly.20261020', '1.2.3-nightly.20261020'],
    ['Version: 3.4', '3.4'],
  ])('parses %j → %s', (input, expected) => {
    expect(parseVersion(input)).toBe(expected);
  });

  it('returns undefined when no version is present', () => {
    expect(parseVersion('command not found')).toBeUndefined();
  });
});

describe('findOnPath', () => {
  it('finds an executable in PATH or extra dirs without executing it', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chaosmos-probe-'));
    const bin = path.join(dir, 'fakeagent');
    writeFileSync(bin, '#!/bin/sh\nexit 1\n');
    chmodSync(bin, 0o755);
    expect(findOnPath('fakeagent', { pathEnv: dir, extraDirs: [] })).toBe(bin);
    expect(findOnPath('fakeagent', { pathEnv: '', extraDirs: [dir] })).toBe(bin);
  });

  it('ignores non-executable files and rejects path-like names', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chaosmos-probe-'));
    writeFileSync(path.join(dir, 'plainfile'), 'x');
    expect(findOnPath('plainfile', { pathEnv: dir, extraDirs: [] })).toBeUndefined();
    expect(findOnPath('../etc/passwd', { pathEnv: dir, extraDirs: [] })).toBeUndefined();
  });
});

const ctx = (): NormalizeContext => ({ runId: 'run_x', simulated: true, idPrefix: 'evt_x', counter: { next: 1 }, now: () => '2026-10-21T12:00:00.000Z' });

describe('grok and gemini normalizers', () => {
  it('grok is a conservative pass-through (type only, no content)', () => {
    const events = normalizeGrokStreamLine(JSON.stringify({ type: 'text', content: 'MODEL_TEXT' }), ctx());
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('session.output_available');
    expect(JSON.stringify(events)).not.toContain('MODEL_TEXT');
  });

  it('gemini maps documented event types and marks cost unknown without a rate card', () => {
    const c = ctx();
    const lines = [
      { type: 'init', session_id: 'g1', model: 'gemini-x' },
      { type: 'message', role: 'assistant', content: 'MODEL_TEXT' },
      { type: 'tool_use', tool_name: 'read_file', tool_id: 't1' },
      { type: 'tool_result', tool_id: 't1', status: 'error' },
      { type: 'result', status: 'success', stats: { input_tokens: 10, output_tokens: 5 } },
    ];
    const events = lines.flatMap((l) => normalizeGeminiStreamLine(JSON.stringify(l), c));
    expect(events.map((e) => e.type)).toEqual(['session.output_available', 'tool.started', 'tool.failed', 'step.completed', 'cost.observed']);
    expect(events.at(-1)?.payload).toMatchObject({ provenance: 'unknown', amount: null });
    expect(JSON.stringify(events)).not.toContain('MODEL_TEXT');
  });
});
