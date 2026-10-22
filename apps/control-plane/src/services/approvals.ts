import { and, asc, desc, eq, isNull, lte, sql } from 'drizzle-orm';
import type { Approval, ApprovalDecisionInput, RiskLevel, RunEventInput } from '@chaosmos/contracts';
import { approvalGrants, approvals, type Db } from '@chaosmos/db';
import {
  evaluateDecision,
  hashOperation,
  issueGrant,
  POLICY_VERSION,
  verifyGrant,
  type Grant,
  type OperationDescriptor,
} from '@chaosmos/policy';
import { AppError, newId } from '../util';
import { audit } from './audit';
import { ingestEventsTx, type DbOrTx, type IngestOptions } from './ingest';
import { rowToApproval } from './mappers';

export interface ApprovalRequest {
  runId: string;
  stepRunId: string;
  stepKey: string;
  hostId?: string;
  descriptor: OperationDescriptor;
  riskLevel: RiskLevel;
  requestedBy: string;
  ttlMs: number;
  simulated: boolean;
  eventId: string;
  correlationId?: string;
  rationale: string;
  at?: Date;
}

export type DecisionListener = (approval: Approval, grant: Grant | null) => void;

export class ApprovalService {
  private readonly listeners = new Set<DecisionListener>();

  constructor(
    private readonly db: Db,
    private readonly ingestOpts: IngestOptions,
    private readonly onCommitted: () => void,
  ) {}

