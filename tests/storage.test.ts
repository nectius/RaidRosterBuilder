import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  loadState,
  saveState,
  STORAGE_KEY,
  plainText,
  rescalePlayer,
  validateState,
  mergeState,
  raidCSV,
  discordText,
} from '../src/storage';
import { reconcileComposition, initialState, newPlayer, demoPlayers } from '../src/model';
import { generateTeams } from '../src/balance';
describe('backup validation', () => {
  it('validates versioned backups and dual specs', () => {
    const s = initialState();
    s.players = [
      {
        ...newPlayer('Sunwarden', 'Paladin', 'tank'),
        primarySpec: 'Protection',
        secondarySpec: 'Retribution',
        secondaryRole: 'dps',
      },
    ];
    expect(validateState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
  it('rejects malformed classes, duplicate names, and bad scores', () => {
    const s = initialState();
    s.players = [newPlayer('Test')];
    expect(() => validateState({ ...s, version: 2 })).toThrow();
    expect(() => validateState({ ...s, players: [s.players[0], newPlayer('test')] })).toThrow(/Duplicate/);
    expect(() => validateState({ ...s, players: [{ ...s.players[0], class: '__proto__' }] })).toThrow();
    expect(() =>
      validateState({ ...s, players: [{ ...s.players[0], scores: { dps: 200, tank: null, healer: null } }] }),
    ).toThrow();
  });
  it('rejects invalid assignments and validates a real generated composition', () => {
    const s = initialState();
    s.players = demoPlayers();
    s.composition = generateTeams(s.players, s.settings, {
      counts: { tank: 2, healer: 2, dps: 6 },
      teamCount: 2,
      mode: 'optimize',
      restarts: 2,
    }).composition;
    expect(validateState(s).composition).toEqual(s.composition);
    s.composition!.teams[1].members.push(s.composition!.teams[0].members[0]);
    expect(() => validateState(s)).toThrow();
  });
  it('merges existing IDs by case-insensitive name and rescales scores', () => {
    const a = initialState(),
      b = initialState();
    a.players = [newPlayer('Test')];
    b.settings.maxScore = 200;
    b.players = [
      { ...newPlayer('test'), scores: { tank: null, healer: null, dps: 150 } },
      newPlayer('Other'),
    ];
    const m = mergeState(a, b);
    expect(m.players).toHaveLength(2);
    expect(m.players[0].id).toBe(a.players[0].id);
    expect(m.players[0].scores.dps).toBe(75);
  });
  it('exports safely and hides scores', () => {
    const s = initialState();
    const p = { ...newPlayer('=1+1', 'Mage', 'dps'), scores: { tank: null, healer: null, dps: 99 } };
    s.players = [p];
    s.composition = generateTeams(s.players, s.settings, {
      counts: { tank: 0, healer: 0, dps: 1 },
      teamCount: 1,
      mode: 'optimize',
      restarts: 1,
    }).composition;
    expect(raidCSV(s.composition!, s.players, true)).toContain("'=1+1");
    expect(discordText(s.composition!, s.players, true)).not.toContain('99');
    expect(discordText(s.composition!, s.players, false)).toContain('99');
  });
});

function workspace() {
  const s = initialState();
  s.players = [newPlayer('Æther', 'Mage'), newPlayer('Ember', 'Warlock')];
  s.composition = generateTeams(s.players, s.settings, {
    counts: { tank: 0, healer: 0, dps: 2 },
    teamCount: 1,
    mode: 'optimize',
    restarts: 1,
  }).composition;
  s.history = [s.composition!];
  return s;
}

describe('workspace round trips', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('restores a complete replacement including same-role specs, zero and Unicode', () => {
    const s = workspace();
    Object.assign(s.players[0], { primarySpec: 'Arcane', secondarySpec: 'Frost', secondaryRole: 'dps' });
    s.players[0].scores.dps = 0;
    s.composition!.teams[0].members[0].locked = true;
    expect(validateState(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(validateState({ ...s, settings: {} }).settings).toEqual(initialState().settings);
  });
  it('rejects malformed values, duplicate identities and invalid teams', () => {
    const s = workspace(),
      p = s.players[0],
      comp = s.composition!,
      t = comp.teams[0];
    for (const patch of [
      { active: 1 },
      { primaryRole: 'ranged' },
      { secondaryRole: false },
      { available: 'true' },
      { scores: { ...p.scores, dps: -1 } },
      { id: s.players[1].id },
      { name: 'EMBER' },
    ]) {
      expect(() => validateState({ ...s, players: [{ ...p, ...patch }, s.players[1]] })).toThrow();
    }
    for (const patch of [
      { teams: [] },
      { createdAt: 'invalid' },
      { teams: [{ ...t, target: { tank: 1, healer: 0, dps: 1 } }] },
      { teams: [{ ...t, members: [{ ...t.members[0], playerId: 'unknown' }] }] },
    ]) {
      expect(() => validateState({ ...s, composition: { ...comp, ...patch } })).toThrow();
    }
  });
  it('keeps history but removes stale players on restore', () => {
    const s = workspace();
    s.players.pop();
    s.players[0].active = false;
    expect(() => validateState(s)).toThrow();
    const restored = validateState({ ...s, composition: null });
    expect(reconcileComposition(restored.history[0], restored.players)!.teams[0].members).toHaveLength(0);
  });
  it('resolves identities against the original roster even after a rename', () => {
    const s = workspace(),
      incoming = initialState();
    incoming.players = [{ ...s.players[0], name: 'Renamed' }, newPlayer('Æther')];
    expect(() => mergeState(s, incoming)).toThrow(/Multiple/);
    incoming.players = [{ ...s.players[0], name: 'EMBER' }];
    expect(() => mergeState(s, incoming)).toThrow(/Conflicting/);
    expect(s.players[0].name).toBe('Æther');
  });
  it('merges on ID, preserving settings and history while clearing assignments', () => {
    const s = workspace(),
      incoming = initialState();
    incoming.settings.maxScore = 200;
    incoming.players = [{ ...s.players[0], name: 'Renamed', scores: { tank: 0, healer: null, dps: 180 } }];
    const next = mergeState(s, incoming);
    expect(next).toMatchObject({ composition: null, history: s.history, settings: s.settings });
    expect(next.players[0]).toMatchObject({
      name: 'Renamed',
      id: s.players[0].id,
      scores: { tank: 0, healer: null, dps: 90 },
    });
    expect(rescalePlayer(next.players[0], 100, 200)).toEqual(incoming.players[0]);
  });
  it('persists, reports corrupt data without overwriting it and recovers on explicit save', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    });
    expect(loadState().state).toEqual(initialState());
    storage.set(STORAGE_KEY, '{broken');
    expect(loadState().error).toBeTruthy();
    expect(storage.get(STORAGE_KEY)).toBe('{broken');
    const s = workspace();
    saveState(s);
    expect(loadState()).toEqual({ state: s });
  });
  it('reports blocked reads and propagates quota errors to the UI', () => {
    vi.stubGlobal('localStorage', {
      getItem() {
        throw Error('blocked');
      },
      setItem() {
        throw Error('quota');
      },
    });
    expect(loadState().error).toContain('blocked');
    expect(() => saveState(workspace())).toThrow(/quota/);
  });
  it('sanitizes mentions, injected lines, spreadsheet cells and quoted CSV values', () => {
    const s = workspace(),
      c = s.composition!;
    c.teams[0].name = '@everyone\n<@123>';
    s.players[0].name = '  +SUM("x",2)';
    s.players[0].scores.dps = 87;
    expect(discordText(c, s.players, true)).not.toMatch(/@|87|everyone\n/);
    expect(plainText(c, s.players, true)).not.toMatch(/\*\*|@|87/);
    expect(plainText(c, s.players, false)).toContain('87');
    expect(raidCSV(c, s.players, true)).not.toMatch(/Score|87/);
    const csv = raidCSV(c, s.players, false);
    expect(csv).toContain("'@everyone");
    expect(csv).toContain(`'  +SUM(""x"",2)`);
    expect(csv).toContain('"87"');
  });
});
