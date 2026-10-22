import { describe, expect, it } from 'vitest';
import { REDACTED, redact, redactString } from './redact';

describe('redact', () => {
  it.each([
    ['sk-ant-api03-abcdefghijklmnop'],
    ['sk-proj-ABCDEFGHIJKLMNOPQRSTUV'],
    ['xai-ABCDEFGHIJKLMNOPQRSTUVWX'],
    ['ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345'],
    ['github_pat_11ABCDEFGHIJKLMNOPQRSTUV'],
    ['AKIAABCDEFGHIJKLMNOP'],
  ])('masks %s inside free text', (secret) => {
    const out = redactString(`config value ${secret} end`);
    expect(out).not.toContain(secret);
    expect(out).toContain(REDACTED);
    expect(out.startsWith('config value ')).toBe(true);
  });

  it('keeps the Bearer scheme but masks the token', () => {
    expect(redactString('Authorization: Bearer abc.def-ghi_jkl')).toBe(`Authorization: Bearer ${REDACTED}`);
  });

  it('masks private key blocks', () => {
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----';
    expect(redactString(`key: ${pem}`)).toBe(`key: ${REDACTED}`);
  });

  it('recursively masks key-like fields holding opaque values', () => {
    const out = redact({
      tool: 'Read',
      nested: { apiKey: 'abcdef0123456789abcdef0123456789', count: 3, note: 'ok' },
      list: [{ session_token: 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz' }],
      authenticated: 'unknown',
    });
    expect(out.tool).toBe('Read');
    expect(out.nested.apiKey).toBe(REDACTED);
    expect(out.nested.count).toBe(3);
    expect(out.nested.note).toBe('ok');
    expect(out.list[0]?.session_token).toBe(REDACTED);
    expect(out.authenticated).toBe('unknown');
  });

  it('leaves ordinary values untouched', () => {
    expect(redact({ externalType: 'system/init', model: 'claude-opus-5-5', toolUseId: 'toolu_01' })).toEqual({
      externalType: 'system/init',
      model: 'claude-opus-5-5',
      toolUseId: 'toolu_01',
    });
  });
});
