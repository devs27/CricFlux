import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { app, adminToken, auth, prisma, request, resetDb, signup } from '../helpers/env';

beforeAll(async () => {
  await resetDb();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('health', () => {
  it('returns the exact contract', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('M1 authentication', () => {
  it('signs up a fan, normalises email, never exposes the password hash', async () => {
    const res = await request(app).post('/api/auth/signup').send({ email: '  New.Fan@Example.COM ', password: 'Sup3rSecret', name: 'New Fan' });
    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ email: 'new.fan@example.com', name: 'New Fan', role: 'FAN' });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    const row = await prisma.user.findUnique({ where: { email: 'new.fan@example.com' } });
    expect(row?.passwordHash).toMatch(/^\$2[aby]\$/); // bcrypt
  });

  it('logs in with correct credentials', async () => {
    await request(app).post('/api/auth/signup').send({ email: 'login@example.com', password: 'Sup3rSecret', name: 'Login Fan' });
    const res = await request(app).post('/api/auth/login').send({ email: 'LOGIN@example.com', password: 'Sup3rSecret' });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.email).toBe('login@example.com');
  });

  it('rejects invalid email, weak password and missing name', async () => {
    expect((await request(app).post('/api/auth/signup').send({ email: 'nope', password: 'Sup3rSecret', name: 'A B' })).status).toBe(400);
    expect((await request(app).post('/api/auth/signup').send({ email: 'a@b.co', password: 'short', name: 'A B' })).status).toBe(400);
    expect((await request(app).post('/api/auth/signup').send({ email: 'a@b.co', password: 'Sup3rSecret' })).status).toBe(400);
  });

  it('rejects duplicate emails (case-insensitive)', async () => {
    await request(app).post('/api/auth/signup').send({ email: 'dup@example.com', password: 'Sup3rSecret', name: 'Dup One' });
    const res = await request(app).post('/api/auth/signup').send({ email: 'DUP@example.com', password: 'Sup3rSecret', name: 'Dup Two' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('rejects wrong password and unknown user with the same message', async () => {
    await request(app).post('/api/auth/signup').send({ email: 'pw@example.com', password: 'Sup3rSecret', name: 'Pw Fan' });
    const wrong = await request(app).post('/api/auth/login').send({ email: 'pw@example.com', password: 'WrongPass1' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'WrongPass1' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('requires a bearer token on protected routes and rejects bad/expired tokens', async () => {
    expect((await request(app).get('/api/users/me')).status).toBe(401);
    expect((await request(app).get('/api/users/me').set('Authorization', 'Bearer garbage')).status).toBe(401);
    expect((await request(app).get('/api/users/me').set('Authorization', 'Basic abc')).status).toBe(401);
    const { user } = await signup();
    const expired = jwt.sign({ sub: user.id, role: 'FAN' }, process.env.JWT_SECRET!, { expiresIn: -10 });
    const res = await request(app).get('/api/users/me').set(auth(expired));
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/expired/i);
    const forged = jwt.sign({ sub: user.id, role: 'ADMIN' }, 'another-secret-another-secret-12345');
    expect((await request(app).get('/api/users/me').set(auth(forged))).status).toBe(401);
  });

  it('fans can read their profile', async () => {
    const { token } = await signup();
    const res = await request(app).get('/api/users/me').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('FAN');
    expect(res.body.achievements.length).toBeGreaterThan(0);
  });
});

describe('role based access control', () => {
  it('ignores a client-supplied role on signup (privilege escalation prevented)', async () => {
    const res = await request(app).post('/api/auth/signup').send({ email: 'sneaky@example.com', password: 'Sup3rSecret', name: 'Sneaky', role: 'ADMIN', isAdmin: true });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('FAN');
    expect((await prisma.user.findUnique({ where: { email: 'sneaky@example.com' } }))?.role).toBe('FAN');
  });

  it('cannot self-promote through profile updates', async () => {
    const { token, user } = await signup();
    await request(app).patch('/api/users/me').set(auth(token)).send({ role: 'ADMIN', name: 'Still Fan' });
    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.role).toBe('FAN');
  });

  it('a forged token claiming ADMIN for a fan id gets no admin access (role re-read from DB)', async () => {
    const { user } = await signup();
    const forged = jwt.sign({ sub: user.id, role: 'ADMIN' }, process.env.JWT_SECRET!);
    const res = await request(app).post('/api/matches/demo/simulate').set(auth(forged)).send({});
    expect(res.status).toBe(403);
  });

  it('simulate: anonymous 401, fan 403, admin 200', async () => {
    const fan = await signup();
    expect((await request(app).post('/api/matches/demo/simulate').send({})).status).toBe(401);
    expect((await request(app).post('/api/matches/demo/simulate').set(auth(fan.token)).send({})).status).toBe(403);
    expect((await request(app).get('/api/admin/overview').set(auth(fan.token))).status).toBe(403);
    const admin = await adminToken();
    const ok = await request(app).post('/api/matches/demo/simulate').set(auth(admin)).send({ action: 'tick', count: 2 });
    expect(ok.status).toBe(200);
    expect(ok.body.generated).toBe(2);
    expect((await request(app).get('/api/admin/overview').set(auth(admin))).status).toBe(200);
  });
});
