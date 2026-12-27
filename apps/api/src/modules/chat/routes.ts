import { Router } from 'express';
import { prisma } from '@cricflux/database';
import { chatSchema, type ChatMessageDTO } from '@cricflux/shared';
import { asyncHandler, requireAuth } from '../../core/middleware';
import { badRequest, notFound, tooMany, unprocessable } from '../../core/errors';
import { slidingWindowLimit } from '../../core/redis';
import { moderate, recordModeration } from '../ai/moderation';
import { bus } from '../../realtime/eventbus';

export const chatRouter = Router({ mergeParams: true });

const CHAT_LIMIT = 5;
const CHAT_WINDOW_MS = 10_000;

/** Strip tags / angle brackets / control characters. React also escapes on render (defence in depth). */
// control characters are exactly what we want to strip
export function sanitizeText(input: string): string {
  return input
    .replace(/<[^>]*>?/g, ' ')
    .replace(/[<>]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const toDTO = (m: { id: string; matchId: string; userId: string; text: string; createdAt: Date; user: { name: string; avatarColor: string } }): ChatMessageDTO => ({
  id: m.id, matchId: m.matchId, userId: m.userId, userName: m.user.name, avatarColor: m.user.avatarColor, text: m.text, createdAt: m.createdAt.toISOString(),
});

chatRouter.get('/', asyncHandler(async (req, res) => {
  const matchId = String(req.params.id);
  if (!(await prisma.match.findUnique({ where: { id: matchId } }))) throw notFound('Match not found');
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));
  const before = typeof req.query.before === 'string' ? new Date(req.query.before) : null;
  const rows = await prisma.chatMessage.findMany({
    where: { matchId, ...(before && !isNaN(+before) ? { createdAt: { lt: before } } : {}) }, orderBy: { createdAt: 'desc' }, take: limit,
    include: { user: { select: { name: true, avatarColor: true } } },
  });
  res.json({ messages: rows.reverse().map(toDTO) });
}));

chatRouter.post('/', requireAuth, asyncHandler(async (req, res) => {
  const matchId = String(req.params.id);
  // 1) rate limit first: every ATTEMPT counts (5 per rolling 10s per user, shared through Redis across instances)
  const rl = await slidingWindowLimit(`chat:${req.user!.id}`, CHAT_LIMIT, CHAT_WINDOW_MS);
  if (!rl.allowed) throw tooMany(`You're sending messages too fast. Try again in ${rl.retryAfterSec}s.`, rl.retryAfterSec);
  if (!(await prisma.match.findUnique({ where: { id: matchId } }))) throw notFound('Match not found');
  // 2) validate + sanitize
  const { text: raw } = chatSchema.parse(req.body);
  const text = sanitizeText(raw);
  if (!text) throw badRequest('Message cannot be empty');
  // 3) moderation (local rules always, LLM when configured). Rejected content is never stored as a chat message nor broadcast.
  const verdict = await moderate(text);
  await recordModeration({ userId: req.user!.id, matchId, text, verdict }).catch(() => undefined);
  if (verdict.blocked) throw unprocessable('MESSAGE_REJECTED', 'Your message was blocked by moderation. Please keep the chat friendly.', { categories: verdict.categories });
  const saved = await prisma.chatMessage.create({ data: { matchId, userId: req.user!.id, text }, include: { user: { select: { name: true, avatarColor: true } } } });
  const dto = toDTO(saved);
  await bus.publish({ type: 'chat', matchId, message: dto });
  res.status(201).json({ message: dto });
}));
