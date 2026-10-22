import { and, eq } from 'drizzle-orm';
import { RunEventInputSchema, type RunEvent, type RunEventInput } from '@chaosmos/contracts';
import { outbox, runEvents, runs, stepRuns, type Db } from '@chaosmos/db';
import { applyEvent, bindRoles, BUILTIN_WORKFLOWS, type RunProjection } from '@chaosmos/orchestration';
import { checkIngestPolicy } from '@chaosmos/policy';
import { AppError } from '../util';
import { rowToEvent } from './mappers';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;

export interface IngestOptions {
  realExecutionEnabled: boolean;
  now?: () => Date;
}

export interface IngestResult {
  event: RunEvent;
  cursor: number;
  duplicate: boolean;
}

/**
 * Append events to the ledger inside the caller's transaction:
 *   dedupe by id → policy → lock run → assign next sequence → project →
 *   insert event + outbox row → update run/step projections.
 * Either everything commits or nothing does (ADR-0001).
 */
export async function ingestEventsTx(tx: DbOrTx, inputs: readonly RunEventInput[], opts: IngestOptions): Promise<IngestResult[]> {
  const now = opts.now ?? (() => new Date());
  const results: IngestResult[] = [];
  for (const raw of inputs) {
    const parsed = RunEventInputSchema.safeParse(raw);
    if (!parsed.success) throw new AppError('invalid_event', 'Event failed schema validation', 422, parsed.error.issues);
    const input = parsed.data;
    const rejection = checkIngestPolicy(input, opts);
    if (rejection) throw new AppError(rejection.code, rejection.message, 422);

    const [dupe] = await tx.select().from(runEvents).where(eq(runEvents.id, input.id)).limit(1);
    if (dupe) {
      if (dupe.runId !== input.runId) throw new AppError('event_id_conflict', `Event id ${input.id} already used by another run`, 409);
      results.push({ event: rowToEvent(dupe), cursor: dupe.cursor, duplicate: true });
      continue;
    }

    const [run] = await tx.select().from(runs).where(eq(runs.id, input.runId)).for('update').limit(1);
    if (!run) throw new AppError('unknown_run', `Run ${input.runId} does not exist`, 404);
    if (run.simulated !== input.simulated) {
      throw new AppError('simulation_mismatch', `Run ${run.id} is ${run.simulated ? 'simulated' : 'live'}; event simulated=${input.simulated}`, 422);
    }

    const sequence = run.lastSequence + 1;
    const event: RunEvent = { ...input, sequence, ingestedAt: now().toISOString() };
    const roles = (run.config as { roles?: Record<string, never> }).roles ?? {};
    const base = BUILTIN_WORKFLOWS[run.workflowId];
    const def = base ? bindRoles(base, roles) : undefined;
    const projection = applyEvent(run.projection as RunProjection, event, def);

    const [stored] = await tx
      .insert(runEvents)
      .values({
        id: event.id,
        runId: event.runId,
        stepRunId: event.stepRunId,
        hostId: event.hostId,
        sessionId: event.sessionId,
        provider: event.provider,
        type: event.type,
        sequence: event.sequence,
        occurredAt: event.occurredAt,
        ingestedAt: event.ingestedAt,
        source: event.source,
        correlationId: event.correlationId,
        simulated: event.simulated,
        payload: event.payload,
      })
      .returning({ cursor: runEvents.cursor });
    if (!stored) throw new AppError('ingest_failed', 'Event insert returned no row', 500);
    await tx.insert(outbox).values({ eventId: event.id, eventCursor: stored.cursor });

    await tx
      .update(runs)
      .set({
        status: projection.status,
        projection,
        lastSequence: sequence,
        startedAt: projection.startedAt ?? null,
        endedAt: projection.endedAt ?? null,
        hostId: projection.hostId ?? run.hostId,
      })
      .where(eq(runs.id, run.id));

    for (const step of Object.values(projection.steps)) {
      if (step.lastSequence !== sequence && event.type !== 'host.disconnected' && !event.type.startsWith('run.')) continue;
      const values = {
        id: step.stepRunId,
        runId: run.id,
        stepKey: step.stepKey,
        label: step.label,
        stage: step.stage,
        provider: step.provider ?? null,
        hostId: step.hostId ?? null,
        status: step.status,
        attempt: step.attempt,
        worktree: step.worktree ?? null,
        startedAt: step.startedAt ?? null,
        endedAt: step.endedAt ?? null,
        lastEventSequence: step.lastSequence,
      };
      const [existing] = await tx
        .select({ id: stepRuns.id })
        .from(stepRuns)
        .where(and(eq(stepRuns.runId, run.id), eq(stepRuns.stepKey, step.stepKey)))
        .limit(1);
      if (existing) await tx.update(stepRuns).set(values).where(eq(stepRuns.id, existing.id));
      else await tx.insert(stepRuns).values(values);
    }

    results.push({ event, cursor: stored.cursor, duplicate: false });
  }
  return results;
}

export async function ingestEvents(db: Db, inputs: readonly RunEventInput[], opts: IngestOptions): Promise<IngestResult[]> {
  return db.transaction((tx) => ingestEventsTx(tx, inputs, opts));
}
