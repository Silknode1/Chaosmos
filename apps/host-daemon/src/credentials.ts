import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Host credential issued at enrollment. Stored owner-readable only (0600) and
 * never printed — callers get a redacted summary for display.
 */
export const StoredCredentialSchema = z.object({
  hostId: z.string().min(1),
  credential: z.string().min(16),
  apiUrl: z.string().url(),
  enrolledAt: z.string(),
});
export type StoredCredential = z.infer<typeof StoredCredentialSchema>;

export function credentialPath(stateDir: string): string {
  return path.join(stateDir, 'credential.json');
}

export function saveCredential(stateDir: string, cred: StoredCredential): string {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const file = credentialPath(stateDir);
  writeFileSync(file, `${JSON.stringify(StoredCredentialSchema.parse(cred), null, 2)}\n`, { mode: 0o600 });
  // writeFileSync's mode only applies on create; enforce on overwrite too.
  chmodSync(file, 0o600);
  return file;
}

export function loadCredential(stateDir: string): StoredCredential | undefined {
  const file = credentialPath(stateDir);
  if (!existsSync(file)) return undefined;
  return StoredCredentialSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export function describeCredential(cred: StoredCredential): string {
  return `host ${cred.hostId} @ ${cred.apiUrl} (enrolled ${cred.enrolledAt}, credential ••••${cred.credential.slice(-4)})`;
}
