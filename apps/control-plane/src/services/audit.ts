import { auditLog } from '@chaosmos/db';
import { newId } from '../util';
import type { DbOrTx } from './ingest';

export async function audit(
  db: DbOrTx,
  entry: { principal: string; action: string; target: string; outcome: 'allowed' | 'denied' | 'error'; detail?: Record<string, unknown>; at?: string },
): Promise<void> {
  await db.insert(auditLog).values({
    id: newId('aud'),
    principal: entry.principal,
    action: entry.action,
    target: entry.target,
    outcome: entry.outcome,
    detail: entry.detail ?? {},
    ...(entry.at ? { occurredAt: entry.at } : {}),
  });
}
