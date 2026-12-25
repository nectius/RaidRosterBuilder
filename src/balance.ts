import {
  ROLES,
  CLASSES,
  ROLE_NAMES,
  asScore,
  eligible,
  isAvailable,
  teamRole,
  playerMap,
  countTotal,
  type Player,
  type Role,
  type Counts,
  type Team,
  type Settings,
  type Composition,
  type Assignment,
} from './model';
export type GenerationOptions = {
  counts: Counts;
  teamCount: number;
  mode: 'optimize' | 'shuffle';
  previous?: Composition | null;
  history?: Composition[];
  random?: () => number;
  restarts?: number;
};
type Slot = { team: number; role: Role };
type Lock = { playerId: string; team: number; role: Role };
export type GenerationResult = { composition: Composition | null; warnings: string[]; error?: string };
function randomize<T>(list: T[], rng: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function locksFrom(previous?: Composition | null): Lock[] {
  return (
    previous?.teams.flatMap((t, i) =>
      t.members.filter((m) => m.locked).map((m) => ({ playerId: m.playerId, role: m.role, team: i })),
    ) ?? []
  );
}
export function validateLocks(available: Player[], counts: Counts, n: number, locks: Lock[]): string | null {
  const map = playerMap(available),
    seen = new Set<string>(),
    used = new Map<string, number>();
  for (const l of locks) {
    const p = map.get(l.playerId);
    if (!p || !isAvailable(p) || !eligible(p, l.role))
      return 'A locked player is unavailable or no longer eligible. Unlock them before generating.';
    if (l.team >= n)
      return 'A locked player belongs to a team outside the requested team count. Unlock them first.';
    if (seen.has(l.playerId)) return 'A player has conflicting locks.';
    seen.add(l.playerId);
    const k = l.team + ':' + l.role;
    const c = (used.get(k) ?? 0) + 1;
    used.set(k, c);
    if (c > counts[l.role]) return 'Locked players exceed the requested role capacity.';
  }
  return null;
}
function slotMatch(
  players: Player[],
  counts: Counts,
  n: number,
  locks: Lock[],
  rng: () => number,
  max: number,
  randomOrder: boolean,
) {
  const map = playerMap(players),
    lockedIds = new Set(locks.map((l) => l.playerId));
  const slots: Slot[] = [];
  for (let i = 0; i < n; i++)
    for (const r of ROLES)
      for (let j = locks.filter((l) => l.team === i && l.role === r).length; j < counts[r]; j++)
        slots.push({ team: i, role: r });
  const byRole = Object.fromEntries(
    ROLES.map((r) => [
      r,
      players
        .filter((p) => eligible(p, r) && !lockedIds.has(p.id))
        .sort((a, b) => asScore(b, r, max) - asScore(a, r, max)),
    ]),
  ) as Record<Role, Player[]>;
  const order = randomOrder
    ? randomize(slots, rng)
    : [...slots].sort(
        (a, b) =>
          byRole[a.role].length / (counts[a.role] || 1) - byRole[b.role].length / (counts[b.role] || 1),
      );
  const occupants: (string | null)[] = order.map(() => null),
    position = new Map<string, number>();
  for (const r of ROLES) {
    if (randomOrder) byRole[r] = randomize(byRole[r], rng);
    byRole[r].sort((a, b) => Number(b.primaryRole === r) - Number(a.primaryRole === r));
  }
  // Unlocked slots of the same role have identical neighbors. Visit each
  // role once per augmenting path, even for a large full-roster raid.
  function fill(i: number, visited: Set<Role>): boolean {
    const role = order[i].role;
    if (visited.has(role)) return false;
    visited.add(role);
    for (const p of byRole[role]) {
      const old = position.get(p.id);
      if (old === undefined || fill(old, visited)) {
        occupants[i] = p.id;
        position.set(p.id, i);
        return true;
      }
    }
    return false;
  }
  for (let i = 0; i < order.length; i++) fill(i, new Set());
  const groups: Assignment[][] = Array.from({ length: n }, () => []);
  for (const l of locks) groups[l.team].push({ playerId: l.playerId, role: l.role, locked: true });
  order.forEach((s, i) => {
    const id = occupants[i];
    if (id && map.has(id)) groups[s.team].push({ playerId: id, role: s.role, locked: false });
  });
  return groups;
}
export function roleStats(t: Team, players: Map<string, Player>, max: number, r: Role) {
  const m = teamRole(t, r);
  let sum = 0,
    unrated = 0;
  for (const a of m) {
    const p = players.get(a.playerId);
    if (!p) continue;
    if (p.scores[r] === null) unrated++;
    else sum += p.scores[r]!;
  }
  const rated = m.length - unrated;
  return {
    count: m.length,
    avg: rated ? sum / rated : null,
    estimatedAvg: m.length ? (sum + (unrated * max) / 2) / m.length : null,
    unrated,
    missing: Math.max(0, t.target[r] - m.length),
  };
}
export function balanceMetrics(teams: Team[], players: Player[], max: number) {
  const map = playerMap(players);
  const gaps: Counts = { tank: 0, healer: 0, dps: 0 };
  const missing: Counts = { tank: 0, healer: 0, dps: 0 };
  for (const r of ROLES) {
    const stats = teams.map((t) => roleStats(t, map, max, r));
    missing[r] = stats.reduce((s, x) => s + x.missing, 0);
    const avgs = stats.map((s) => s.estimatedAvg ?? 0);
    gaps[r] = avgs.length > 1 ? Math.max(...avgs) - Math.min(...avgs) : 0;
  }
  const total = teams.reduce((s, t) => s + countTotal(t.target), 0);
  const fill = total ? 1 - countTotal(missing) / total : 0;
  return {
    gaps,
    missing,
    rating: Math.max(0, 100 - Math.max(...ROLES.map((r) => (gaps[r] / max) * 100))) * fill,
    fill,
  };
}
// Group membership is independent of team names, order, and assigned roles.
function signature(groups: Assignment[][]) {
  return JSON.stringify(
    groups
      .filter((g) => g.length)
      .map((g) => JSON.stringify(g.map((a) => a.playerId).sort()))
      .sort(),
  );
}
// Match the workspace limits for saved compositions. Headcount only affects Auto.
export function maxGroupCount(size: number) {
  return Math.min(100, Math.floor(1000 / Math.max(1, size)));
}

export function groupPlan(size: number, available: number, requested?: string) {
  const max = maxGroupCount(size);
  const auto = Math.max(1, Math.min(max, Math.floor(available / Math.max(1, size))));
  const count = requested === undefined ? auto : Number(requested);
  const valid = Number.isInteger(count) && count >= 1 && count <= max;
  return { max, auto, count, valid, slots: size * count };
}

export function generateTeams(all: Player[], settings: Settings, opt: GenerationOptions): GenerationResult {
  const players = all.filter(isAvailable),
    map = playerMap(players),
    max = settings.maxScore,
    n = opt.teamCount,
    counts = opt.counts,
    rng = opt.random ?? Math.random;
  if (
    !Number.isInteger(n) ||
    n < 1 ||
    n > maxGroupCount(countTotal(counts)) ||
    ROLES.some((r) => !Number.isInteger(counts[r]) || counts[r] < 0) ||
    countTotal(counts) < 1 ||
    countTotal(counts) > 500
  )
    return {
      composition: null,
      warnings: [],
      error: 'Choose 1–500 slots per team, 1–100 teams and up to 1,000 total slots.',
    };
  if (players.length === 0)
    return {
      composition: null,
      warnings: [],
      error: 'No active, available players. Select players in Guild Roster first.',
    };
  if (map.size !== players.length)
    return { composition: null, warnings: [], error: 'Duplicate player IDs detected.' };
  const locks = locksFrom(opt.previous),
    lockError = validateLocks(players, counts, n, locks);
  if (lockError) return { composition: null, warnings: [], error: lockError };
  const previous = opt.previous ?? opt.history?.[0];
  const priorTeam = new Map<string, number>();
  previous?.teams.forEach((team, i) => team.members.forEach((m) => priorTeam.set(m.playerId, i)));
  const previousSig = previous ? signature(previous.teams.map((t) => t.members)) : '';
  const repeatPenalty = settings.avoidRepeats ? 0.08 : opt.mode === 'shuffle' ? 0.015 : 0;
  const canClass = Object.keys(settings.classMinimums) as (keyof typeof CLASSES)[];
  function objective(groups: Assignment[][]) {
    let loss = 0;
    for (const r of ROLES) {
      if (!counts[r]) continue;
      const averages = groups.map((g) => {
        let sum = 0,
          c = 0;
        for (const a of g)
          if (a.role === r) {
            sum += asScore(map.get(a.playerId)!, r, max) / max;
            c++;
          }
        return c ? sum / c : 0;
      });
      const avg = averages.reduce((s, x) => s + x, 0) / n;
      const spread = Math.max(...averages) - Math.min(...averages);
      loss +=
        (settings.weights[r] / 100) *
        (spread * spread * 3 + averages.reduce((s, x) => s + (x - avg) ** 2, 0) / n);
    }
    for (const g of groups) {
      const classCounts: Record<string, number> = {};
      let repeats = 0;
      const priorCounts = new Map<number, number>();
      for (const a of g) {
        const p = map.get(a.playerId)!;
        classCounts[p.class] = (classCounts[p.class] ?? 0) + 1;
        loss -= (0.015 * asScore(p, a.role, max)) / max / n;
        if (p.primaryRole !== a.role) loss += 0.004 / n;
        if (repeatPenalty) {
          const team = priorTeam.get(a.playerId);
          if (team !== undefined) {
            const count = priorCounts.get(team) ?? 0;
            repeats += count;
            priorCounts.set(team, count + 1);
          }
        }
      }
      const div =
        Object.values(classCounts).reduce((s, c) => s + Math.max(0, c - 1) ** 2, 0) /
        Math.max(1, g.length * g.length);
      const deficit = canClass.reduce(
        (s, c) => s + Math.max(0, (settings.classMinimums[c] ?? 0) - (classCounts[c] ?? 0)),
        0,
      );
      loss += ((settings.weights.diversity / 100) * div) / n + (deficit * 0.3) / n;
      if (g.length > 1) loss += (repeatPenalty * repeats) / ((g.length * (g.length - 1)) / 2) / n;
    }
    return loss;
  }
  const teamIds = Array.from({ length: n }, (_, i) => opt.previous?.teams[i]?.id);
  const taken = new Set(teamIds);
  for (let i = 0; i < n; i++)
    if (!teamIds[i]) {
      let id = 'team-' + (i + 1);
      while (taken.has(id)) id += '-new';
      taken.add(id);
      teamIds[i] = id;
    }
  const toTeams = (g: Assignment[][]): Team[] =>
    g.map((members, i) => ({
      id: teamIds[i]!,
      name: opt.previous?.teams[i]?.name ?? 'Raid ' + (i + 1),
      target: { ...counts },
      members,
    }));
  let best: Assignment[][] | null = null,
    bestLoss = Infinity,
    bestAlt: Assignment[][] | null = null,
    bestAltLoss = Infinity;
  // A local optimum can reproduce the original roster. Retain qualifying
  // intermediate moves too, including slightly costlier substitutions.
  function considerShuffle(groups: Assignment[][], loss: number) {
    if (opt.mode !== 'shuffle' || loss >= bestAltLoss) return;
    const filled = groups.reduce((sum, team) => sum + team.length, 0);
    if ((100 * filled) / (n * countTotal(counts)) < settings.shuffleThreshold) return;
    if (signature(groups) === previousSig) return;
    if (balanceMetrics(toTeams(groups), players, max).rating >= settings.shuffleThreshold) {
      bestAltLoss = loss;
      bestAlt = groups.map((g) => g.slice());
    }
  }
  const restarts = opt.restarts ?? Math.max(6, Math.min(36, Math.floor(1800 / Math.max(1, players.length))));
  for (let attempt = 0; attempt < restarts; attempt++) {
    const groups = slotMatch(players, counts, n, locks, rng, max, attempt > 0);
    let loss = objective(groups);
    considerShuffle(groups, loss);
    const positions = groups.flatMap((g, t) => g.map((a, i) => ({ t, i })).filter(({ i }) => !g[i].locked));
    const assigned = new Set(groups.flatMap((g) => g.map((a) => a.playerId)));
    const bench = players.filter((p) => !assigned.has(p.id));
    const iterations = Math.min(650, Math.max(80, positions.length * 14));
    for (let i = 0; i < iterations && positions.length; i++) {
      const a = positions[Math.floor(rng() * positions.length)],
        x = groups[a.t][a.i];
      const b = positions[Math.floor(rng() * positions.length)],
        y = groups[b.t][b.i];
      if (bench.length && rng() < 0.16) {
        const k = Math.floor(rng() * bench.length),
          p = bench[k];
        if (!eligible(p, x.role)) continue;
        groups[a.t][a.i] = { ...x, playerId: p.id };
        const next = objective(groups);
        considerShuffle(groups, next);
        if (next < loss - 1e-10) {
          loss = next;
          bench[k] = map.get(x.playerId)!;
        } else groups[a.t][a.i] = x;
        continue;
      }
      if (a.t === b.t && x.role === y.role) continue;
      if (!eligible(map.get(y.playerId)!, x.role) || !eligible(map.get(x.playerId)!, y.role)) continue;
      groups[a.t][a.i] = { ...x, playerId: y.playerId };
      groups[b.t][b.i] = { ...y, playerId: x.playerId };
      const next = objective(groups);
      considerShuffle(groups, next);
      if (next < loss - 1e-10) {
        loss = next;
      } else {
        groups[a.t][a.i] = x;
        groups[b.t][b.i] = y;
      }
    }
    // Matching maximizes filled slots first; each candidate has the same cardinality.
    if (loss < bestLoss) {
      bestLoss = loss;
      best = groups;
    }
  }
  let chosen: Assignment[][] = best!;
  const warnings: string[] = [];
  if (opt.mode === 'shuffle') {
    if (bestAlt) chosen = bestAlt;
    else
      warnings.push(
        'No alternative reached the configured balance threshold. Showing the best composition found instead.',
      );
  }
  const teams = toTeams(chosen);
  const composition: Composition = { teams, mode: opt.mode, createdAt: new Date().toISOString() };
  const missing = balanceMetrics(teams, players, max).missing;
  for (const r of ROLES)
    if (missing[r])
      warnings.push(
        'Missing ' + missing[r] + ' ' + ROLE_NAMES[r] + ' slot' + (missing[r] === 1 ? '' : 's') + '.',
      );
  const unassigned = players.length - teams.reduce((s, t) => s + t.members.length, 0);
  if (unassigned)
    warnings.push(unassigned + ' available player' + (unassigned === 1 ? ' is' : 's are') + ' on the bench.');
  for (const t of teams)
    for (const c of canClass) {
      const found = t.members.filter((a) => map.get(a.playerId)?.class === c).length;
      const need = settings.classMinimums[c] ?? 0;
      if (found < need) warnings.push(t.name + ' needs ' + (need - found) + ' more ' + c + '.');
    }
  return { composition, warnings };
}
export function maxCompleteTeams(players: Player[], counts: Counts): number {
  const available = players.filter(isAvailable),
    size = countTotal(counts);
  if (!size) return 0;
  let low = 0,
    high = Math.floor(available.length / size);
  while (low < high) {
    const n = Math.ceil((low + high) / 2);
    const assigned = slotMatch(available, counts, n, [], () => 0.5, 100, false).flat().length;
    if (assigned === n * size) low = n;
    else high = n - 1;
  }
  return low;
}
export function movePlayer(
  comp: Composition,
  players: Player[],
  id: string,
  targetTeam: string | null,
  targetRole?: Role,
  swapId?: string,
): { composition: Composition; error?: string } {
  const map = playerMap(players),
    p = map.get(id),
    source = comp.teams.find((t) => t.members.some((a) => a.playerId === id)),
    a = source?.members.find((a) => a.playerId === id),
    target = comp.teams.find((t) => t.id === targetTeam);
  const fail = (error: string) => ({ composition: comp, error });
  if (!p || !isAvailable(p)) return fail('Player is not available.');
  if (a?.locked) return fail('Unlock this player before moving them.');
  if (targetTeam !== null && !target) return fail('Team not found.');
  if (!target && !source) return fail('Player is already on the bench.');
  const b = swapId ? target?.members.find((m) => m.playerId === swapId) : undefined;
  if (swapId && !b) return fail('Swap target not found.');
  if (b?.playerId === id) return fail('Choose a different player.');
  if (b?.locked) return fail('The target player is locked.');
  const role = b?.role ?? targetRole ?? a?.role ?? p.primaryRole;
  if (target && !eligible(p, role)) return fail(p.name + ' is not eligible for ' + ROLE_NAMES[role] + '.');
  if (b && source && a && !eligible(map.get(b.playerId)!, a.role))
    return fail('Swap would violate role eligibility.');
  const teams = comp.teams.map((t) => ({
    ...t,
    members: t.members.filter((m) => m.playerId !== id && m.playerId !== b?.playerId),
  }));
  const dest = teams.find((t) => t.id === targetTeam),
    orig = teams.find((t) => t.id === source?.id);
  if (dest) {
    if (teamRole(dest, role).length >= dest.target[role])
      return fail('That role is full. Drop onto a player to swap instead.');
    dest.members.push({ playerId: id, role, locked: false });
  }
  if (b && orig && a) {
    if (teamRole(orig, a.role).length >= orig.target[a.role]) return fail('Source role is full.');
    orig.members.push({ playerId: b.playerId, role: a.role, locked: false });
  }
  return { composition: { ...comp, teams } };
}
