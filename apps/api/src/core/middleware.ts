import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '@cricflux/database';
import type { Role } from '@cricflux/shared';
import { config } from './config';
import { forbidden, unauthorized } from './errors';
import { slidingWindowLimit } from './redis';
import { tooMany } from './errors';

export interface AuthUser { id: string; email: string; name: string; role: Role }
declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

export function signToken(user: { id: string; role: Role }): string {
  return jwt.sign({ sub: user.id, role: user.role }, config().JWT_SECRET, { expiresIn: config().JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] });
}

async function resolveUser(req: Request): Promise<AuthUser | null> {
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) throw unauthorized('Malformed Authorization header');
  let payload: { sub?: string };
  try {
    payload = jwt.verify(token, config().JWT_SECRET) as { sub?: string };
  } catch (e) {
    throw unauthorized((e as Error).name === 'TokenExpiredError' ? 'Session expired. Please log in again.' : 'Invalid token');
  }
  if (!payload.sub) throw unauthorized('Invalid token');
  // role is always re-read from the database: a tampered or stale token can never grant privileges
  const u = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, email: true, name: true, role: true } });
  if (!u) throw unauthorized('Account no longer exists');
  return u as AuthUser;
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const u = await resolveUser(req);
    if (!u) throw unauthorized();
    req.user = u;
    next();
  } catch (e) {
    next(e);
  }
};

export const optionalAuth: RequestHandler = async (req, _res, next) => {
  try {
    const u = await resolveUser(req);
    if (u) req.user = u;
    next();
  } catch (e) {
    next(e);
  }
};

export const requireRole = (role: Role): RequestHandler => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== role) return next(forbidden('Administrator access required'));
  next();
};

/** Express handler wrapper for per-route rate limiting backed by Redis (shared) or memory. */
export const rateLimit = (name: string, limit: number, windowMs: number, keyFn?: (req: Request) => string): RequestHandler => async (req, res, next) => {
  try {
    const key = `${name}:${keyFn ? keyFn(req) : (req.user?.id ?? req.ip ?? 'anon')}`;
    const r = await slidingWindowLimit(key, limit, windowMs);
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - r.count)));
    if (!r.allowed) throw tooMany(`Too many requests. Try again in ${r.retryAfterSec}s.`, r.retryAfterSec);
    next();
  } catch (e) {
    next(e);
  }
};

export const asyncHandler = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler => (req, res, next) => {
  fn(req, res, next).catch(next);
};
