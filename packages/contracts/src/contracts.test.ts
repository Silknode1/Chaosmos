import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020Module from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { EVENT_TYPES, MissionInputSchema, RunEventInputSchema, RunEventSchema } from './index';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fixture = readFileSync(path.join(root, 'fixtures/demo-events.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Record<string, unknown>);
const jsonSchema = JSON.parse(readFileSync(path.join(root, 'schemas/run-event.schema.json'), 'utf8'));

describe('RunEvent contract', () => {
  // ajv ships CJS; normalize the default export across ESM interop modes.
  type AjvLike = { compile: (schema: unknown) => (data: unknown) => boolean };
  const unwrap = <T,>(m: unknown): T => ((m as { default?: T }).default ?? m) as T;
  const Ajv = unwrap<new (opts: object) => AjvLike>(Ajv2020Module);
  const ajv = new Ajv({ strict: false });
  unwrap<(a: AjvLike) => void>(addFormatsModule)(ajv);
  const validate = ajv.compile(jsonSchema);

  it('every fixture line validates against both Zod and the published JSON schema', () => {
    expect(fixture.length).toBe(16);
    for (const line of fixture) {
      expect(RunEventSchema.safeParse(line).success).toBe(true);
      expect(validate(line)).toBe(true);
    }
  });

  it('every known event type satisfies the JSON schema type pattern', () => {
    const pattern = new RegExp(jsonSchema.properties.type.pattern);
    for (const t of EVENT_TYPES) expect(pattern.test(t)).toBe(true);
  });

  it('rejects unknown fields, unknown types and non-positive sequences in both validators', () => {
    const base = fixture[0]!;
    for (const bad of [
      { ...base, extra: 1 },
      { ...base, sequence: 0 },
      { ...base, source: 'model' },
    ]) {
      expect(RunEventSchema.safeParse(bad).success).toBe(false);
      expect(validate(bad)).toBe(false);
    }
    expect(RunEventSchema.safeParse({ ...base, type: 'run.teleported' }).success).toBe(false);
  });

  it('input schema omits server-assigned fields', () => {
    const { sequence: _s, ingestedAt: _i, ...input } = fixture[0]!;
    expect(RunEventInputSchema.safeParse(input).success).toBe(true);
    expect(RunEventInputSchema.safeParse(fixture[0]).success).toBe(false);
  });
});

describe('MissionInput', () => {
  it('applies defaults and rejects too-short goals', () => {
    const ok = MissionInputSchema.parse({ goal: 'Fix the flaky cart test', projectId: 'p', executionMode: 'simulated' });
    expect(ok.roles).toEqual({ plan: 'claude', implement: 'codex', review: 'gemini' });
    expect(ok.scenario).toBe('nominal');
    expect(MissionInputSchema.safeParse({ goal: 'short', projectId: 'p', executionMode: 'simulated' }).success).toBe(false);
  });
});
