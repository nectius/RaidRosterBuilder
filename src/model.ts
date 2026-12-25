export const CLASSES = {
  Warrior: '#C79C6E',
  Paladin: '#F58CBA',
  Hunter: '#ABD473',
  Rogue: '#FFF569',
  Priest: '#FFFFFF',
  Shaman: '#0070DE',
  Mage: '#69CCF0',
  Warlock: '#9482C9',
  Druid: '#FF7D0A',
} as const;
export type ClassName = keyof typeof CLASSES;
export const ROLES = ['tank', 'healer', 'dps'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_NAMES: Record<Role, string> = { tank: 'Tank', healer: 'Healer', dps: 'DPS' };
export type Scores = Record<Role, number | null>;
export type Counts = Record<Role, number>;
export type Player = {
  id: string;
  name: string;
  class: ClassName;
  primaryRole: Role;
  secondaryRole: Role | null;
  primarySpec?: string;
  secondarySpec?: string;
  scores: Scores;
  available: boolean;
  active: boolean;
  notes: string;
};
export type Template = { size: number; counts: Counts };
export type Assignment = { playerId: string; role: Role; locked: boolean };
export type Team = { id: string; name: string; target: Counts; members: Assignment[] };
export type Composition = { teams: Team[]; createdAt: string; mode: string };
export type Settings = {
  guildName: string;
  maxScore: number;
  templates: Template[];
  weights: Counts & { diversity: number };
  classMinimums: Partial<Record<ClassName, number>>;
  shuffleThreshold: number;
  avoidRepeats: boolean;
  hideScores: boolean;
};
export type State = {
  version: 1;
  players: Player[];
  settings: Settings;
  composition: Composition | null;
  history: Composition[];
};
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
export const countTotal = (counts: Counts) => ROLES.reduce((s, r) => s + counts[r], 0);
export const emptyScores = (): Scores => ({ tank: null, healer: null, dps: null });
export const eligible = (p: Player, r: Role) => p.primaryRole === r || p.secondaryRole === r;
export const isAvailable = (p: Player) => p.active && p.available;
export const defaults = (): Settings => ({
  guildName: 'My guild',
  maxScore: 100,
  templates: [
    { size: 10, counts: { tank: 2, healer: 2, dps: 6 } },
    { size: 20, counts: { tank: 2, healer: 4, dps: 14 } },
    { size: 40, counts: { tank: 4, healer: 8, dps: 28 } },
  ],
  weights: { tank: 100, healer: 100, dps: 100, diversity: 50 },
  classMinimums: {},
  shuffleThreshold: 90,
  avoidRepeats: false,
  hideScores: true,
});
export const initialState = (): State => ({
  version: 1,
  players: [],
  settings: defaults(),
  composition: null,
  history: [],
});
export const newPlayer = (name = '', className: ClassName = 'Warrior', role: Role = 'dps'): Player => ({
  id: uid(),
  name,
  class: className,
  primaryRole: role,
  secondaryRole: null,
  primarySpec: '',
  secondarySpec: '',
  scores: emptyScores(),
  available: true,
  active: true,
  notes: '',
});
export const asScore = (p: Player, r: Role, max: number) => p.scores[r] ?? max / 2;
export const teamRole = (t: Team, r: Role) => t.members.filter((m) => m.role === r);
export const playerMap = (players: Player[]) => new Map(players.map((p) => [p.id, p]));
export function demoPlayers(max = 100): Player[] {
  const rows: [string, ClassName, Role, number, Role?, number?][] = [
    ['Aegis', 'Paladin', 'tank', 96, 'dps', 78],
    ['Ironveil', 'Warrior', 'tank', 90, 'dps', 81],
    ['Grimwarden', 'Warrior', 'tank', 82, 'dps', 73],
    ['Duskshield', 'Paladin', 'tank', 74, 'healer', 67],
    ['Moonweave', 'Druid', 'healer', 95, 'dps', 72],
    ['Soulmender', 'Priest', 'healer', 89],
    ['Dawnlight', 'Paladin', 'healer', 82, 'tank', 72],
    ['Tidestep', 'Shaman', 'healer', 75, 'dps', 70],
    ['Frostbane', 'Mage', 'dps', 98],
    ['Shadowfang', 'Rogue', 'dps', 95],
    ['Emberhex', 'Warlock', 'dps', 92],
    ['Bloodthorn', 'Warrior', 'dps', 90],
    ['Wildarrow', 'Hunter', 'dps', 88],
    ['Ashenbolt', 'Mage', 'dps', 86],
    ['Nightwhisper', 'Rogue', 'dps', 83],
    ['Stormcall', 'Shaman', 'dps', 80, 'healer', 66],
    ['Ravenmark', 'Hunter', 'dps', 77],
    ['Dreadflame', 'Warlock', 'dps', 74],
    ['Oakheart', 'Druid', 'dps', 70, 'healer', 62],
    ['Silveredge', 'Paladin', 'dps', 65, 'tank', 60],
  ];
  return rows.map(([n, c, r, s, sr, ss]) => ({
    ...newPlayer(n, c, r),
    secondaryRole: sr ?? null,
    scores: {
      ...emptyScores(),
      [r]: Math.round((s * max) / 100),
      ...(sr ? { [sr]: Math.round(((ss ?? 0) * max) / 100) } : {}),
    },
  }));
}
export function reconcileComposition(comp: Composition | null, players: Player[]): Composition | null {
  if (!comp) return null;
  const map = playerMap(players);
  const seen = new Set<string>();
  return {
    ...comp,
    teams: comp.teams.map((t) => ({
      ...t,
      members: t.members.filter((m) => {
        const p = map.get(m.playerId);
        if (!p || !isAvailable(p) || !eligible(p, m.role) || seen.has(m.playerId)) return false;
        seen.add(m.playerId);
        return true;
      }),
    })),
  };
}
