import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

// The test suite TRUNCATES its database, so it never runs against DATABASE_URL directly.
// It uses TEST_DATABASE_URL, or derives "<your database>_test" from the DATABASE_URL in .env
// (same server, user and password; the database name gets a "_test" suffix). Prisma creates it on first run.
const envFile = path.resolve(__dirname, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

function testDbUrl(): string {
  if (process.env.TEST_DATABASE_URL) {
    if (!/_test\b/.test(new URL(process.env.TEST_DATABASE_URL).pathname)) throw new Error('TEST_DATABASE_URL must point to a database whose name ends in _test (tests truncate it)');
    return process.env.TEST_DATABASE_URL;
  }
  const base = process.env.DATABASE_URL ?? 'postgresql://krik:krik@localhost:5432/cricflux?schema=public';
  const u = new URL(base);
  const name = u.pathname.replace(/^\//, '').replace(/_test$/, '');
  u.pathname = `/${name}_test`;
  return u.toString();
}
process.env.TEST_DATABASE_URL = testDbUrl();

export default defineConfig({
  test: {
    include: ['apps/api/test/**/*.test.ts', 'packages/**/test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 40000,
    hookTimeout: 60000,
    // integration tests share one Postgres database, so files run sequentially
    fileParallelism: false,
    globalSetup: ['apps/api/test/helpers/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
      REDIS_URL: '',
      JWT_SECRET: 'test-secret-test-secret-test-secret',
      ADMIN_EMAIL: 'admin@cricflux.live',
      ADMIN_PASSWORD: 'Admin-Test-Pass-1',
      AI_PROVIDER: 'none',
      SIMULATOR_ENABLED: 'false',
      SIMULATOR_INTERVAL_MS: '500',
      LOG_LEVEL: 'silent',
    },
  },
});
