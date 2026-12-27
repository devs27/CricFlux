import { randomUUID } from 'node:crypto';
import { getRedis } from '../core/redis';
import { logger } from '../core/logger';
import { config } from '../core/config';
import { tick } from './service';
import { outbox } from '../realtime/outbox';

const LOCK_KEY = 'cricflux:simulator:lock';
const LOCK_TTL_MS = 6000;
const RENEW = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end`;
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

/**
 * Single active simulator across instances.
 * Redis: SET NX PX with an ownership token, renewed with a compare-and-pexpire Lua script and released with
 * compare-and-delete, so a stalled instance can never extend or delete another owner's lease.
 * Without Redis (single instance) the process is trivially the owner.
 * Even if two simulators ever ran, the serialized tick transaction + unique Ball.seq prevent corruption.
 */
export class SimulatorRunner {
  private token = randomUUID();
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  private leader = false;
  lastTickAt = 0;
  ticks = 0;
  errors = 0;
  lastError: string | null = null;

  get isLeader() {
    return this.leader;
  }

  async start() {
    if (!this.stopped) return;
    this.stopped = false;
    outbox.start();
    void this.loop();
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    const r = getRedis();
    if (r && this.leader) await r.eval(RELEASE, 1, LOCK_KEY, this.token).catch(() => undefined);
    this.leader = false;
    outbox.stop();
  }

  private async ensureLeadership(): Promise<boolean> {
    const r = getRedis();
    if (!r) return (this.leader = true);
    try {
      if (this.leader) {
        const ok = (await r.eval(RENEW, 1, LOCK_KEY, this.token, LOCK_TTL_MS)) === 1;
        if (!ok) logger.warn('simulator lease lost');
        return (this.leader = ok);
      }
      const got = await r.set(LOCK_KEY, this.token, 'PX', LOCK_TTL_MS, 'NX');
      if (got === 'OK') logger.info({ instance: config().instanceId }, 'simulator leadership acquired');
      return (this.leader = got === 'OK');
    } catch (e) {
      this.leader = false;
      logger.warn({ err: (e as Error).message }, 'leader election failed');
      return false;
    }
  }

  private async loop() {
    const interval = config().SIMULATOR_INTERVAL_MS;
    let next = Date.now();
    while (!this.stopped) {
      const started = Date.now();
      try {
        if (await this.ensureLeadership()) {
          const res = await tick();
          if (res) {
            this.ticks++;
            this.lastTickAt = Date.now();
            outbox.kick();
          }
        }
      } catch (e) {
        this.errors++;
        this.lastError = (e as Error).message;
        logger.error({ err: (e as Error).message }, 'simulator tick failed');
      }
      next += interval;
      const wait = Math.max(0, next - Date.now());
      if (next < started - interval) next = Date.now(); // catch up after long stalls without bursts
      await new Promise<void>((resolve) => {
        this.timer = setTimeout(resolve, wait);
      });
    }
  }
}

export const simulator = new SimulatorRunner();
