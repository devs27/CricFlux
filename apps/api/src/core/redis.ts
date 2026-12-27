import { Redis } from 'ioredis';
import { config } from './config';
import { logger } from './logger';

let client: Redis | null | undefined;

/** Shared command connection, or null when REDIS_URL is not configured (single-instance mode). */
export function getRedis(): Redis | null {
  if (client !== undefined) return client;
  const url = config().REDIS_URL;
  if (!url) return (client = null);
  client = new Redis(url, { maxRetriesPerRequest: 2, lazyConnect: false, enableReadyCheck: true });
  client.on('error', (e: Error) => logger.warn({ err: e.message }, 'redis error'));
  return client;
}

export function newRedisConnection(): Redis | null {
  const url = config().REDIS_URL;
  if (!url) return null;
  const r = new Redis(url, { maxRetriesPerRequest: null });
  r.on('error', (e: Error) => logger.warn({ err: e.message }, 'redis(sub) error'));
  return r;
}

export async function closeRedis() {
  if (client) await client.quit().catch(() => undefined);
  client = undefined;
}

/**
 * Sliding-window limiter. Redis (Lua, atomic) when available so that limits are shared across
 * instances; in-memory otherwise. Returns {allowed, retryAfterSec, count}.
 */
const LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = math.ceil((tonumber(oldest[2]) + window - now) / 1000)
  return {0, retry, count}
end
redis.call('ZADD', key, now, ARGV[4])
redis.call('PEXPIRE', key, window)
return {1, 0, count + 1}
`;
const memory = new Map<string, number[]>();
let seq = 0;

export async function slidingWindowLimit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; retryAfterSec: number; count: number }> {
  const now = Date.now();
  const r = getRedis();
  if (r && r.status === 'ready') {
    try {
      const res = (await r.eval(LUA, 1, `rl:${key}`, now, windowMs, limit, `${now}-${process.pid}-${seq++}`)) as number[];
      return { allowed: res[0] === 1, retryAfterSec: Math.max(1, res[1]), count: res[2] };
    } catch (e) {
      logger.warn({ err: (e as Error).message }, 'redis limiter failed, using memory');
    }
  }
  const arr = (memory.get(key) ?? []).filter((t) => t > now - windowMs);
  if (arr.length >= limit) {
    memory.set(key, arr);
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000)), count: arr.length };
  }
  arr.push(now);
  memory.set(key, arr);
  return { allowed: true, retryAfterSec: 0, count: arr.length };
}

export function __resetMemoryLimiter() {
  memory.clear();
}
