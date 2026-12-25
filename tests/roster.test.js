// Local-only compatibility check. CI uses anonymous rows with the same role mix.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { maxCompleteTeams, generateTeams } from '../src/balance';
import { initialState, newPlayer } from '../src/model';
import { validateState } from '../src/storage';

const file = process.env.RAIDFORGE_ROSTER;
it(
  file ? 'imports the private level-60 backup' : 'checks readiness for a synthetic 24-character roster',
  () => {
    const raw = file
      ? JSON.parse(readFileSync(file, 'utf8'))
      : {
          ...initialState(),
          players: Array.from({ length: 24 }, (_, i) =>
            newPlayer('Example ' + i, 'Druid', i < 4 ? 'tank' : i < 6 ? 'healer' : 'dps'),
          ),
        };
    const { players, settings } = validateState(raw);
    expect(players).toHaveLength(24);
    if (file) {
      expect(settings.guildName).toBe('Body Count');
      const classes = {};
      for (const p of players) classes[p.class] = (classes[p.class] ?? 0) + 1;
      expect(classes).toEqual({
        Warrior: 3,
        Paladin: 2,
        Hunter: 3,
        Rogue: 3,
        Priest: 2,
        Shaman: 2,
        Mage: 4,
        Warlock: 3,
        Druid: 2,
      });
    }
    for (const [i, p] of players.entries()) {
      expect(['name', 'id', 'class', 'primaryRole'].every((k) => raw.players[i][k] === p[k])).toBe(true);
      expect([p.primarySpec, p.secondarySpec, p.secondaryRole]).toEqual(['', '', null]);
      expect(p.scores).toEqual({ tank: null, healer: null, dps: null });
    }
    expect(['tank', 'healer', 'dps'].map((r) => players.filter((p) => p.primaryRole === r).length)).toEqual([
      4, 2, 18,
    ]);
    expect(settings.templates.map((t) => maxCompleteTeams(players, t.counts))).toEqual([1, 0, 0]);
    const result = generateTeams(players, settings, {
      counts: settings.templates[0].counts,
      mode: 'optimize',
      teamCount: 2,
      restarts: 2,
    });
    expect(result.composition.teams.flatMap((t) => t.members)).toHaveLength(18);
    expect(result.warnings).toContain('Missing 2 Healer slots.');
  },
);
