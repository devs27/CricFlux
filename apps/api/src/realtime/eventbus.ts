import type { Redis } from 'ioredis';
import type { ServerEvent } from '@cricflux/shared';
import { newRedisConnection, getRedis } from '../core/redis';
import { logger } from '../core/logger';

export const CHANNEL = 'cricflux:events';
type Handler = (event: ServerEvent) => void;

/**
 * Fan-out abstraction. With Redis every instance (including the publisher) receives events through
 * pub/sub so all WebSocket gateways deliver the same stream. Without Redis it dispatches in-process.
 */
class EventBus {
  private handlers = new Set<Handler>();
  private sub: Redis | null = null;
  private started = false;

  async start() {
    if (this.started) return;
    this.started = true;
    this.sub = newRedisConnection();
    if (this.sub) {
      this.sub.on('message', (_ch: string, msg: string) => {
        try {
          this.dispatch(JSON.parse(msg) as ServerEvent);
        } catch (e) {
          logger.warn({ err: (e as Error).message }, 'bad bus message');
        }
      });
      await this.sub.subscribe(CHANNEL);
    }
  }

  async stop() {
    this.started = false;
    if (this.sub) await this.sub.quit().catch(() => undefined);
    this.sub = null;
  }

  subscribe(h: Handler): () => void {
    this.handlers.add(h);
    return () => this.handlers.delete(h);
  }

  get redisEnabled() {
    return !!this.sub;
  }

  async publish(event: ServerEvent): Promise<void> {
    const r = getRedis();
    if (r && this.sub) {
      await r.publish(CHANNEL, JSON.stringify(event));
      return;
    }
    this.dispatch(event);
  }

  private dispatch(event: ServerEvent) {
    for (const h of this.handlers) {
      try {
        h(event);
      } catch (e) {
        logger.error({ err: (e as Error).message }, 'bus handler failed');
      }
    }
  }
}

export const bus = new EventBus();