  onDecision(listener: DecisionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Persist the approval and its approval.requested event atomically. */
  async request(req: ApprovalRequest, tx?: DbOrTx): Promise<Approval> {
    const at = req.at ?? new Date();
    const id = `apr_${req.eventId.replace(/^evt_/, '')}`;
    const argumentsHash = hashOperation(req.descriptor);
    const work = async (t: DbOrTx) => {
      const [existing] = await t.select().from(approvals).where(eq(approvals.id, id)).limit(1);
      if (existing) return rowToApproval(existing);
      const [row] = await t
        .insert(approvals)
        .values({
          id,
          runId: req.runId,
          stepRunId: req.stepRunId,
          hostId: req.hostId,
          operation: req.descriptor.operation,
          argumentsHash,
          resource: req.descriptor.resource,
          riskLevel: req.riskLevel,
          requestedBy: req.requestedBy,
          requestedAt: at.toISOString(),
          expiresAt: new Date(at.getTime() + req.ttlMs).toISOString(),
          policyVersion: POLICY_VERSION,
          status: 'pending',
          simulated: req.simulated,
          detail: { arguments: req.descriptor.arguments, descriptor: req.descriptor, rationale: req.rationale, stepKey: req.stepKey },
        })
        .returning();
      const event: RunEventInput = {
        id: req.eventId,
        runId: req.runId,
        stepRunId: req.stepRunId,
        hostId: req.hostId,
        type: 'approval.requested',
        occurredAt: at.toISOString(),
        source: req.simulated ? 'demo' : 'scheduler',
        correlationId: req.correlationId,
        simulated: req.simulated,
        payload: { approvalId: id, operation: req.descriptor.operation, risk: req.riskLevel, stepKey: req.stepKey, resource: req.descriptor.resource },
      };
      await ingestEventsTx(t, [event], this.ingestOpts);
      return rowToApproval(row!);
    };
    const result = tx ? await work(tx) : await this.db.transaction(work);
    if (!tx) this.onCommitted();
    return result;
  }

  async list(status?: Approval['status']): Promise<Approval[]> {
    const q = this.db.select().from(approvals);
    const rows = status
      ? await q.where(eq(approvals.status, status)).orderBy(asc(approvals.requestedAt))
      : await q.orderBy(desc(approvals.requestedAt)).limit(200);
    return rows.map(rowToApproval);
  }

  async get(id: string): Promise<Approval | null> {
    const [row] = await this.db.select().from(approvals).where(eq(approvals.id, id)).limit(1);
    return row ? rowToApproval(row) : null;
  }

  /**
   * Owner decision. Validated server-side (status, TTL, exact argumentsHash,
   * no self-approval); a grant is single-use and scoped to the operation.
   */
  async decide(id: string, input: ApprovalDecisionInput, principal: string, opts: { at?: Date; tx?: DbOrTx } = {}): Promise<{ approval: Approval; grant: Grant | null }> {
    const at = opts.at ?? new Date();
    const work = async (t: DbOrTx) => {
      const [row] = await t.select().from(approvals).where(eq(approvals.id, id)).for('update').limit(1);
      if (!row) throw new AppError('not_found', `Approval ${id} not found`, 404);
      const approval = rowToApproval(row);
      const verdict = evaluateDecision(approval, input, principal, at);
      if (!verdict.ok) return { rejected: verdict.reason } as const;
      const granted = input.decision === 'approve_once';
      const [updated] = await t
        .update(approvals)
        .set({ status: granted ? 'granted' : 'denied', decidedBy: principal, decidedAt: at.toISOString(), reason: input.reason ?? null })
        .where(and(eq(approvals.id, id), eq(approvals.status, 'pending')))
        .returning();
      if (!updated) throw new AppError('not_pending', 'Approval was decided concurrently', 409);
      let grant: Grant | null = null;
      if (granted) {
        // The grant is scoped to the step/host that will perform the operation,
        // taken from the exact descriptor the approver was shown.
        const descriptor = approval.detail.descriptor as OperationDescriptor | undefined;
        grant = issueGrant({ ...approval, stepRunId: descriptor?.stepRunId ?? approval.stepRunId, hostId: descriptor?.hostId ?? approval.hostId }, principal, at);
        await t.insert(approvalGrants).values({ ...grant, stepRunId: grant.stepRunId ?? null, hostId: grant.hostId ?? null });
      }
      await ingestEventsTx(
        t,
        [
          {
            id: `evt_${id}_decision`,
            runId: approval.runId,
            stepRunId: approval.stepRunId,
            hostId: approval.hostId,
            type: granted ? 'approval.granted' : 'approval.denied',
            occurredAt: at.toISOString(),
            source: 'user',
            simulated: approval.simulated,
            payload: { approvalId: id, decidedBy: principal, reason: input.reason, stepKey: approval.detail.stepKey, grantId: grant?.id },
          },
        ],
        this.ingestOpts,
      );
      await audit(t, { principal, action: 'approval.decide', target: id, outcome: 'allowed', detail: { decision: input.decision, grantId: grant?.id, operation: approval.operation }, at: at.toISOString() });
      return { approval: rowToApproval(updated), grant };
    };
    const result = opts.tx ? await work(opts.tx) : await this.db.transaction(work);
    if ('rejected' in result && result.rejected) {
      const reason: string = result.rejected;
      // Recorded outside the (empty) transaction so the denial survives.
      await audit(opts.tx ?? this.db, { principal, action: 'approval.decide', target: id, outcome: 'denied', detail: { reason, decision: input.decision } });
      throw new AppError(reason, decisionMessage(reason), reason === 'not_pending' ? 409 : 422);
    }
    if (!('approval' in result) || !result.approval) throw new AppError('internal', 'Decision produced no result', 500);
    if (!opts.tx) {
      this.onCommitted();
      for (const l of this.listeners) l(result.approval, result.grant);
    }
    return result;
  }

  /**
   * Host-side enforcement: verify the grant against the operation about to run
   * and burn it atomically. A second call with the same grant fails.
   */
  async consumeGrant(approvalId: string, attempted: OperationDescriptor, principal: string, tx?: DbOrTx, now: Date = new Date()): Promise<{ ok: true; grantId: string } | { ok: false; reason: string }> {
    const t = tx ?? this.db;
    const [row] = await t.select().from(approvalGrants).where(eq(approvalGrants.approvalId, approvalId)).limit(1);
    if (!row) {
      await audit(t, { principal, action: 'grant.consume', target: approvalId, outcome: 'denied', detail: { reason: 'no_grant' } });
      return { ok: false, reason: 'no_grant' };
    }
    const grant: Grant = { ...row, stepRunId: row.stepRunId ?? undefined, hostId: row.hostId ?? undefined, usedAt: row.usedAt ?? undefined };
    const check = verifyGrant(grant, attempted, now);
    if (!check.ok) {
      await audit(t, { principal, action: 'grant.consume', target: grant.id, outcome: 'denied', detail: { reason: check.reason } });
      return { ok: false, reason: check.reason };
    }
    const burned = await t
      .update(approvalGrants)
      .set({ usedAt: now.toISOString() })
      .where(and(eq(approvalGrants.id, grant.id), isNull(approvalGrants.usedAt)))
      .returning({ id: approvalGrants.id });
    if (burned.length === 0) {
      await audit(t, { principal, action: 'grant.consume', target: grant.id, outcome: 'denied', detail: { reason: 'already_used' } });
      return { ok: false, reason: 'already_used' };
    }
    await audit(t, { principal, action: 'grant.consume', target: grant.id, outcome: 'allowed', detail: { operation: attempted.operation } });
    return { ok: true, grantId: grant.id };
  }

  /** TTL sweep: pending approvals past expiry become expired (never granted). */
  async expireDue(now = new Date()): Promise<Approval[]> {
    const due = await this.db
      .select()
      .from(approvals)
      .where(and(eq(approvals.status, 'pending'), lte(approvals.expiresAt, now.toISOString())));
    const expired: Approval[] = [];
    for (const row of due) {
      const result = await this.db.transaction(async (t) => {
        const [updated] = await t
          .update(approvals)
          .set({ status: 'expired', decidedAt: now.toISOString(), decidedBy: 'system:ttl' })
          .where(and(eq(approvals.id, row.id), eq(approvals.status, 'pending')))
          .returning();
        if (!updated) return null;
        await ingestEventsTx(
          t,
          [
            {
              id: `evt_${row.id}_expired`,
              runId: row.runId,
              stepRunId: row.stepRunId ?? undefined,
              type: 'approval.expired',
              occurredAt: now.toISOString(),
              source: 'scheduler',
              simulated: row.simulated,
              payload: { approvalId: row.id, stepKey: (row.detail as Record<string, unknown>).stepKey },
            },
          ],
          this.ingestOpts,
        );
        await audit(t, { principal: 'system:ttl', action: 'approval.expire', target: row.id, outcome: 'allowed' });
        return rowToApproval(updated);
      });
      if (result) {
        expired.push(result);
        for (const l of this.listeners) l(result, null);
      }
    }
    if (expired.length) this.onCommitted();
    return expired;
  }
}

function decisionMessage(reason: string): string {
  switch (reason) {
    case 'not_pending':
      return 'This approval has already been decided or expired';
    case 'expired':
      return 'This approval expired; the run must request a fresh approval';
    case 'hash_mismatch':
      return 'The operation changed since it was displayed; reload and review again';
    case 'self_approval':
      return 'A requester or agent cannot approve its own request';
    case 'forbidden_operation':
      return 'This operation can never be approved in v1';
    default:
      return 'Decision rejected by policy';
  }
}
