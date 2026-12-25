import { describe, it, expect } from 'vitest';
import {
  generateTeams,
  groupPlan,
  balanceMetrics,
  maxCompleteTeams,
  movePlayer,
  roleStats,
} from '../src/balance';
import {
  defaults,
  newPlayer,
  demoPlayers,
  ROLES,
  playerMap,
  eligible,
  teamRole,
  type Player,
  type Counts,
  type Role,
} from '../src/model';
const standard: Counts = { tank: 2, healer: 2, dps: 6 };
const settings = defaults();
const random = () => {
  let x = 42;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
};
function p(n: string, r: Role, score: number, secondary: Role | null = null): Player {
  return {
    ...newPlayer(n, 'Warrior', r),
    secondaryRole: secondary,
    scores: { tank: score, healer: score, dps: score },
  };
}
const gen = (players: Player[], counts = standard, teamCount = 2) =>
  generateTeams(players, settings, { counts, teamCount, mode: 'optimize', random: random(), restarts: 18 });
describe('raid balancing', () => {
  it('fills slots exactly, respects eligibility, uniqueness and improves score balance', () => {
    const players = demoPlayers();
    const result = gen(players);
    const teams = result.composition!.teams;
    expect(teams).toHaveLength(2);
    expect(new Set(teams.flatMap((t) => t.members.map((m) => m.playerId))).size).toBe(20);
    for (const t of teams)
      for (const r of ROLES) {
        expect(teamRole(t, r)).toHaveLength(standard[r]);
        for (const a of teamRole(t, r))
          expect(
            eligible(
              players.find((x) => x.id === a.playerId)!,
              r,
            ),
          ).toBe(true);
      }
    expect(balanceMetrics(teams, players, 100).rating).toBeGreaterThan(90);
  });
  it('reports shortages for incomplete teams without inventing players', () => {
    const players = [p('t', 'tank', 80), p('d', 'dps', 90), p('d2', 'dps', 50)];
    const result = gen(players, standard, 1);
    expect(result.composition!.teams[0].members).toHaveLength(3);
    expect(result.warnings.join(' ')).toContain('Missing 2 Healer');
    expect(balanceMetrics(result.composition!.teams, players, 100).fill).toBeCloseTo(0.3);
  });
  it('uses secondary role matching rather than stranding constrained players', () => {
    const players = [p('hybrid', 'tank', 70, 'healer'), p('t1', 'tank', 90), p('d', 'dps', 80)];
    const counts = { tank: 1, healer: 1, dps: 1 };
    const result = gen(players, counts, 1);
    expect(result.composition!.teams[0].members).toHaveLength(3);
    expect(result.composition!.teams[0].members.find((a) => a.playerId === players[0].id)?.role).toBe(
      'healer',
    );
    expect(maxCompleteTeams(players, counts)).toBe(1);
  });
  it('excludes unavailable and inactive players', () => {
    const players = [
      p('t', 'tank', 88),
      { ...p('disabled', 'tank', 100), active: false },
      { ...p('absent', 'tank', 100), available: false },
    ];
    const result = gen(players, { tank: 2, healer: 0, dps: 0 }, 1);
    expect(result.composition!.teams[0].members).toHaveLength(1);
  });
  it('locks members to original team and role, rejects incompatible capacities', () => {
    const players = demoPlayers();
    const initial = gen(players).composition!;
    const lock = initial.teams[0].members.find((a) => a.role === 'tank')!;
    lock.locked = true;
    const next = generateTeams(players, settings, {
      counts: standard,
      teamCount: 2,
      mode: 'optimize',
      previous: initial,
      random: random(),
      restarts: 8,
    });
    expect(next.composition!.teams[0].members).toContainEqual(lock);
    const blocked = generateTeams(players, settings, {
      counts: { tank: 0, healer: 2, dps: 8 },
      teamCount: 2,
      mode: 'optimize',
      previous: initial,
    });
    expect(blocked.error).toContain('Locked players');
  });
  it('rejects duplicated ids', () => {
    const player = p('one', 'dps', 42);
    expect(gen([player, player], { tank: 0, healer: 0, dps: 2 }, 1).error).toMatch(/Duplicate/);
  });
  it('balances extreme role scores independently', () => {
    const players = [
      p('one', 'tank', 100),
      p('two', 'tank', 98),
      p('three', 'tank', 2),
      p('four', 'tank', 0),
      p('oneH', 'healer', 100),
      p('twoH', 'healer', 95),
      p('threeH', 'healer', 5),
      p('fourH', 'healer', 0),
    ];
    const result = gen(players, { tank: 2, healer: 2, dps: 0 }, 2);
    const metrics = balanceMetrics(result.composition!.teams, players, 100);
    expect(metrics.gaps.tank).toBeLessThanOrEqual(2);
    expect(metrics.gaps.healer).toBeLessThanOrEqual(5);
  });
  it('treats explicit zero distinctly from an unrated score', () => {
    const players = [
      p('zero', 'dps', 0),
      { ...p('unknown', 'dps', 0), scores: { tank: null, healer: null, dps: null } },
    ];
    const result = gen(players, { tank: 0, healer: 0, dps: 1 }, 2);
    expect(balanceMetrics(result.composition!.teams, players, 100).gaps.dps).toBe(50);
  });
  it('prevents overlapping assignments and allows eligible team swaps', () => {
    const players = demoPlayers(),
      comp = gen(players).composition!,
      a = teamRole(comp.teams[0], 'dps')[0],
      b = teamRole(comp.teams[1], 'dps')[0];
    const swapped = movePlayer(comp, players, a.playerId, comp.teams[1].id, 'dps', b.playerId);
    expect(swapped.error).toBeUndefined();
    expect(swapped.composition.teams[1].members.some((m) => m.playerId === a.playerId)).toBe(true);
    expect(swapped.composition.teams[0].members.some((m) => m.playerId === b.playerId)).toBe(true);
    const blocked = movePlayer(comp, players, a.playerId, comp.teams[1].id, 'dps');
    expect(blocked.error).toContain('full');
    a.locked = true;
    expect(movePlayer(comp, players, a.playerId, null).error).toContain('Unlock');
  });
  it('shuffle respects threshold or reports fallback', () => {
    const players = demoPlayers(),
      previous = gen(players).composition!;
    const res = generateTeams(
      players,
      { ...settings, shuffleThreshold: 99.99 },
      { counts: standard, teamCount: 2, previous, mode: 'shuffle', random: random(), restarts: 10 },
    );
    const rating = balanceMetrics(res.composition!.teams, players, 100).rating;
    expect(rating >= 99.99 || res.warnings.some((w) => w.includes('threshold'))).toBe(true);
  });
  it('reports class minimums when impossible', () => {
    const result = generateTeams(
      [p('tank', 'tank', 70)],
      { ...settings, classMinimums: { Paladin: 1 } },
      { counts: { tank: 1, healer: 0, dps: 0 }, teamCount: 1, mode: 'optimize', restarts: 1 },
    );
    expect(result.warnings.join(' ')).toContain('Paladin');
  });
});

