import pino from 'pino';

/** Structured JSON logs (pretty printing is intentionally not bundled; pipe through pino-pretty locally if desired). */
export const logger = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  base: { app: 'cricflux-api' },
  redact: ['req.headers.authorization', 'password', 'passwordHash', '*.password'],
});
