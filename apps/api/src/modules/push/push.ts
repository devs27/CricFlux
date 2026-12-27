import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';
import { prisma } from '@cricflux/database';
import { classifyBall, formatOvers } from '@cricflux/shared';
import { config } from '../../core/config';
import { logger } from '../../core/logger';
import { getRedis } from '../../core/redis';
import { simEvents, type TickResult } from '../../simulator/service';
import { buildScoreboard } from '../../simulator/scoreboard';
import { playerName } from '../../simulator/players';

let vapid: { publicKey: string; privateKey: string } | null = null;

/** VAPID keys come from env; in development they are generated once and kept in .data/vapid.json (git-ignored). */
export function vapidKeys() {
  if (vapid) return vapid;
  const c = config();
  if (c.VAPID_PUBLIC_KEY && c.VAPID_PRIVATE_KEY) return (vapid = { publicKey: c.VAPID_PUBLIC_KEY, privateKey: c.VAPID_PRIVATE_KEY });
  if (c.isProd || c.NODE_ENV === 'test') return null;
  const file = path.resolve(process.cwd(), '.data/vapid.json');
  try {
    vapid = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    vapid = webpush.generateVAPIDKeys();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(vapid));
  }
  return vapid;
}

const seen = new Set<number>();

export async function notifyWicket(r: TickResult) {
  const keys = vapidKeys();
  if (!keys || !r.isWicket) return;
  // dedupe: one notification per wicket even if several processes observe the same ball
  const redis = getRedis();
  if (redis) {
    const ok = await redis.set(`cricflux:push:wicket:${r.seq}`, '1', 'EX', 300, 'NX').catch(() => 'OK');
    if (ok !== 'OK') return;
  } else {
    if (seen.has(r.seq)) return;
    seen.add(r.seq);
    if (seen.size > 200) seen.delete(seen.values().next().value as number);
  }
  const subs = await prisma.pushSubscription.findMany({ where: { user: { wicketPush: true } } });
  if (!subs.length) return;
  const ball = await prisma.ball.findUnique({ where: { seq: r.seq } });
  const sb = await buildScoreboard(prisma, r.matchId, r.cycleId);
  if (!ball || !sb || classifyBall(ball) !== 'wicket') return;
  const payload = JSON.stringify({
    title: `WICKET! ${sb.battingTeam.code} ${ball.scoreRuns}/${ball.scoreWickets}`,
    body: `${playerName(ball.dismissedId)} out (${ball.wicketType?.toLowerCase().replace('_', ' ')}), bowler ${playerName(ball.bowlerId)}. ${formatOvers(ball.legalBallsAfter)} overs. Simulated match.`,
    tag: `wicket-${r.seq}`, url: '/app', seq: r.seq,
  });
  webpush.setVapidDetails(config().VAPID_SUBJECT, keys.publicKey, keys.privateKey);
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 });
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
      else logger.warn({ err: (e as Error).message }, 'push failed');
    }
  }));
}

export function startPushWorker() {
  simEvents.on('ball', (r: TickResult) => void notifyWicket(r).catch((e) => logger.warn({ err: (e as Error).message }, 'wicket push failed')));
}
