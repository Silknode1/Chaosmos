import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RunEventInputSchema, type RunEventInput } from '@chaosmos/contracts';
import { describe, expect, it } from 'vitest';
import type { NormalizeContext } from '../types';
import { claudeResultOf, normalizeClaudeStreamLine, parseClaudeAuthStatus } from './claude';
import { parseCodexLoginStatus } from './codex';
import { parseGeminiSettings } from './gemini';

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/claude/stream-json.documented-shape.jsonl');

function ctx(overrides: Partial<NormalizeContext> = {}): NormalizeContext {
  return {
    runId: 'run_fixture_001',
    stepRunId: 'step_plan_fixture',
    hostId: 'host_fixture',
    simulated: true,
    idPrefix: 'evt_claude_fixture',
    counter: { next: 1 },
    now: () => '2026-10-21T12:00:00.000Z',
    ...overrides,
  };
}

function normalizeFixture(c = ctx()): RunEventInput[] {
  return readFileSync(FIXTURE, 'utf8')
    .split('\n')
    .flatMap((line) => normalizeClaudeStreamLine(line, c));
}

describe('normalizeClaudeStreamLine', () => {
  it('maps the documented-shape fixture to the normalized taxonomy', () => {
    const events = normalizeFixture();
    expect(events.map((e) => e.type)).toEqual([
      'session.output_available', // system/init
      'tool.started', // Read
      'tool.completed',
      'tool.started', // Bash
      'tool.failed', // is_error tool_result
      'tool.failed', // permission_denied
      'session.output_available', // api_retry
      'session.output_available', // stream_event (unknown → typed marker only)
      'session.output_available', // result: the CLI's verdict, not the step status
      'cost.observed',
    ]);
    expect(events[0]?.payload).toMatchObject({ externalType: 'system/init', model: 'claude-opus-5-5', sessionId: 'sess_fixture_0001' });
    expect(events[1]?.payload).toMatchObject({ tool: 'Read', toolUseId: 'toolu_fixture_01' });
    expect(events[5]?.payload).toMatchObject({ reason: 'permission_denied', tool: 'Bash' });
  });

  it('every event validates against RunEventInputSchema and carries provider/source', () => {
    for (const e of normalizeFixture()) {
      expect(RunEventInputSchema.safeParse(e).success).toBe(true);
      expect(e.provider).toBe('claude');
      expect(e.source).toBe('adapter');
      expect(e.simulated).toBe(true);
      expect(e.sessionId).toBe('sess_fixture_0001');
      expect(typeof e.payload.externalType).toBe('string');
    }
  });

  it('never copies assistant text, thinking, tool output or the fake secret into events', () => {
    const serialized = JSON.stringify(normalizeFixture());
    expect(serialized).not.toContain('ASSISTANT_TEXT_MUST_NOT_LEAK');
    expect(serialized).not.toContain('sk-ant-FAKE');
    expect(serialized).not.toContain('npm test');
    expect(serialized).not.toContain('src/checkout.ts');
  });

  it('reports cost as an estimate, never billed', () => {
    const cost = normalizeFixture().find((e) => e.type === 'cost.observed');
    expect(cost?.payload).toMatchObject({ amount: 0.0421, currency: 'USD', provenance: 'estimated' });
  });

  it('produces deterministic ids from the context prefix and counter', () => {
    const a = normalizeFixture(ctx()).map((e) => e.id);
    const b = normalizeFixture(ctx()).map((e) => e.id);
    expect(a).toEqual(b);
    expect(a[0]).toBe('evt_claude_fixture_1');
    expect(new Set(a).size).toBe(a.length);
  });

  it('reports an error result as an outcome, leaving step status to the host runtime', () => {
    const events = normalizeClaudeStreamLine(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true, session_id: 's1' }), ctx());
    expect(events.map((e) => e.type)).toEqual(['session.output_available']);
    expect(events[0]?.payload).toMatchObject({ externalType: 'result/error_max_turns', outcome: 'error' });
    expect(events.some((e) => e.type.startsWith('step.'))).toBe(false);
  });

  it('redacts secret-shaped values in copied fields', () => {
    const events = normalizeClaudeStreamLine(
      JSON.stringify({ type: 'system', subtype: 'api_retry', attempt: 2, error: 'authentication_failed Bearer abcdefghijklmnop sk-ant-FAKE11111111111111', session_id: 's1' }),
      ctx(),
    );
    const payload = JSON.stringify(events[0]?.payload);
    expect(payload).not.toContain('sk-ant-FAKE');
    expect(payload).not.toContain('abcdefghijklmnop');
    expect(payload).toContain('[REDACTED]');
  });

  it('turns non-JSON lines into a typed marker without their content', () => {
    const events = normalizeClaudeStreamLine('Waiting for background work to finish: secret stuff', ctx());
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({ externalType: 'non_json_line' });
    expect(normalizeClaudeStreamLine('   ', ctx())).toEqual([]);
  });
});

