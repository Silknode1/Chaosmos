import { z } from 'zod';
import { ProviderIdSchema } from './providers';

/**
 * RunEvent v1 — normalized event envelope.
 * Mirrors schemas/run-event.schema.json; tests assert the two stay in agreement.
 */

export const EVENT_TYPES = [
  'run.created',
  'run.queued',
  'run.started',
  'run.cancel_requested',
  'run.succeeded',
  'run.failed',
  'run.cancelled',
  'step.ready',
  'step.leased',
  'step.started',
  'step.completed',
  'step.failed',
  'step.lost',
  'tool.started',
  'tool.completed',
  'tool.failed',
  'approval.requested',
  'approval.granted',
  'approval.denied',
  'approval.expired',
  'artifact.created',
  'test.completed',
  'host.connected',
  'host.disconnected',
  'session.output_available',
  'cost.observed',
] as const;

export const RunEventTypeSchema = z.enum(EVENT_TYPES);
export type RunEventType = z.infer<typeof RunEventTypeSchema>;

export const EVENT_SOURCES = ['adapter', 'runtime', 'scheduler', 'user', 'demo'] as const;
export const EventSourceSchema = z.enum(EVENT_SOURCES);
export type EventSource = z.infer<typeof EventSourceSchema>;

const IsoDateTime = z.string().datetime({ offset: true });

export const RunEventSchema = z
  .object({
    id: z.string().min(1),
    runId: z.string().min(1),
    stepRunId: z.string().optional(),
    hostId: z.string().optional(),
    sessionId: z.string().optional(),
    provider: ProviderIdSchema.optional(),
    type: RunEventTypeSchema,
    sequence: z.number().int().min(1),
    occurredAt: IsoDateTime,
    ingestedAt: IsoDateTime,
    source: EventSourceSchema,
    correlationId: z.string().optional(),
    simulated: z.boolean(),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();
export type RunEvent = z.infer<typeof RunEventSchema>;

/**
 * What a producer submits. The control plane assigns `sequence` and `ingestedAt`
 * inside the ingest transaction; `id` is producer-generated so retries dedupe.
 */
export const RunEventInputSchema = RunEventSchema.omit({ sequence: true, ingestedAt: true }).strict();
export type RunEventInput = z.infer<typeof RunEventInputSchema>;

/** Envelope pushed over SSE: the event plus the global ledger cursor. */
export const StreamEnvelopeSchema = z.object({
  cursor: z.number().int().nonnegative(),
  event: RunEventSchema,
});
export type StreamEnvelope = z.infer<typeof StreamEnvelopeSchema>;

/** Events that trigger a one-shot pulse on the routing map (DESIGN_SYSTEM §Routing semantics). */
export const PULSE_EVENT_TYPES: ReadonlySet<RunEventType> = new Set<RunEventType>([
  'step.started',
  'step.completed',
  'step.failed',
  'approval.requested',
  'approval.granted',
  'approval.denied',
  'run.succeeded',
  'run.failed',
]);
