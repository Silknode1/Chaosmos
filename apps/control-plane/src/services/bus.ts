import { EventEmitter } from 'node:events';
import type { StreamEnvelope } from '@chaosmos/contracts';

/**
 * In-process fan-out for committed events. Only the outbox dispatcher
 * publishes here, so subscribers never observe uncommitted state.
 */
export class EventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(500);
  }

  publish(envelope: StreamEnvelope): void {
    this.emitter.emit('event', envelope);
  }

  subscribe(listener: (envelope: StreamEnvelope) => void): () => void {
    this.emitter.on('event', listener);
    return () => this.emitter.off('event', listener);
  }

  get subscriberCount(): number {
    return this.emitter.listenerCount('event');
  }
}
