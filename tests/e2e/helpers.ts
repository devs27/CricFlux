import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

export const API = process.env.API ?? 'http://localhost:4000';
let n = 0;
export const uniqueEmail = (p = 'e2e') => `${p}${Date.now()}${n++}@example.com`;

export async function apiSignup(request: APIRequestContext, name = 'E2E Fan') {
  const email = uniqueEmail();
  const r = await request.post(`${API}/api/auth/signup`, { data: { email, password: 'Passw0rd!x', name } });
  expect(r.status()).toBe(201);
  return { email, password: 'Passw0rd!x', ...(await r.json()) } as { email: string; password: string; token: string; user: { id: string; name: string; role: string } };
}

/** Pre-authenticate the browser (same persisted shape as the app's zustand store). */
export async function loginAs(ctx: BrowserContext, s: { token: string; user: unknown }) {
  await ctx.addInitScript(([t, u]) => localStorage.setItem('cricflux-auth', JSON.stringify({ state: { token: t, user: u }, version: 0 })), [s.token, s.user] as const);
}

export async function adminToken(request: APIRequestContext) {
  const r = await request.post(`${API}/api/auth/login`, { data: { email: process.env.ADMIN_EMAIL ?? 'admin@cricflux.live', password: process.env.ADMIN_PASSWORD ?? 'ChangeMe-Admin-123!' } });
  expect(r.status()).toBe(200);
  return (await r.json()).token as string;
}

export const noHorizontalScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