describe('templates and capacity', () => {
  it.each([
    [10, 2],
    [10, 3],
    [10, 4],
    [20, 1],
    [20, 2],
    [40, 2],
  ])('fills %i-player raids across %i groups', (size, groups) => {
    const { counts } = settings.templates.find((t) => t.size === size)!;
    const players = ROLES.flatMap((r) =>
      Array.from({ length: groups * counts[r] }, (_, i) => p(r + i, r, i)),
    );
    expect(maxCompleteTeams(players, counts)).toBe(groups);
    const { composition, warnings } = gen(players, counts, groups);
    expect(warnings).toEqual([]);
    expect(composition!.teams).toHaveLength(groups);
    const ids = composition!.teams.flatMap((t) => t.members.map((m) => m.playerId));
    expect(new Set(ids).size).toBe(players.length);
    for (const team of composition!.teams) {
      expect(team.members).toHaveLength(size);
      for (const r of ROLES) expect(teamRole(team, r)).toHaveLength(counts[r]);
    }
  });
  it('allows more groups than the roster can fill and keeps every requested card', () => {
    const players = demoPlayers();
    const plan = groupPlan(10, players.length, '4');
    expect(plan).toMatchObject({ auto: 2, count: 4, slots: 40, valid: true });
    const result = gen(players, standard, plan.count);
    expect(result.composition!.teams).toHaveLength(4);
    expect(balanceMetrics(result.composition!.teams, players, 100).fill).toBe(0.5);
    expect(result.warnings.join(' ')).toContain('Missing');
  });
  it('keeps manual counts independent of headcount and bounds auto to the generation limits', () => {
    expect(groupPlan(20, 60, '1')).toMatchObject({ auto: 3, count: 1, slots: 20 });
    expect(groupPlan(10, 20, '5')).toMatchObject({ count: 5, valid: true });
    expect(groupPlan(40, 1200)).toMatchObject({ count: 25, slots: 1000, valid: true });
    expect(groupPlan(5, 1)).toMatchObject({ count: 1, max: 100 });
    for (const value of ['', '0', '-1', '2.5', '51']) expect(groupPlan(20, 40, value).valid).toBe(false);
  });
  it('finds an augmenting path through two hybrids and counts only full raids', () => {
    const players = [p('one', 'tank', 100, 'healer'), p('two', 'healer', 100, 'dps'), p('three', 'tank', 0)];
    const counts = { tank: 1, healer: 1, dps: 1 };
    expect(maxCompleteTeams(players, counts)).toBe(1);
    players[1].secondaryRole = null;
    expect(maxCompleteTeams(players, counts)).toBe(0);
    expect(gen(players, counts, 1).warnings.join(' ')).toMatch(/Missing 1 DPS/);
  });
  it('reports each shortage and never double-counts a hybrid', () => {
    const players = [p('hybrid', 'tank', 80, 'healer')];
    const result = gen(players, standard, 1);
    expect(result.composition!.teams[0].members).toHaveLength(1);
    for (const role of ['Tank', 'Healer', 'DPS']) expect(result.warnings.join(' ')).toContain(role);
  });
  it('reports measured averages separately from neutral optimization estimates', () => {
    const players = [newPlayer('unknown'), p('zero', 'dps', 0), p('flex', 'tank', 98, 'dps')];
    players[2].scores.dps = 30;
    const team = gen(players, { tank: 0, healer: 0, dps: 3 }, 1).composition!.teams[0];
    expect(roleStats(team, playerMap(players), 100, 'dps')).toMatchObject({
      avg: 15,
      estimatedAvg: 80 / 3,
      unrated: 1,
    });
    expect(players[0].scores.dps).toBeNull();
  });
  it('rejects duplicate locks, unavailable locks and out-of-range teams', () => {
    const players = demoPlayers(),
      previous = gen(players).composition!;
    const lock = previous.teams[1].members[0];
    lock.locked = true;
    const check = (teamCount = 2) =>
      generateTeams(players, settings, { counts: standard, teamCount, previous, mode: 'optimize' }).error;
    expect(check(1)).toMatch(/outside/);
    previous.teams[0].members.push(lock);
    expect(check()).toMatch(/conflicting/);
    previous.teams[0].members.pop();
    players.find((x) => x.id === lock.playerId)!.available = false;
    expect(check()).toMatch(/unavailable/);
  });
  it('substitutes and benches without mutating the original or violating eligibility', () => {
    const players = [p('high', 'dps', 100), p('reserve', 'dps', 20), p('tank', 'tank', 20)];
    const result = gen(players, { tank: 0, healer: 0, dps: 1 }, 1);
    const comp = result.composition!,
      team = comp.teams[0];
    expect(result.warnings.join(' ')).toContain('2 available');
    const first = players[0].id,
      sub = players[1].id;
    expect(movePlayer(comp, players, players[2].id, team.id, 'dps', first).error).toMatch(/eligible/);
    const swapped = movePlayer(comp, players, sub, team.id, 'dps', first).composition;
    expect(swapped.teams[0].members[0].playerId).toBe(sub);
    const benched = movePlayer(swapped, players, sub, null).composition;
    expect(benched.teams[0].members).toHaveLength(0);
    expect(movePlayer(benched, players, first, team.id, 'dps').composition).toEqual(comp);
    expect(team.members[0].playerId).toBe(first);
  });
});

