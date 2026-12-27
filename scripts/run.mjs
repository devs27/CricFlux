#!/usr/bin/env node
// Cross-platform runner (Windows / macOS / Linux, no extra dependencies).
//   node scripts/run.mjs [KEY=VALUE ...] -- <command> [args...]
// 1. loads <repo>/.env (variables already set in your shell win over the file),
// 2. applies the KEY=VALUE pairs before "--" (these override .env),
// 3. runs the command with the combined environment and forwards its exit code.
// Used by the npm scripts so they behave the same in PowerShell, cmd and bash.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
const shellKeys = new Set(Object.keys(process.env));
const env = { ...process.env };

if (fs.existsSync(envFile)) {
  const tmp = {};
  const saved = { ...process.env };
  process.loadEnvFile(envFile); // Node >= 20.12
  for (const k of Object.keys(process.env)) if (!(k in saved)) tmp[k] = process.env[k];
  for (const k of Object.keys(tmp)) if (!shellKeys.has(k)) env[k] = tmp[k];
  // restore this process (we only spawn children)
  for (const k of Object.keys(tmp)) delete process.env[k];
} else if (!process.env.CRICFLUX_NO_ENV_WARNING) {
  console.warn('[run] .env not found. Copy .env.example to .env first (see LOCAL_SETUP.md).');
}

const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
if (sep === -1 || sep === argv.length - 1) {
  console.error('usage: node scripts/run.mjs [KEY=VALUE ...] -- <command> [args...]');
  process.exit(2);
}
for (const pair of argv.slice(0, sep)) {
  const i = pair.indexOf('=');
  if (i > 0) env[pair.slice(0, i)] = pair.slice(i + 1);
}
const [cmd, ...args] = argv.slice(sep + 1);
const child = spawn(cmd, args, { cwd: process.cwd(), env, stdio: 'inherit', shell: process.platform === 'win32' });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
