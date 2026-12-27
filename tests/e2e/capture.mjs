// Captures desktop + mobile screenshots and checks every page for console errors and horizontal overflow.
// Usage: BASE=http://localhost:5173 node tests/e2e/capture.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const OUT = new URL('../../docs/screenshots/', import.meta.url).pathname;
const API = process.env.API ?? 'http://localhost:4000';
fs.mkdirSync(OUT, { recursive: true });

const email = `shots${Date.now()}@example.com`;
const signup = await (await fetch(`${API}/api/auth/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Passw0rd!x', name: 'Demo Fan' }) })).json();

const pages = [['landing', '/'], ['live', '/app'], ['scorecard', '/app/scorecard'], ['predict', '/app/predict'], ['leaderboard', '/app/leaderboard'], ['chat', '/app/chat'], ['ask', '/app/ask'], ['profile', '/app/profile'], ['login', '/login'], ['signup', '/signup']];
const viewports = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };
const report = [];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
for (const [vp, size] of Object.entries(viewports)) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, isMobile: vp === 'mobile' });
  await ctx.addInitScript(([t, u]) => localStorage.setItem('cricflux-auth', JSON.stringify({ state: { token: t, user: u }, version: 0 })), [signup.token, signup.user]);
  for (const [name, path] of pages) {
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(BASE + path, { waitUntil: 'networkidle' }).catch(() => undefined);
    await page.waitForTimeout(name === 'live' || name === 'scorecard' ? 4500 : 1500);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.screenshot({ path: `${OUT}${vp}-${name}.png`, fullPage: false });
    report.push({ vp, name, overflowPx: overflow, consoleErrors: errors.filter((e) => !/favicon|Failed to load resource.*(401|404)/.test(e)).slice(0, 3) });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.table(report.map((r) => ({ ...r, consoleErrors: r.consoleErrors.length })));
for (const r of report) if (r.consoleErrors.length) console.log(r.vp, r.name, r.consoleErrors);