const RECORDED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/claude/stream-json.recorded-2.1.306.jsonl');

describe('recorded Claude Code 2.1.306 stream (redacted, 2026-10-22)', () => {
  const lines = () => readFileSync(RECORDED, 'utf8').split('\n');
  const normalize = () => {
    const c = ctx({ simulated: false });
    return lines().flatMap((line) => normalizeClaudeStreamLine(line, c));
  };

  it('normalizes every recorded line into the taxonomy', () => {
    expect(normalize().map((e) => e.type)).toEqual([
      'session.output_available', // system/init
      'tool.started', // Glob
      'tool.completed',
      'tool.started', // Glob
      'session.output_available', // rate_limit_event
      'tool.completed',
      'tool.started', // Read
      'tool.completed',
      'session.output_available', // result/success
      'cost.observed',
    ]);
  });

  it('keeps tool names, plan-quota telemetry and an estimated cost', () => {
    const events = normalize();
    expect(events.filter((e) => e.type === 'tool.started').map((e) => e.payload.tool)).toEqual(['Glob', 'Glob', 'Read']);
    expect(events.find((e) => e.payload.externalType === 'rate_limit_event')?.payload).toMatchObject({ status: 'allowed', rateLimitType: 'five_hour', fiveHourUtilization: 0.12, sevenDayUtilization: 0.32 });
    expect(events.find((e) => e.type === 'cost.observed')?.payload).toMatchObject({ provenance: 'estimated', amount: 0.0208786 });
    expect(events[0]?.payload).toMatchObject({ externalType: 'system/init', model: 'claude-sonnet-5-5' });
    for (const e of events) expect(RunEventInputSchema.safeParse(e).success).toBe(true);
  });

  it('exposes the final answer only through claudeResultOf, never in events', () => {
    const result = lines().map(claudeResultOf).find(Boolean);
    expect(result).toEqual({ text: expect.stringMatching(/^\[redacted result: \d+ chars\]$/), isError: false });
    expect(JSON.stringify(normalize())).not.toContain('redacted result');
  });
});

describe('auth status parsing keeps readiness and method only', () => {
  it('claude: subscription, api key, logged out', () => {
    expect(parseClaudeAuthStatus('{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"pro","email":"x@y.z"}', 0)).toEqual({ authenticated: 'ready', authMethod: 'subscription' });
    expect(parseClaudeAuthStatus('{"loggedIn":true,"authMethod":"api_key","apiKeySource":"/login managed key"}', 0)).toEqual({ authenticated: 'ready', authMethod: 'api_key' });
    expect(parseClaudeAuthStatus('{"loggedIn":false}', 1)).toEqual({ authenticated: 'missing', authMethod: 'unknown' });
    expect(parseClaudeAuthStatus('{\n  "loggedIn": true,\n  "authMethod": "claude.ai"\n}\n', 0)).toEqual({ authenticated: 'ready', authMethod: 'subscription' });
    expect(parseClaudeAuthStatus('garbage', 0)).toEqual({ authenticated: 'unknown', authMethod: 'unknown' });
  });
  it('codex: api key vs ChatGPT vs logged out', () => {
    expect(parseCodexLoginStatus('Logged in using an API key - sk-proj-***abcd', 0)).toEqual({ authenticated: 'ready', authMethod: 'api_key' });
    expect(parseCodexLoginStatus('Logged in using ChatGPT', 0)).toEqual({ authenticated: 'ready', authMethod: 'subscription' });
    expect(parseCodexLoginStatus('Not logged in', 1)).toEqual({ authenticated: 'missing', authMethod: 'unknown' });
  });
});

describe('gemini settings parsing keeps the sign-in type only', () => {
  it('maps Google login, API key and unknown', () => {
    expect(parseGeminiSettings('{"security":{"auth":{"selectedType":"oauth-personal"}}}')).toEqual({ authenticated: 'ready', authMethod: 'subscription' });
    expect(parseGeminiSettings('{"selectedAuthType":"gemini-api-key"}')).toEqual({ authenticated: 'unknown', authMethod: 'api_key' });
    expect(parseGeminiSettings('not json')).toEqual({ authenticated: 'unknown', authMethod: 'unknown' });
  });
});
