// Native (no Docker) demo of the distributed setup: TWO API instances on separate ports sharing one
// PostgreSQL and one Redis. Exactly one instance wins the Redis simulator lease; if you stop it the other takes over.
//   npm run dev:cluster          -> API instance 1 :4001, instance 2 :4002 (needs REDIS_URL in .env)
// Then, in other terminals:  npm run dev:web:cluster   (web UI proxied to :4001)
//                            npm run loadtest:cluster  (50 clients split across both instances)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
if (!process.env.REDIS_URL) {
  console.error('REDIS_URL is empty. Two instances need Redis to share events. Set REDIS_URL=redis://localhost:6379 in .env (see LOCAL_SETUP.md, Redis section) and try again.');
  process.exit(1);
}
const kids = [4001, 4002].map((port, i) => {
  const env = { ...process.env, PORT: String(port), INSTANCE_ID: `api-${i + 1}`, ROLE: 'all', FRONTEND_URL: process.env.FRONTEND_URL ?? 'http://localhost:5173' };
  // direct node + tsx loader: no wrapper shell, so Ctrl+C stops the real process on Windows too
  const c = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], { cwd: path.join(root, 'apps/api'), env, stdio: 'inherit' });
  c.on('exit', (code) => { console.log(`[cluster] api-${i + 1} exited (${code})`); });
  return c;
});
console.log('[cluster] starting api-1 on http://localhost:4001 and api-2 on http://localhost:4002 (shared PostgreSQL + Redis)');
const stop = () => kids.forEach((k) => k.kill());
process.on('SIGINT', () => { stop(); setTimeout(() => process.exit(0), 500); });
process.on('SIGTERM', stop);
