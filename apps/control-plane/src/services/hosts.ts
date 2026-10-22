import { randomBytes } from 'node:crypto';
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import { AdapterCapabilitiesSchema, type Host, type HostEnrollInput, type HeartbeatInput } from '@chaosmos/contracts';
import { enrollmentTickets, hosts, projects, type Db } from '@chaosmos/db';
import { AppError, newId, safeEqual, sha256 } from '../util';
import { audit } from './audit';
import { rowToHost } from './mappers';

export const ENROLLMENT_TTL_MS = 15 * 60_000;

/**
 * Worker enrollment + heartbeat (ARCHITECTURE.md §Worker transport).
 * Tickets are one-time and short-lived; the issued credential is stored only
 * as a hash; heartbeats carry capabilities but never provider credentials.
 */
export class HostService {
  constructor(private readonly db: Db) {}

  async list(): Promise<Host[]> {
    const rows = await this.db.select().from(hosts).orderBy(asc(hosts.simulated), asc(hosts.name));
    const now = Date.now();
    return rows.map((r) => rowToHost(r, now));
  }

  async createTicket(principal: string): Promise<{ ticket: string; expiresAt: string }> {
    const ticket = `cht_${randomBytes(24).toString('base64url')}`;
    const expiresAt = new Date(Date.now() + ENROLLMENT_TTL_MS).toISOString();
    await this.db.insert(enrollmentTickets).values({ id: newId('tkt'), tokenHash: sha256(ticket), expiresAt });
    await audit(this.db, { principal, action: 'host.ticket.create', target: 'enrollment', outcome: 'allowed', detail: { expiresAt } });
    return { ticket, expiresAt };
  }

  async enroll(input: HostEnrollInput): Promise<{ hostId: string; credential: string }> {
    const tokenHash = sha256(input.ticket);
    const result = await this.db.transaction(async (t) => {
      const [ticket] = await t
        .update(enrollmentTickets)
        .set({ usedAt: new Date().toISOString() })
        .where(and(eq(enrollmentTickets.tokenHash, tokenHash), isNull(enrollmentTickets.usedAt), gt(enrollmentTickets.expiresAt, new Date().toISOString())))
        .returning();
      if (!ticket) return null;
      const hostId = newId('host');
      const credential = `chc_${randomBytes(32).toString('base64url')}`;
      await t.insert(hosts).values({
        id: hostId,
        name: input.name,
        kind: input.kind,
        os: input.os,
        arch: input.arch,
        simulated: false,
        credentialHash: sha256(credential),
        enrolledAt: new Date().toISOString(),
        daemonVersion: input.daemonVersion,
      });
      await t.update(enrollmentTickets).set({ usedByHostId: hostId }).where(eq(enrollmentTickets.id, ticket.id));
      await audit(t, { principal: `host:${hostId}`, action: 'host.enroll', target: hostId, outcome: 'allowed', detail: { name: input.name, os: input.os } });
      return { hostId, credential };
    });
    if (!result) {
      await audit(this.db, { principal: 'anonymous', action: 'host.enroll', target: input.name, outcome: 'denied', detail: { reason: 'invalid_or_used_ticket' } });
      throw new AppError('invalid_ticket', 'Enrollment ticket is invalid, expired or already used', 401);
    }
    return result;
  }

  /** Returns the host id when the bearer credential matches a non-revoked host. */
  async authenticate(hostId: string, credential: string): Promise<boolean> {
    const [row] = await this.db.select().from(hosts).where(eq(hosts.id, hostId)).limit(1);
    if (!row || row.revokedAt || !row.credentialHash) return false;
    return safeEqual(row.credentialHash, sha256(credential));
  }

  async heartbeat(hostId: string, input: HeartbeatInput): Promise<Host> {
    const adapters = input.adapters
      .map((a) => AdapterCapabilitiesSchema.safeParse(a))
      .filter((r) => r.success)
      .map((r) => r.data!);
    const [row] = await this.db
      .update(hosts)
      .set({
        lastHeartbeatAt: new Date().toISOString(),
        daemonVersion: input.daemonVersion,
        resources: input.resources,
        runningSteps: input.runningSteps,
        adapters,
        executionEnabled: input.executionEnabled,
        projects: input.projects,
      })
      .where(and(eq(hosts.id, hostId), isNull(hosts.revokedAt)))
      .returning();
    if (!row) throw new AppError('host_revoked', 'Host is revoked or unknown', 403);
    await this.syncProjects(hostId, input.projects);
    return rowToHost(row);
  }

  /**
   * The host's own policy file is the allowlist; the control plane mirrors ids
   * and labels so missions can target them. Simulated fixture ids are never
   * taken over by a real host.
   */
  private async syncProjects(hostId: string, reported: HeartbeatInput['projects']): Promise<void> {
    for (const p of reported) {
      const [existing] = await this.db.select().from(projects).where(eq(projects.id, p.id)).limit(1);
      if (existing?.simulated) continue;
      if (!existing) {
        await this.db.insert(projects).values({ id: p.id, name: p.name, repoRoot: p.remote ?? null, sensitivity: 'internal', localOnly: true, allowedHosts: [hostId], simulated: false }).onConflictDoNothing();
        await audit(this.db, { principal: `host:${hostId}`, action: 'project.allowlisted', target: p.id, outcome: 'allowed', detail: { name: p.name, remote: p.remote } });
      } else if (!existing.allowedHosts.includes(hostId) || existing.name !== p.name || (existing.repoRoot ?? undefined) !== p.remote) {
        await this.db.update(projects).set({ name: p.name, repoRoot: p.remote ?? null, allowedHosts: [...new Set([...existing.allowedHosts, hostId])] }).where(eq(projects.id, p.id));
      }
    }
  }

  async revoke(hostId: string, principal: string): Promise<Host> {
    const [row] = await this.db
      .update(hosts)
      .set({ revokedAt: new Date().toISOString(), credentialHash: null })
      .where(and(eq(hosts.id, hostId), eq(hosts.simulated, false)))
      .returning();
    if (!row) throw new AppError('not_found', 'Host not found or is a simulated fixture', 404);
    await audit(this.db, { principal, action: 'host.revoke', target: hostId, outcome: 'allowed' });
    return rowToHost(row);
  }
}
