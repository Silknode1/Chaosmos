import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseArgs } from './args';
import { credentialPath, describeCredential, loadCredential, saveCredential } from './credentials';
import { sendHeartbeat } from './heartbeat';

const CRED = { hostId: 'host_test_1', credential: 'cred_0123456789abcdef0123', apiUrl: 'http://127.0.0.1:4000', enrolledAt: '2026-10-21T12:00:00.000Z' };

describe('credentials', () => {
  it('writes the credential file owner-only (0600) and round-trips it', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chaosmos-daemon-'));
    const stateDir = path.join(dir, 'state');
    const file = saveCredential(stateDir, CRED);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(loadCredential(stateDir)).toEqual(CRED);
  });

  it('re-applies 0600 when overwriting a file with looser permissions', () => {
    const stateDir = mkdtempSync(path.join(os.tmpdir(), 'chaosmos-daemon-'));
    writeFileSync(credentialPath(stateDir), '{}', { mode: 0o644 });
    saveCredential(stateDir, CRED);
    expect(statSync(credentialPath(stateDir)).mode & 0o777).toBe(0o600);
  });

  it('never includes the full credential in its description', () => {
    expect(describeCredential(CRED)).not.toContain(CRED.credential);
    expect(describeCredential(CRED)).toContain('••••0123');
  });

  it('returns undefined when not enrolled', () => {
    expect(loadCredential(mkdtempSync(path.join(os.tmpdir(), 'chaosmos-daemon-')))).toBeUndefined();
  });
});

describe('parseArgs', () => {
  it('parses subcommands and flags', () => {
    expect(parseArgs(['probe'])).toEqual({ cmd: 'probe', json: false });
    expect(parseArgs(['probe', '--json'])).toEqual({ cmd: 'probe', json: true });
    expect(parseArgs(['enroll', '--ticket', 'abc', '--name', 'my-mac'])).toEqual({ cmd: 'enroll', ticket: 'abc', name: 'my-mac' });
    expect(parseArgs(['enroll', '--ticket=xyz'])).toEqual({ cmd: 'enroll', ticket: 'xyz' });
    expect(parseArgs(['run'])).toEqual({ cmd: 'run', execute: false });
    expect(parseArgs(['run', '--execute'])).toEqual({ cmd: 'run', execute: true });
    expect(parseArgs([])).toEqual({ cmd: 'help' });
  });

  it('reports usage errors', () => {
    expect(parseArgs(['enroll'])).toMatchObject({ cmd: 'help', error: expect.stringContaining('--ticket') });
    expect(parseArgs(['enroll', '--ticket', '--name', 'x'])).toMatchObject({ cmd: 'help' });
    expect(parseArgs(['bogus'])).toMatchObject({ cmd: 'help', error: expect.stringContaining('bogus') });
  });
});

describe('sendHeartbeat', () => {
  it('sends a bearer credential and classifies 401/403 as auth failures', async () => {
    let seenAuth = '';
    const fake = (async (_url: string, init?: RequestInit) => {
      seenAuth = new Headers(init?.headers).get('authorization') ?? '';
      return new Response(JSON.stringify({ error: { message: 'revoked' } }), { status: 403 });
    }) as unknown as typeof fetch;
    const res = await sendHeartbeat('http://x', 'host_1', 'secret_credential_value', [], fake);
    expect(seenAuth).toBe('Bearer secret_credential_value');
    expect(res).toEqual({ kind: 'auth', httpStatus: 403, message: 'revoked' });
  });

  it('returns ok with status, and error on network failure', async () => {
    const ok = (async () => new Response(JSON.stringify({ ok: true, status: 'online' }), { status: 200 })) as unknown as typeof fetch;
    expect(await sendHeartbeat('http://x', 'h', 'c'.repeat(20), [], ok)).toEqual({ kind: 'ok', status: 'online', cancelJobs: [], revokedJobs: [] });
    const down = (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    expect(await sendHeartbeat('http://x', 'h', 'c'.repeat(20), [], down)).toEqual({ kind: 'error', message: 'ECONNREFUSED' });
  });
});
