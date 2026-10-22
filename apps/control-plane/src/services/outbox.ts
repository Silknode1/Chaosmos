import { asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { outbox, runEvents, type Db } from '@chaosmos/db';
import type { EventBus } from './bus';
import { rowToEvent } from './mappers';

/**
 * Transactional outbox dispatcher. Events become visible to subscribers only
 * after their transaction commits; delivery is at-least-once and clients
 * dedupe on the global cursor.
 */
export class OutboxDispatcher {
  private draining = false;
  private again = false;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: Db,
    private readonly bus: EventBus,
  ) {}

  start(sweepMs = 1000): void {
    this.timer = setInterval(() => this.kick(), sweepMs);
    this.timer.unref();
    this.kick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  kick(): void {
    if (this.draining) {
      this.again = true;
      return;
    }
    this.draining = true;
    void this.drain()
      .catch((err) => console.error('[outbox] drain failed', err))
      .finally(() => {
        this.draining = false;
        if (this.again) {
          this.again = false;
          this.kick();
        }
      });
  }

  async drain(): Promise<number> {
    let delivered = 0;
    for (;;) {
      const rows = await this.db
        .select({ outboxId: outbox.id, event: runEvents })
        .from(outbox)
        .innerJoin(runEvents, eq(runEvents.id, outbox.eventId))
        .where(isNull(outbox.deliveredAt))
        .orderBy(asc(outbox.id))
        .limit(200);
      if (rows.length === 0) return delivered;
      for (const r of rows) this.bus.publish({ cursor: r.event.cursor, event: rowToEvent(r.event) });
      await this.db
        .update(outbox)
        .set({ deliveredAt: sql`now()`, attempts: sql`${outbox.attempts} + 1` })
        .where(inArray(outbox.id, rows.map((r) => r.outboxId)));
      delivered += rows.length;
    }
  }
}