describe('shuffle membership', () => {
  it('changes teammates at the threshold without moving a lock', () => {
    const players = Array.from({ length: 6 }, (_, i) => p('D' + i, 'dps', 70));
    const counts = { tank: 0, healer: 0, dps: 3 };
    const previous = gen(players, counts).composition!;
    const lock = previous.teams[0].members[0];
    lock.locked = true;
    const result = generateTeams(
      players,
      { ...settings, shuffleThreshold: 100, avoidRepeats: true },
      { counts, teamCount: 2, previous, mode: 'shuffle', random: random() },
    );
    const teams = result.composition!.teams;
    expect(result.warnings).toEqual([]);
    expect(teams[0].members).toContainEqual(lock);
    expect(
      teams[0].members.some((m) => !previous.teams[0].members.some((a) => a.playerId === m.playerId)),
    ).toBe(true);
    expect(balanceMetrics(teams, players, 100).rating).toBe(100);
  });
  it('warns if only roles or team ordering could change', () => {
    for (const teamCount of [1, 2]) {
      const players = [p('a', 'tank', 90, 'dps'), p('b', 'tank', 90, 'dps')];
      const counts = { tank: 1, healer: 0, dps: teamCount === 1 ? 1 : 0 };
      const previous = gen(players, counts, teamCount).composition!;
      const res = generateTeams(players, settings, {
        counts,
        teamCount,
        previous,
        mode: 'shuffle',
        random: random(),
      });
      expect(res.warnings.join(' ')).toContain('threshold');
    }
  });
  it('returns a maximum fill fallback if completeness precludes the threshold', () => {
    const players = [p('a', 'tank', 100), p('b', 'tank', 0)];
    const res = generateTeams(players, settings, {
      counts: standard,
      teamCount: 2,
      mode: 'shuffle',
      random: random(),
    });
    expect(res.warnings.join(' ')).toContain('threshold');
    expect(res.composition!.teams.flatMap((t) => t.members)).toHaveLength(2);
  });
});
