import bcrypt from 'bcryptjs';
import { TEAM_SEEDS, DEMO_MATCH_ID } from '@cricflux/shared';
import { prisma } from './index';

/** Idempotent: teams, players and the permanent public "demo" match. */
export async function seedReferenceData(): Promise<void> {
  for (const t of TEAM_SEEDS) {
    const team = await prisma.team.upsert({
      where: { code: t.code },
      update: { name: t.name, color: t.color },
      create: { code: t.code, name: t.name, color: t.color },
    });
    for (let i = 0; i < t.players.length; i++) {
      const p = t.players[i];
      await prisma.player.upsert({
        where: { teamId_battingOrder: { teamId: team.id, battingOrder: i + 1 } },
        update: { name: p.name, role: p.role, batSkill: p.bat, bowlSkill: p.bowl },
        create: { teamId: team.id, name: p.name, role: p.role, battingOrder: i + 1, batSkill: p.bat, bowlSkill: p.bowl },
      });
    }
  }
  await prisma.match.upsert({
    where: { id: DEMO_MATCH_ID },
    update: {},
    create: { id: DEMO_MATCH_ID, title: 'CricFlux — Always-On T20', format: 'T20' },
  });
}

/** Admin credentials come from env only; role can never be set via public signup. */
export async function seedAdmin(email: string, password: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: normalized } });
  if (existing) {
    if (existing.role !== 'ADMIN') await prisma.user.update({ where: { id: existing.id }, data: { role: 'ADMIN' } });
    return;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.create({ data: { email: normalized, name: 'Match Admin', passwordHash, role: 'ADMIN', avatarColor: '#38bdf8' } });
}
