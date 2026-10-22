import os from 'node:os';
import type { AdapterCapabilities, HeartbeatInput, HostEnrollInput } from '@chaosmos/contracts';
import { HeartbeatInputSchema, HostEnrollInputSchema } from '@chaosmos/contracts';
import { DAEMON_VERSION } from './config';

export type HeartbeatResult =
  | { kind: 'ok'; status?: string; cancelJobs: string[]; revokedJobs: string[] }
  | { kind: 'auth'; httpStatus: number; message: string }
  | { kind: 'error'; message: string };

export function localResources(): HeartbeatInput['resources'] {
  return { cpus: os.cpus().length, memoryBytes: os.totalmem(), loadAvg1m: os.loadavg()[0] ?? 0 };
}

export async function sendHeartbeat(
  apiUrl: string,
  hostId: string,
  credential: string,
  adapters: AdapterCapabilities[],
  fetchImpl: typeof fetch = fetch,
  extra: Pick<HeartbeatInput, 'executionEnabled' | 'projects' | 'runningSteps'> = { executionEnabled: false, projects: [], runningSteps: [] },
): Promise<HeartbeatResult> {
  const body: HeartbeatInput = HeartbeatInputSchema.parse({ daemonVersion: DAEMON_VERSION, resources: localResources(), adapters, ...extra });
  try {
    const res = await fetchImpl(`${apiUrl}/api/v1/hosts/${encodeURIComponent(hostId)}/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${credential}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401 || res.status === 403) {
      return { kind: 'auth', httpStatus: res.status, message: await errorMessage(res) };
    }
    if (!res.ok) return { kind: 'error', message: `HTTP ${res.status}: ${await errorMessage(res)}` };
    const json = (await res.json().catch(() => ({}))) as { status?: string; cancelJobs?: unknown; revokedJobs?: unknown };
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((j): j is string => typeof j === 'string') : []);
    return { kind: 'ok', status: json.status, cancelJobs: ids(json.cancelJobs), revokedJobs: ids(json.revokedJobs) };
  } catch (err) {
    return { kind: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}

export async function enroll(
  apiUrl: string,
  ticket: string,
  name: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<{ hostId: string; credential: string }> {
  const body: HostEnrollInput = HostEnrollInputSchema.parse({
    ticket,
    name: name ?? os.hostname().replace(/\.local$/, ''),
    kind: process.platform === 'darwin' ? 'mac' : 'linux',
    os: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    daemonVersion: DAEMON_VERSION,
  });
  const res = await fetchImpl(`${apiUrl}/api/v1/hosts/enroll`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status !== 201 && res.status !== 200) throw new Error(`Enrollment rejected (HTTP ${res.status}): ${await errorMessage(res)}`);
  const json = (await res.json()) as { hostId?: unknown; credential?: unknown };
  if (typeof json.hostId !== 'string' || typeof json.credential !== 'string') throw new Error('Enrollment response missing hostId/credential');
  return { hostId: json.hostId, credential: json.credential };
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { message?: string } };
    return j.error?.message ?? res.statusText;
  } catch {
    return res.statusText;
  }
}
