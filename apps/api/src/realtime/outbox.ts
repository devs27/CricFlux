import { prisma } from '@cricflux/database';
import type { ServerEvent } from '@cricflux/shared';
import { bus } from './eventbus';
import { logger } from '../core/logger';

const OUTBOX_LOCK = 7001;

/**
 * Transactional outbox publisher. Events are written in the SAME transaction as the data they describe
 * (ball + stats + scoreboard), then drained in id order. A transaction-scoped advisory lock lets only one
 * instance drain at a time, which preserves global ordering across gateways. Delivery is at-least-once:
 * if the process dies between publish and marking the row, the row is republished and consumers dedupe by seq.
 */
export class OutboxPublisher {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private again = false;
  published = 0;

  start(intervalMs = 250) {
    if (this.timer) return;
    this.timer = setInterval(() => void this.drain(), intervalMs);
    void this.drain();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Called right after a commit for sub-second latency; the interval is only a safety net. */
  kick() {
    void this.drain();
  }

  async drain(): Promise<number> {
    if (this.running) {
      this.again = true;
      return 0;
    }
    this.running = true;
    let total = 0;
    try {
      do {
        this.again = false;
        const n = await prisma.$transaction(
          async (tx) => {
            const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${OUTBOX_LOCK}) AS locked`;
            if (!locked) return 0;
            const rows = await tx.outboxEvent.findMany({ where: { publishedAt: null }, orderBy: { id: 'asc' }, take: 200 });
            if (rows.length === 0) return 0;
            for (const row of rows) await bus.publish(row.payload as unknown as ServerEvent);
            await tx.outboxEvent.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { publishedAt: new Date() } });
            return rows.length;
          },
          { timeout: 15000 },
        );
        total += n;
        this.published += n;
        if (n === 200) this.again = true;
      } while (this.again);
    } catch (e) {
      logger.error({ err: (e as Error).message }, 'outbox drain failed');
    } finally {
      this.running = false;
    }
    return total;
  }
}

export const outbox = new OutboxPublisher();
