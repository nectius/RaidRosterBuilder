import {
  CLASSES,
  ROLES,
  defaults,
  initialState,
  eligible,
  isAvailable,
  playerMap,
  countTotal,
  type State,
  type Player,
  type Settings,
  type Composition,
  type Role,
  type ClassName,
  type Counts,
} from './model';
const fail = (path: string) => {
  throw new Error('Invalid ' + path + '.');
};
const obj = (x: unknown, path: string): Record<string, unknown> => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) fail(path);
  return x as Record<string, unknown>;
};
const str = (x: unknown, path: string, max = 120): string => {
  if (typeof x !== 'string' || x.length > max) fail(path);
  return x as string;
};
const num = (x: unknown, path: string, min: number, max: number, integer = false): number => {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max || (integer && !Number.isInteger(x)))
    fail(path);
  return x as number;
};
const bool = (x: unknown, path: string): boolean => {
  if (typeof x !== 'boolean') fail(path);
  return x as boolean;
};
const arr = (x: unknown, path: string, max = 2000): unknown[] => {
  if (!Array.isArray(x) || x.length > max) fail(path);
  return x as unknown[];
};
const role = (x: unknown, path: string): Role => {
  if (!ROLES.includes(x as Role)) fail(path);
  return x as Role;
};
const cls = (x: unknown, path: string): ClassName => {
  if (typeof x !== 'string' || !Object.hasOwn(CLASSES, x)) fail(path);
  return x as ClassName;
};
const counts = (x: unknown, path: string): Counts => {
  const v = obj(x, path);
  return {
    tank: num(v.tank, path + ' tanks', 0, 500, true),
    healer: num(v.healer, path + ' healers', 0, 500, true),
    dps: num(v.dps, path + ' DPS', 0, 500, true),
  };
};
export function validateState(raw: unknown): State {
  const root = obj(raw, 'backup');
  if (root.version !== 1) throw new Error('Unsupported backup version. Expected version 1.');
  const defaultsV = defaults(),
    s: Record<string, unknown> = { ...defaultsV, ...obj(root.settings, 'settings') },
    maxScore = num(s.maxScore, 'maximum score', 1, 10000, true);
  const weights = obj(s.weights, 'weights'),
    mins = obj(s.classMinimums, 'class minimums');
  const settings: Settings = {
    ...defaultsV,
    guildName: str(s.guildName, 'guild name', 80),
    maxScore,
    templates: arr(s.templates, 'templates', 20).map((value, i) => {
      const t = obj(value, 'template ' + i);
      const c = counts(t.counts, 'template counts');
      const size = num(t.size, 'template size', 1, 500, true);
      if (countTotal(c) !== size) fail('template size / role counts');
      return { size, counts: c };
    }),
    weights: {
      tank: num(weights.tank, 'tank weight', 0, 100),
      healer: num(weights.healer, 'healer weight', 0, 100),
      dps: num(weights.dps, 'DPS weight', 0, 100),
      diversity: num(weights.diversity, 'diversity weight', 0, 100),
    },
    classMinimums: {},
    shuffleThreshold: num(s.shuffleThreshold, 'shuffle threshold', 0, 100),
    avoidRepeats: bool(s.avoidRepeats, 'avoid repeats'),
    hideScores: bool(s.hideScores, 'hide scores'),
  };
  if (
    new Set(settings.templates.map((t) => t.size)).size !== settings.templates.length ||
    ![10, 20, 40].every((n) => settings.templates.some((t) => t.size === n))
  )
    fail('required or duplicate templates');
  for (const [k, v] of Object.entries(mins))
    settings.classMinimums[cls(k, 'class minimum name')] = num(v, 'class minimum', 0, 500, true);
  const ids = new Set<string>(),
    names = new Set<string>();
  const players = arr(root.players, 'players', 2000).map((value, i): Player => {
    const p = obj(value, 'player ' + (i + 1));
    const id = str(p.id, 'player ID', 160),
      name = str(p.name, 'character name', 80).trim();
    if (!id.trim() || !name) fail('empty player ID or name');
    if (ids.has(id) || names.has(name.toLowerCase()))
      throw new Error('Duplicate character ID or name: ' + name);
    ids.add(id);
    names.add(name.toLowerCase());
    const primaryRole = role(p.primaryRole, 'primary role'),
      secondaryRole = p.secondaryRole === null ? null : role(p.secondaryRole, 'secondary role');
    const scores = obj(p.scores, 'scores');
    return {
      id,
      name,
      class: cls(p.class, 'class'),
      primaryRole,
      secondaryRole,
      primarySpec: p.primarySpec === undefined ? '' : str(p.primarySpec, 'primary spec', 80),
      secondarySpec: p.secondarySpec === undefined ? '' : str(p.secondarySpec, 'secondary spec', 80),
      scores: Object.fromEntries(
        ROLES.map((r) => [
          r,
          scores[r] === null ? null : num(scores[r], name + ' ' + r + ' score', 0, maxScore),
        ]),
      ) as Player['scores'],
      available: bool(p.available, 'availability'),
      active: bool(p.active, 'active status'),
      notes: str(p.notes, 'notes', 2000),
    };
  });
  const map = playerMap(players);
  function parseComp(raw: unknown, historical = false): Composition {
    const c = obj(raw, 'composition'),
      used = new Set<string>(),
      teamIds = new Set<string>();
    const teams = arr(c.teams, 'teams', 100).map((value, i) => {
      const t = obj(value, 'team ' + i);
      const id = str(t.id, 'team ID', 160);
      if (!id.trim() || teamIds.has(id)) fail('duplicate team ID');
      teamIds.add(id);
      const target = counts(t.target, 'team target');
      if (countTotal(target) < 1 || countTotal(target) > 500) fail('team target');
      const usedCounts = { tank: 0, healer: 0, dps: 0 };
      const members = arr(t.members, 'members', 500).map((value) => {
        const a = obj(value, 'assignment');
        const playerId = str(a.playerId, 'assignment ID', 160),
          r = role(a.role, 'assignment role');
        const p = map.get(playerId);
        if (!playerId.trim()) fail('empty assignment ID');
        if (used.has(playerId)) fail('duplicate assignment');
        used.add(playerId);
        if (++usedCounts[r] > target[r]) fail('role capacity');
        if (!historical && (!p || !isAvailable(p) || !eligible(p, r)))
          fail('unavailable or ineligible assignment');
        return { playerId, role: r, locked: bool(a.locked, 'assignment lock') };
      });
      return { id, name: str(t.name, 'team name', 80), target, members };
    });
    if (!teams.length || teams.reduce((n, t) => n + countTotal(t.target), 0) > 1000) fail('composition size');
    const createdAt = str(c.createdAt, 'creation time', 100),
      mode = str(c.mode, 'generation mode', 40);
    if (!Number.isFinite(Date.parse(createdAt)) || !mode.trim()) fail('composition date or mode');
    return { teams, createdAt, mode };
  }
  return {
    version: 1,
    settings,
    players,
    composition: root.composition === null ? null : parseComp(root.composition),
    history: arr(root.history, 'history', 30).map((x) => parseComp(x, true)),
  };
}
export const STORAGE_KEY = 'raid-forge-v1';
export function loadState(): { state: State; error?: string } {
  try {
    const json = localStorage.getItem(STORAGE_KEY);
    return { state: json !== null ? validateState(JSON.parse(json)) : initialState() };
  } catch (e) {
    return {
      state: initialState(),
      error: 'Stored roster could not be read. Import a backup to recover it. ' + (e as Error).message,
    };
  }
}
export function saveState(state: State) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
export function rescalePlayer(p: Player, from: number, to: number): Player {
  const scores = { ...p.scores };
  for (const r of ROLES) {
    const value = scores[r];
    if (value !== null && from !== to) scores[r] = Math.round((value / from) * to * 100) / 100;
  }
  return { ...p, scores };
}
export function mergeState(current: State, incoming: State): State {
  // Existing identity wins; incoming data wins for matching names or IDs. Rescale scores to local scale.
  // Resolve against the original identities, even if an earlier row renamed one.
  const players = [...current.players],
    used = new Set<string>();
  const byId = new Map(players.map((p, i) => [p.id, i]));
  const byName = new Map(players.map((p, i) => [p.name.toLowerCase(), i]));
  for (const row of incoming.players) {
    const id = byId.get(row.id),
      name = byName.get(row.name.toLowerCase());
    if (id !== undefined && name !== undefined && id !== name)
      throw new Error('Conflicting name and ID for ' + row.name + '. Use replace or resolve manually.');
    const i = id ?? name;
    const p = rescalePlayer(row, incoming.settings.maxScore, current.settings.maxScore);
    if (i !== undefined) p.id = players[i].id;
    if (used.has(p.id)) throw new Error('Multiple imported entries match ' + row.name);
    used.add(p.id);
    if (i !== undefined) players[i] = p;
    else players.push(p);
  }
  if (players.length > 2000) fail('merged roster (maximum 2,000 characters)');
  if (new Set(players.map((p) => p.name.toLowerCase())).size !== players.length)
    throw new Error('Duplicate names after merge.');
  // A merge preserves local settings and history; clears current teams to avoid stale constraints.
  return { ...current, players, composition: null };
}
export function download(name: string, content: string, type = 'text/plain') {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([content], { type }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const exportJSON = (state: State) =>
  download('raid-forge-roster.json', JSON.stringify(state, null, 2), 'application/json');
export function discordText(comp: Composition, players: Player[], hideScores: boolean) {
  const map = playerMap(players);
  return comp.teams
    .map((t) =>
      [
        '**' + t.name.replace(/[*_`~|<>@\r\n]/g, '') + '**',
        ...ROLES.flatMap((r) => [
          '**' +
            { tank: 'Tanks', healer: 'Healers', dps: 'DPS' }[r] +
            ' (' +
            t.members.filter((a) => a.role === r).length +
            '/' +
            t.target[r] +
            ')**',
          ...t.members
            .filter((a) => a.role === r)
            .map((a) => {
              const p = map.get(a.playerId);
              return (
                '• ' +
                (p?.name ?? 'Unknown').replace(/[*_`~|<>@\r\n]/g, '') +
                ' — ' +
                (p?.class ?? '') +
                (hideScores ? '' : ' · ' + (p?.scores[r] ?? 'Unrated'))
              );
            }),
        ]),
      ].join('\n'),
    )
    .join('\n\n');
}
export function plainText(comp: Composition, players: Player[], hideScores: boolean) {
  return discordText(comp, players, hideScores).replaceAll('**', '');
}
export function raidCSV(comp: Composition, players: Player[], hideScores: boolean) {
  const map = playerMap(players);
  const cell = (x: unknown) => {
    let s = String(x ?? '');
    if (/^[\s]*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  return [
    ['Raid', 'Name', 'Class', 'Role', ...(hideScores ? [] : ['Score'])],
    ...comp.teams.flatMap((t) =>
      t.members.map((a) => {
        const p = map.get(a.playerId);
        return [t.name, p?.name, p?.class, a.role, ...(hideScores ? [] : [p?.scores[a.role]])];
      }),
    ),
  ]
    .map((row) => row.map(cell).join(','))
    .join('\r\n');
}
