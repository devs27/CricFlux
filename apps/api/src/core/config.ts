import { z } from 'zod';
import os from 'node:os';

const bool = z.enum(['true', 'false', '1', '0', '']).transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().default(''),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().default(''),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  ADMIN_EMAIL: z.string().default(''),
  ADMIN_PASSWORD: z.string().default(''),
  ROLE: z.enum(['all', 'api', 'simulator']).default('all'),
  SIMULATOR_ENABLED: bool.default('true'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(100).max(3000).default(2500),
  INSTANCE_ID: z.string().default(''),
  AI_PROVIDER: z.string().default('none'),
  AI_MODEL: z.string().default(''),
  GEMINI_API_KEY: z.string().default(''),
  GROQ_API_KEY: z.string().default(''),
  OPENROUTER_API_KEY: z.string().default(''),
  AI_TIMEOUT_MS: z.coerce.number().default(5000),
  AI_MAX_RETRIES: z.coerce.number().default(1),
  AI_CONCURRENCY: z.coerce.number().default(4),
  VAPID_PUBLIC_KEY: z.string().default(''),
  VAPID_PRIVATE_KEY: z.string().default(''),
  VAPID_SUBJECT: z.string().default('mailto:admin@cricflux.live'),
  LOG_LEVEL: z.string().default('info'),
  TRUST_PROXY: bool.default('false'),
});

export type Config = z.infer<typeof schema> & { instanceId: string; corsOrigins: string[]; isProd: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${msg}`);
  }
  const c = parsed.data;
  if (c.NODE_ENV === 'production') {
    if (c.JWT_SECRET.length < 32 || /change-me/i.test(c.JWT_SECRET)) throw new Error('JWT_SECRET must be a strong random value (>=32 chars) in production');
  }
  const corsOrigins = [c.FRONTEND_URL, ...c.CORS_ORIGINS.split(',')].map((s) => s.trim()).filter(Boolean);
  return { ...c, instanceId: c.INSTANCE_ID || `${os.hostname()}-${process.pid}`, corsOrigins, isProd: c.NODE_ENV === 'production' };
}

let cached: Config | null = null;
export function config(): Config {
  return (cached ??= loadConfig());
}
export function setConfigForTests(c: Config) {
  cached = c;
}
