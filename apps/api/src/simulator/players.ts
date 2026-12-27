import { prisma } from '@cricflux/database';

export interface PlayerInfo { id: string; name: string; teamId: string; bat: number; bowl: number; role: string; order: number }
export interface TeamInfo { id: string; code: string; name: string; color: string; players: PlayerInfo[] }

let players = new Map<string, PlayerInfo>();
let teams = new Map<string, TeamInfo>();
let loaded = false;

/** Rosters are static reference data, so they are cached for the process lifetime. */
export async function loadRosters(force = false): Promise<void> {
  if (loaded && !force) return;
  const rows = await prisma.team.findMany({ include: { players: { orderBy: { battingOrder: 'asc' } } } });
  players = new Map();
  teams = new Map();
  for (const t of rows) {
    const infos: PlayerInfo[] = t.players.map((p) => ({ id: p.id, name: p.name, teamId: t.id, bat: p.batSkill, bowl: p.bowlSkill, role: p.role, order: p.battingOrder }));
    teams.set(t.id, { id: t.id, code: t.code, name: t.name, color: t.color, players: infos });
    for (const p of infos) players.set(p.id, p);
  }
  loaded = true;
}

export const playerName = (id: string | null | undefined): string => (id ? players.get(id)?.name ?? 'Unknown' : '');
export const getPlayer = (id: string) => players.get(id);
export const getTeam = (id: string) => teams.get(id);
export const allTeams = () => [...teams.values()];
export const teamLite = (id: string) => {
  const t = teams.get(id);
  return { id, code: t?.code ?? '???', name: t?.name ?? 'Unknown', color: t?.color ?? '#888' };
};
export function skillMap(teamIds: string[]): Record<string, { bat: number; bowl: number }> {
  const out: Record<string, { bat: number; bowl: number }> = {};
  for (const tid of teamIds) for (const p of teams.get(tid)?.players ?? []) out[p.id] = { bat: p.bat, bowl: p.bowl };
  return out;
}
