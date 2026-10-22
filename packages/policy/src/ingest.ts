import type { RunEventInput } from '@chaosmos/contracts';

/**
 * Ingest-time policy: rules every event must satisfy regardless of producer.
 * Keeps simulated data from ever masquerading as live telemetry.
 */
export type IngestRejection = { code: string; message: string };

export function checkIngestPolicy(event: RunEventInput, opts: { realExecutionEnabled: boolean }): IngestRejection | null {
  if (event.source === 'demo' && !event.simulated) {
    return { code: 'demo_must_be_simulated', message: 'Events from the demo source must be marked simulated' };
  }
  if (event.type === 'cost.observed' && event.simulated && event.payload.provenance === 'billed') {
    return { code: 'simulated_cost_cannot_be_billed', message: 'Simulated cost observations may only be estimated or unknown' };
  }
  if (event.type === 'cost.observed' && event.payload.provenance === 'billed' && typeof event.payload.amount !== 'number') {
    return { code: 'billed_requires_amount', message: 'A billed observation must carry a numeric amount' };
  }
  if (!event.simulated && !opts.realExecutionEnabled && (event.source === 'adapter' || event.source === 'runtime')) {
    return { code: 'real_execution_disabled', message: 'Live adapter/runtime events are rejected while ENABLE_REAL_EXECUTION=false' };
  }
  return null;
}
