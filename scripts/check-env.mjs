/* eslint-disable @typescript-eslint/no-unused-expressions */
// Preflight: verifies .env, Node version, PostgreSQL connectivity and (optionally) Redis. Run: npm run doctor
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let bad = 0;
const ok = (m) => console.log(`  OK    ${m}`);
const fail = (m) => { bad++; console.log(`  FAIL  ${m}`); };
const warn = (m) => console.log(`  NOTE  ${m}`);

const major = Number(process.versions.node.split('.')[0]);
major >= 20 ? ok(`Node ${process.versions.node}`) : fail(`Node ${process.versions.node}: need >= 20 (22 LTS recommended)`);

const envPath = path.join(root, '.env');
if (!fs.existsSync(envPath)) { fail('.env missing. Copy .env.example to .env'); process.exit(1); }
process.loadEnvFile(envPath);
ok('.env found');
for (const k of ['DATABASE_URL', 'JWT_SECRET']) process.env[k] ? ok(`${k} set`) : fail(`${k} is empty (required)`);
if (/change-me/i.test(process.env.JWT_SECRET ?? '')) warn('JWT_SECRET still has the example value. Fine for local dev, change it before deploying.');
process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD ? ok('admin account will be seeded') : warn('ADMIN_EMAIL / ADMIN_PASSWORD empty: no admin account will be created');

const tcp = (host, port) => new Promise((res) => {
  const s = net.connect({ host, port, timeout: 2000 });
  s.on('connect', () => { s.destroy(); res(true); });
  s.on('error', () => res(false));
  s.on('timeout', () => { s.destroy(); res(false); });
});

try {
  const u = new URL(process.env.DATABASE_URL);
  (await tcp(u.hostname, Number(u.port || 5432))) ? ok(`PostgreSQL reachable at ${u.hostname}:${u.port || 5432}`) : fail(`PostgreSQL not reachable at ${u.hostname}:${u.port || 5432}. Start the "postgresql" Windows service.`);
} catch { fail('DATABASE_URL is not a valid URL (special characters in the password must be URL-encoded)'); }

if (process.env.REDIS_URL) {
  const u = new URL(process.env.REDIS_URL);
  (await tcp(u.hostname, Number(u.port || 6379))) ? ok(`Redis reachable at ${u.hostname}:${u.port || 6379}`) : fail(`REDIS_URL is set but Redis is not reachable. Start Redis or empty REDIS_URL (single-instance mode).`);
} else warn('REDIS_URL empty: single-instance mode (in-process pub/sub, in-memory rate limits). Needed only for the two-instance demo.');

const ai = process.env.AI_PROVIDER;
const keyOf = { gemini: 'GEMINI_API_KEY', groq: 'GROQ_API_KEY', openrouter: 'OPENROUTER_API_KEY' }[ai ?? ''];
keyOf && process.env[keyOf] ? ok(`AI provider "${ai}" has a key (live calls NOT verified until you run: npm run ai:check)`) : warn('No AI key: deterministic fallback text is used (labelled "from match data")');
console.log(bad ? `\n${bad} problem(s) found.` : '\nAll required checks passed.');
process.exit(bad ? 1 : 0);
