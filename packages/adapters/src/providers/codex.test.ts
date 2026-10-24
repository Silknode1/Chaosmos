import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RunEventInputSchema } from '@chaosmos/contracts';
import { describe, expect, it } from 'vitest';
import type { NormalizeContext } from '../types';
import { createCodexResultTracker, normalizeCodexJsonLine } from './codex';

const fixture = (name: string) => readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), `../../fixtures/codex/exec-json.recorded-0.163.0.${name}.jsonl`), 'utf8').split('\n');

const ctx = (): NormalizeContext => ({ runId: 'run_codex_fixture', stepRunId: 'stp_codex', hostId: 'host_fixture', simulated: false, idPrefix: 'job_codex', counter: { next: 1 }, now: () => '2026-10-22T12:00:00.000Z' });

describe('normalizeCodexJsonLine (recorded 0.163.0)', () => {
  it('maps a read-only run to lifecycle events with no model text or command lines', () => {
    const c = ctx();
    const events = fixture('read').flatMap((l) => normalizeCodexJsonLine(l, c));
    expect(events.map((e) => e.type)).toEqual(['session.output_available', 'session.output_available', 'tool.started', 'tool.completed', 'session.output_available']);
    for (const e of events) expect(RunEventInputSchema.safeParse(e).success).toBe(true);
    expect(events[0]!.payload).toMatchObject({ externalType: 'thread.started' });
    expect(events.at(-1)!.payload).toMatchObject({ externalType: 'turn.completed', outcome: 'success', outputTokens: expect.any(Number) });
    const text = JSON.stringify(events);
    expect(text).not.toMatch(/cat README|repository|math\.ts/i);
    expect(events.every((e) => e.sessionId === events[0]!.payload.sessionId || e === events[0])).toBe(true);
  });

  it('reports failed commands and file changes in a write run', () => {
    const events = fixture('write').flatMap((l) => normalizeCodexJsonLine(l, ctx()));
    const tools = events.filter((e) => e.type.startsWith('tool.'));
    expect(tools.map((e) => [e.type, e.payload.tool])).toEqual([
      ['tool.started', 'shell'],
      ['tool.failed', 'shell'],
      ['tool.started', 'file_change'],
      ['tool.completed', 'file_change'],
      ['tool.started', 'shell'],
      ['tool.failed', 'shell'], // curl blocked by the sandbox
    ]);
    expect(tools[3]!.payload).toMatchObject({ files: 1 });
    expect(tools[5]!.payload).toMatchObject({ exitCode: 6, isError: true });
  });

  it('marks non-JSON output without copying it', () => {
    expect(normalizeCodexJsonLine('Reading prompt from stdin...', ctx())[0]!.payload).toEqual({ externalType: 'non_json_line' });
  });
});

describe('createCodexResultTracker', () => {
  it('takes the last agent message once the turn completes', () => {
    const t = createCodexResultTracker();
    const lines = fixture('read');
    lines.slice(0, -2).forEach((l) => t.push(l));
    expect(t.result()).toBeUndefined(); // not finished yet
    lines.slice(-2).forEach((l) => t.push(l));
    expect(t.result()).toMatchObject({ isError: false, text: expect.stringMatching(/\S/) });
  });

  it('a failed turn is an error even after messages', () => {
    const t = createCodexResultTracker();
    t.push(JSON.stringify({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: 'partial' } }));
    t.push(JSON.stringify({ type: 'turn.failed', error: { message: 'boom' } }));
    expect(t.result()).toEqual({ text: 'partial', isError: true });
  });
});
