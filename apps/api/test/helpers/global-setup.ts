import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL was not derived (see vitest.config.ts)');
  // fileURLToPath (not URL.pathname) so this also works on Windows paths such as C:\Users\...
  const cwd = fileURLToPath(new URL('../../../../packages/database', import.meta.url));
  execSync('npx prisma migrate deploy', { cwd, env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
}
