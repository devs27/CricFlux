import { Router } from 'express';
import { prisma } from '@cricflux/database';
import { prefsSchema, pushSubscriptionSchema } from '@cricflux/shared';
import { asyncHandler, requireAuth } from '../../core/middleware';
import { vapidKeys } from './push';
import { toPublicUser } from '../auth/routes';
import { leaderboardRows } from '../predictions/routes';
import { DEMO_MATCH_ID } from '@cricflux/shared';
import { badRequest } from '../../core/errors';

export const pushRouter = Router();
export const usersRouter = Router();

pushRouter.get('/key', (_req, res) => {
  const k = vapidKeys();
  res.json({ enabled: !!k, publicKey: k?.publicKey ?? null });
});

pushRouter.post('/subscribe', requireAuth, asyncHandler(async (req, res) => {
  const sub = pushSubscriptionSchema.parse(req.body);
  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint }, update: { userId: req.user!.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    create: { userId: req.user!.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  });
  await prisma.user.update({ where: { id: req.user!.id }, data: { wicketPush: true } });
  res.status(201).json({ ok: true });
}));

pushRouter.post('/unsubscribe', requireAuth, asyncHandler(async (req, res) => {
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : null;
  if (endpoint) await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: req.user!.id } });
  else await prisma.pushSubscription.deleteMany({ where: { userId: req.user!.id } });
  await prisma.user.update({ where: { id: req.user!.id }, data: { wicketPush: false } });
  res.json({ ok: true });
}));

usersRouter.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { id: true, name: true, email: true, role: true, avatarColor: true, wicketPush: true, createdAt: true } });
  const ump = await prisma.userMatchPoints.findUnique({ where: { userId_matchId: { userId: u.id, matchId: DEMO_MATCH_ID } } });
  const preds = await prisma.prediction.groupBy({ by: ['status'], where: { userId: u.id }, _count: true });
  const rows = await leaderboardRows(DEMO_MATCH_ID, u.id, 1000);
  const me = rows.find((r) => r.isYou);
  const scored = ump?.scored ?? 0;
  const count = (s: string) => preds.find((p) => p.status === s)?._count ?? 0;
  const chat = await prisma.chatMessage.count({ where: { userId: u.id } });
  const stats = {
    points: ump?.totalPoints ?? 0, correct: ump?.correct ?? 0, adjacent: ump?.adjacent ?? 0, scored, accuracy: scored ? Math.round(((ump?.correct ?? 0) / scored) * 1000) / 10 : 0,
    streak: ump?.streak ?? 0, bestStreak: ump?.bestStreak ?? 0, rank: me?.rank ?? null, players: rows.length, predictions: count('PENDING') + count('SCORED') + count('VOID'), chatMessages: chat,
  };
  // achievements are derived strictly from real activity
  const achievements = [
    { id: 'first-prediction', title: 'First Call', description: 'Submit your first prediction', unlocked: stats.predictions >= 1 },
    { id: 'sharp-eye', title: 'Sharp Eye', description: 'Get 3 exact predictions right', unlocked: stats.correct >= 3 },
    { id: 'hot-streak', title: 'Hot Streak', description: 'Hit 3 exact predictions in a row', unlocked: stats.bestStreak >= 3 },
    { id: 'century', title: 'Century Club', description: 'Earn 100 prediction points', unlocked: stats.points >= 100 },
    { id: 'podium', title: 'On the Podium', description: 'Reach the top 3 of the leaderboard', unlocked: !!stats.rank && stats.rank <= 3 && stats.scored > 0 },
    { id: 'chatterbox', title: 'Fan Voice', description: 'Send 5 chat messages', unlocked: chat >= 5 },
  ];
  res.json({ user: toPublicUser(u), stats, achievements });
}));

usersRouter.patch('/me', requireAuth, asyncHandler(async (req, res) => {
  const body = prefsSchema.parse(req.body);
  if (Object.keys(body).length === 0) throw badRequest('Nothing to update');
  const u = await prisma.user.update({ where: { id: req.user!.id }, data: body });
  if (body.wicketPush === false) await prisma.pushSubscription.deleteMany({ where: { userId: u.id } });
  res.json({ user: toPublicUser(u) });
}));
