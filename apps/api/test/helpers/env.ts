import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { prisma, seedAdmin, seedReferenceData } from '@cricflux/database';
import { createApp } from '../../src/app';
import { hub } from '../../src/realtime/hub';
import { bus } from '../../src/realtime/eventbus';
import { outbox } from '../../src/realtime/outbox';
import { loadRosters } from '../../src/simulator/players';
import { tick, type TickResult } from '../../src/simulator/service';
import { __resetMemoryLimiter } from '../../src/core/redis';

export const app = createApp();
let server: http.Server | null = null;

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE "OutboxEvent","ModerationEvent","InningsSummary","AICommentary","ChatMessage","UserMatchPoints","PredictionResult","Prediction","Partnership","BowlerStats","BatterStats","Ball","Over","Innings","MatchCycle","PushSubscription","User" RESTART IDENTITY CASCADE`,
  );
  await seedReferenceData();
  await loadRosters(true);
  __resetMemoryLimiter();
}

export async function seedAdminUser() {
  await seedAdmin(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!);
}

export async function startServer(): Promise<{ port: number; url: string; wsUrl: string }> {
  await bus.start();
  server = http.createServer(app);
  hub.attach(server);
  outbox.start(100);
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return { port, url: `http://127.0.0.1:${port}`, wsUrl: `ws://127.0.0.1:${port}/ws` };
}

export async function stopServer() {
  outbox.stop();
  await hub.close().catch(() => undefined);
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  await bus.stop();
  server = null;
}

let n = 0;
export async function signup(name = 'Fan') {
  n++;
  const email = `fan${Date.now()}${n}@example.com`;
  const res = await request(app).post('/api/auth/signup').send({ email, password: 'Passw0rd!x', name: `${name} ${n}` });
  if (res.status !== 201) throw new Error(`signup failed ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token as string, user: res.body.user as { id: string; email: string; role: string }, email };
}

export async function adminToken(): Promise<string> {
  await seedAdminUser();
  const res = await request(app).post('/api/auth/login').send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  return res.body.token as string;
}

export const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

export async function tickN(count: number): Promise<TickResult[]> {
  const out: TickResult[] = [];
  for (let i = 0; i < count; i++) {
    const r = await tick({ force: true });
    if (r) out.push(r);
  }
  return out;
}

/** Tick until `cond` is true for the latest result (bounded). */
export async function tickUntil(cond: (r: TickResult) => boolean | Promise<boolean>, max = 600): Promise<TickResult> {
  for (let i = 0; i < max; i++) {
    const r = await tick({ force: true });
    if (r && (await cond(r))) return r;
  }
  throw new Error('tickUntil exhausted');
}

export { request, prisma };
