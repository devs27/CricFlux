import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { prisma, Prisma } from '@cricflux/database';
import { loginSchema, signupSchema, type PublicUser } from '@cricflux/shared';
import { asyncHandler, rateLimit, signToken } from '../../core/middleware';
import { conflict, unauthorized } from '../../core/errors';

const AVATARS = ['#a3e635', '#34d399', '#38bdf8', '#f472b6', '#fbbf24', '#a78bfa', '#fb7185', '#2dd4bf'];

export function toPublicUser(u: { id: string; name: string; email: string; role: string; avatarColor: string; wicketPush: boolean; createdAt: Date }): PublicUser {
  // passwordHash is never selected into this shape
  return { id: u.id, name: u.name, email: u.email, role: u.role as PublicUser['role'], avatarColor: u.avatarColor, wicketPush: u.wicketPush, createdAt: u.createdAt.toISOString() };
}

// A fixed dummy hash keeps login timing similar for unknown emails (prevents account enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export const authRouter = Router();

authRouter.post(
  '/signup',
  rateLimit('signup', 60, 60_000, (req) => req.ip ?? 'anon'),
  asyncHandler(async (req, res) => {
    // `role` in the body is ignored on purpose: the schema strips unknown keys, and every public signup is a FAN.
    const { email, password, name } = signupSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(password, 10);
    try {
      const user = await prisma.user.create({
        data: { email, name, passwordHash, role: 'FAN', avatarColor: AVATARS[Math.floor(Math.random() * AVATARS.length)] },
      });
      res.status(201).json({ token: signToken(user), user: toPublicUser(user) });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('EMAIL_TAKEN', 'An account with this email already exists');
      throw e;
    }
  }),
);

authRouter.post(
  '/login',
  rateLimit('login', 20, 60_000, (req) => `${req.ip}:${String((req.body as { email?: unknown })?.email ?? '').toLowerCase().slice(0, 100)}`),
  asyncHandler(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw unauthorized('Incorrect email or password');
    res.json({ token: signToken(user), user: toPublicUser(user) });
  }),
);
