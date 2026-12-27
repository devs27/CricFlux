/**
 * Static roster used to seed the simulator. All player names are fictional.
 * Flags are drawn by the web client from `code` (original SVG artwork).
 */
export interface TeamSeed {
  code: string;
  name: string;
  short: string;
  color: string;
  players: PlayerSeed[];
}
export interface PlayerSeed {
  name: string;
  role: 'BAT' | 'BOWL' | 'AR' | 'WK';
  bat: number; // 1-100 batting skill
  bowl: number; // 0-100 bowling skill (0 = does not bowl)
}

const mk = (names: string[]): PlayerSeed[] => {
  // order: 2 openers, 3 middle order, WK, 2 all-rounders, 3 specialist bowlers
  const spec: Array<Pick<PlayerSeed, 'role' | 'bat' | 'bowl'>> = [
    { role: 'BAT', bat: 82, bowl: 0 },
    { role: 'BAT', bat: 78, bowl: 0 },
    { role: 'BAT', bat: 85, bowl: 8 },
    { role: 'BAT', bat: 76, bowl: 10 },
    { role: 'WK', bat: 72, bowl: 0 },
    { role: 'AR', bat: 68, bowl: 62 },
    { role: 'AR', bat: 64, bowl: 66 },
    { role: 'AR', bat: 52, bowl: 70 },
    { role: 'BOWL', bat: 34, bowl: 78 },
    { role: 'BOWL', bat: 26, bowl: 74 },
    { role: 'BOWL', bat: 18, bowl: 80 },
  ];
  return names.map((name, i) => ({ name, ...spec[i] }));
};

export const TEAM_SEEDS: TeamSeed[] = [
  { code: 'IND', name: 'India', short: 'IND', color: '#2f7bff', players: mk(['Aarav Menon', 'Rohan Iyer', 'Kabir Sandhu', 'Vihaan Rao', 'Dev Malhotra', 'Arjun Nair', 'Ishaan Verma', 'Yash Kulkarni', 'Siddharth Bose', 'Tanmay Joshi', 'Neel Chauhan']) },
  { code: 'AUS', name: 'Australia', short: 'AUS', color: '#f5c518', players: mk(['Jack Hartwell', 'Liam Carrick', 'Ryan Whitlock', 'Mitch Donovan', 'Cooper Ashby', 'Tom Gallagher', 'Blake Sinclair', 'Hamish Doyle', 'Nathan Fraser', 'Lachlan Pryce', 'Callum Rourke']) },
];

export function teamByCode(code: string): TeamSeed | undefined {
  return TEAM_SEEDS.find((t) => t.code === code);
}
