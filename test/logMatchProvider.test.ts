import { describe, it, expect, vi } from 'vitest';
import { createDataProvider, type DataProviderDeps } from '../src/main/dataProvider';
import { currentRank, rankKey } from '../src/core/rank';
import type { GameRecord } from '../src/core/analytics';
import type { Role } from '../src/core/model';
import type { ManualMatchInput } from '../src/shared/contract';

function harness() {
  const recorded: GameRecord[] = [];
  const deps = {
    recordGame: (g: GameRecord) => { recorded.push(g); },
    getConfig: () => ({ accounts: { main: 'Main' } }),
    notify: vi.fn(),
  } as unknown as DataProviderDeps;
  return { provider: createDataProvider(deps), recorded };
}

const input = (extra: Partial<ManualMatchInput> = {}): ManualMatchInput => ({
  result: 'Win', role: 'damage', map: 'Ilios', gameType: 'Quick Play', ...extra,
});

describe('logMatch — playedAt backfill', () => {
  it('stamps "now" when playedAt is omitted', () => {
    const { provider, recorded } = harness();
    const before = Date.now();
    provider.logMatch(input());
    expect(recorded[0].timestamp).toBeGreaterThanOrEqual(before);
    expect(recorded[0].timestamp).toBeLessThanOrEqual(Date.now());
  });

  it('honours a past playedAt', () => {
    const { provider, recorded } = harness();
    const playedAt = Date.now() - 90 * 60_000;
    provider.logMatch(input({ playedAt }));
    expect(recorded[0].timestamp).toBe(playedAt);
  });

  it('clamps a future playedAt to now (skewed clock cannot poison history)', () => {
    const { provider, recorded } = harness();
    provider.logMatch(input({ playedAt: Date.now() + 3_600_000 }));
    expect(recorded[0].timestamp).toBeLessThanOrEqual(Date.now());
  });
});

describe('logMatch — heroes & comms', () => {
  it('stores the multi-hero list verbatim', () => {
    const { provider, recorded } = harness();
    provider.logMatch(input({ heroes: ['Tracer', 'Widowmaker'] }));
    expect(recorded[0].heroes).toEqual(['Tracer', 'Widowmaker']);
  });

  it('falls back to the legacy single hero', () => {
    const { provider, recorded } = harness();
    provider.logMatch(input({ hero: 'Tracer' }));
    expect(recorded[0].heroes).toEqual(['Tracer']);
  });

  it('prefers heroes over a legacy hero when both are present', () => {
    const { provider, recorded } = harness();
    provider.logMatch(input({ hero: 'Tracer', heroes: ['Genji', 'Sombra'] }));
    expect(recorded[0].heroes).toEqual(['Genji', 'Sombra']);
  });

  it('records no heroes when none are given', () => {
    const { provider, recorded } = harness();
    provider.logMatch(input());
    expect(recorded[0].heroes).toEqual([]);
  });

  it('passes the comms tone through on the mental record', () => {
    const { provider, recorded } = harness();
    provider.logMatch(input({ mental: { comms: 'abusive' } }));
    expect(recorded[0].mental?.comms).toBe('abusive');
  });
});

describe('editMatch — hero list', () => {
  function editHarness(game: GameRecord) {
    const patches: Array<Partial<GameRecord>> = [];
    const deps = {
      history: {
        all: () => [game],
        editManual: (_id: string, patch: Partial<GameRecord>) => { patches.push(patch); },
      },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    return { provider: createDataProvider(deps), patches };
  }
  const manualGame = (heroes: string[]): GameRecord => ({
    matchId: 'manual-1', timestamp: 1, account: 'Main', role: 'damage', map: 'Ilios',
    result: 'Win', gameType: 'Competitive', source: 'manual', heroes,
  });

  it('edits the full multi-hero list without collapsing to the first hero', () => {
    const { provider, patches } = editHarness(manualGame(['Tracer', 'Genji']));
    provider.editMatch({ matchId: 'manual-1', heroes: ['Sombra', 'Sojourn', 'Ashe'] });
    expect(patches[0].heroes).toEqual(['Sombra', 'Sojourn', 'Ashe']);
  });

  it('clears the hero list with an empty array', () => {
    const { provider, patches } = editHarness(manualGame(['Tracer']));
    provider.editMatch({ matchId: 'manual-1', heroes: [] });
    expect(patches[0].heroes).toEqual([]);
  });

  it('still honours the legacy single hero field', () => {
    const { provider, patches } = editHarness(manualGame(['Tracer']));
    provider.editMatch({ matchId: 'manual-1', hero: 'Widowmaker' });
    expect(patches[0].heroes).toEqual(['Widowmaker']);
  });

  it('sets performance, and null clears it', () => {
    const { provider, patches } = editHarness(manualGame(['Tracer']));
    provider.editMatch({ matchId: 'manual-1', performance: 65 });
    expect(patches[0].performance).toBe(65);
    provider.editMatch({ matchId: 'manual-1', performance: null });
    expect(patches[1].performance).toBeNull();
  });

  it('stores a played-time correction on any match, and null drops it', () => {
    const gep: GameRecord = { ...manualGame(['Cassidy']), matchId: 'gep-1', source: 'gep' };
    const { provider, patches } = editHarness(gep);
    provider.editMatch({ matchId: 'gep-1', playedMinutes: 20.1 });
    expect(patches[0].playedMinutesOverride).toBe(20.1);
    provider.editMatch({ matchId: 'gep-1', playedMinutes: null });
    expect(patches[1].playedMinutesOverride).toBeNull();
  });

  it('ignores an implausible played time, and leaves it untouched when omitted', () => {
    const { provider, patches } = editHarness(manualGame(['Tracer']));
    provider.editMatch({ matchId: 'manual-1', playedMinutes: 0 });
    provider.editMatch({ matchId: 'manual-1', playedMinutes: 600 });
    provider.editMatch({ matchId: 'manual-1', map: 'Nepal' });
    for (const p of patches) expect(p).not.toHaveProperty('playedMinutesOverride');
  });

  it('leaves performance untouched when omitted', () => {
    const { provider, patches } = editHarness(manualGame(['Tracer']));
    provider.editMatch({ matchId: 'manual-1', map: 'Nepal' });
    expect(patches[0]).not.toHaveProperty('performance');
  });
});

describe('editMatch — review/flags sync', () => {
  function editHarness(game: GameRecord) {
    const patches: Array<Partial<GameRecord>> = [];
    const deps = {
      history: {
        all: () => [game],
        editManual: (_id: string, patch: Partial<GameRecord>) => { patches.push(patch); },
      },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    return { provider: createDataProvider(deps), patches };
  }
  const flagsOnlyReviewedGame = (): GameRecord => ({
    matchId: 'manual-1', timestamp: 1, account: 'Main', role: 'damage', map: 'Ilios',
    result: 'Win', gameType: 'Competitive', source: 'manual', heroes: [],
    mental: { tilt: true },
    review: { at: 1, grades: {}, flags: { tilt: true } },
  });

  it('re-stamps review.flags alongside mental on an already-reviewed match, even with no grades in the edit', () => {
    // Regression: a flags-only review (no grades) previously left review.flags
    // stale on a flags-only edit, so the old flag resurrected on the merged read.
    const { provider, patches } = editHarness(flagsOnlyReviewedGame());
    provider.editMatch({ matchId: 'manual-1', mental: { tilt: false } });
    expect(patches[0].mental).toEqual({ tilt: false });
    expect(patches[0].review).toMatchObject({ grades: {}, flags: { tilt: false } });
  });

  it('preserves existing review grades when re-stamping flags with no new grades', () => {
    const game = flagsOnlyReviewedGame();
    game.review = { at: 1, grades: { 't-1': 'hit' }, flags: { tilt: true } };
    const { provider, patches } = editHarness(game);
    provider.editMatch({ matchId: 'manual-1', mental: { tilt: false } });
    expect(patches[0].review).toMatchObject({ grades: { 't-1': 'hit' }, flags: { tilt: false } });
  });

  it('does not create a review on an unreviewed match edited with no grades', () => {
    const unreviewedGame: GameRecord = {
      matchId: 'manual-1', timestamp: 1, account: 'Main', role: 'damage', map: 'Ilios',
      result: 'Win', gameType: 'Competitive', source: 'manual', heroes: ['Tracer'],
    };
    const { provider, patches } = editHarness(unreviewedGame);
    provider.editMatch({ matchId: 'manual-1', mental: { tilt: true } });
    expect(patches[0]).not.toHaveProperty('review');
  });
});

describe('rankEntryPreview — "I ended at this rank" translated to a ±%', () => {
  type Anchor = { account: string; role: Role; tier: string; division: number; progressPct: number; setAt: number };
  function rankHarness(game: GameRecord, seed: Anchor[] = []) {
    const patches: Array<Partial<GameRecord>> = [];
    const store: Record<string, Anchor> = {};
    for (const a of seed) store[rankKey(a.account, a.role)] = a;
    const deps = {
      history: { all: () => [game], editManual: (_id: string, patch: Partial<GameRecord>) => { patches.push(patch); } },
      rankAnchors: {
        get: (account: string, role: Role) => store[rankKey(account, role)],
        map: () => Object.fromEntries(Object.entries(store).map(([k, a]) =>
          [k, { tier: a.tier, division: a.division, progressPct: a.progressPct, setAt: a.setAt }])),
        set: (rec: Anchor) => { store[rankKey(rec.account, rec.role)] = rec; return rec; },
      },
      // The rank-before now honours the open-placement-run mask, like every
      // other rank surface. No runs here, so nothing is masked.
      placements: { allRuns: () => [] },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    return { provider: createDataProvider(deps), patches, store };
  }
  const compGame = (role: Role = 'damage', timestamp = 1000): GameRecord => ({
    matchId: 'm-set', timestamp, account: 'Main', role, map: 'Ilios',
    result: 'Loss', gameType: 'Competitive', source: 'manual', heroes: [],
  });

  it('translates the entered rank into the ±% the player would have typed', () => {
    // Anchor at the match instant → rank-before = the anchor (Gold 3 40%).
    const { provider } = rankHarness(compGame(), [
      { account: 'Main', role: 'damage', tier: 'Gold', division: 3, progressPct: 40, setAt: 1000 },
    ]);
    // Entered Gold 2 10% (=1310 pts) − Gold 3 40% (=1240 pts) = +70.
    expect(provider.rankEntryPreview({
      account: 'Main', role: 'damage', timestamp: 1000, rank: { tier: 'Gold', division: 2, progressPct: 10 },
    })).toEqual({ anchored: true, srDelta: 70 });
  });

  it('measures against the ladder named in the input, not another role', () => {
    const { provider } = rankHarness(compGame('damage'), [
      { account: 'Main', role: 'damage', tier: 'Gold', division: 3, progressPct: 40, setAt: 1000 },
      { account: 'Main', role: 'tank', tier: 'Platinum', division: 2, progressPct: 30, setAt: 1000 },
    ]);
    // Against the TANK anchor (Plat 2 30% = 1830): entered Plat 2 50% (=1850) = +20.
    // Diffing against damage's 1240 would give +610 — a rank track is per role.
    expect(provider.rankEntryPreview({
      account: 'Main', role: 'tank', timestamp: 1000, rank: { tier: 'Platinum', division: 2, progressPct: 50 },
    })).toEqual({ anchored: true, srDelta: 20 });
  });

  it('reports an unanchored track instead of a fabricated zero', () => {
    const { provider } = rankHarness(compGame('damage'), []);
    // There is no rank-before to measure against; the caller must offer to set
    // the starting rank rather than show "+0%".
    expect(provider.rankEntryPreview({
      account: 'Main', role: 'tank', timestamp: 1000, rank: { tier: 'Diamond', division: 3, progressPct: 50 },
    })).toEqual({ anchored: false });
  });

  it('writes nothing — no anchor, no match patch', () => {
    const { provider, patches, store } = rankHarness(compGame('damage'), []);
    provider.rankEntryPreview({
      account: 'Main', role: 'damage', timestamp: 1000, rank: { tier: 'Gold', division: 2, progressPct: 10 },
    });
    expect(Object.keys(store)).toHaveLength(0);
    expect(patches).toHaveLength(0);
  });

  it('a match carrying the translated delta lands on exactly the entered rank', () => {
    // The whole promise of the mode, asserted rather than described: enter a
    // rank, submit the delta it produced, and the computed rank must equal what
    // was entered.
    const anchors = { [rankKey('Main', 'damage')]: { tier: 'Gold', division: 3, progressPct: 40, setAt: 1000 } };
    const match = { ...compGame('damage', 2000) };
    const { provider } = rankHarness(match, [
      { account: 'Main', role: 'damage', tier: 'Gold', division: 3, progressPct: 40, setAt: 1000 },
    ]);
    const entered = { tier: 'Gold', division: 2, progressPct: 10 };
    const preview = provider.rankEntryPreview({ account: 'Main', role: 'damage', timestamp: 2000, rank: entered });
    if (!preview.anchored) throw new Error('expected an anchored track');

    const after = currentRank([{ ...match, srDelta: preview.srDelta }], anchors, 'Main', 'damage');
    expect(after).toMatchObject(entered);
  });
});

describe('editMatch — auto-tracked (GEP) game facts', () => {
  function editHarness(game: GameRecord) {
    const patches: Array<Partial<GameRecord>> = [];
    const deps = {
      history: {
        all: () => [game],
        editManual: (_id: string, patch: Partial<GameRecord>) => { patches.push(patch); },
      },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    return { provider: createDataProvider(deps), patches };
  }
  const gepGame = (extra: Partial<GameRecord> = {}): GameRecord => ({
    matchId: 'gep-1', timestamp: 1, account: 'Main', role: 'damage', map: 'Ilios',
    result: 'Loss', gameType: 'Competitive', source: 'gep', heroes: ['Tracer'], ...extra,
  });

  it('applies a corrected result on an auto-tracked match (previously locked)', () => {
    const { provider, patches } = editHarness(gepGame());
    provider.editMatch({ matchId: 'gep-1', result: 'Win' });
    expect(patches[0].result).toBe('Win');
  });

  it('applies corrected map/role/heroes on an auto-tracked match', () => {
    const { provider, patches } = editHarness(gepGame());
    provider.editMatch({ matchId: 'gep-1', map: 'Nepal', role: 'support', heroes: ['Ana', 'Kiriko'] });
    expect(patches[0]).toMatchObject({ map: 'Nepal', role: 'support', heroes: ['Ana', 'Kiriko'] });
  });

  it('stamps factsEditedAt when a game fact actually changes on an auto-tracked match', () => {
    const { provider, patches } = editHarness(gepGame());
    const before = Date.now();
    provider.editMatch({ matchId: 'gep-1', result: 'Win' });
    expect(typeof patches[0].factsEditedAt).toBe('number');
    expect(patches[0].factsEditedAt!).toBeGreaterThanOrEqual(before);
  });

  it('does NOT stamp factsEditedAt when the edit leaves every game fact unchanged', () => {
    const { provider, patches } = editHarness(gepGame());
    // Same result/map/role/heroes as stored — only a manual-layer field moves.
    provider.editMatch({
      matchId: 'gep-1', result: 'Loss', map: 'Ilios', role: 'damage', heroes: ['Tracer'],
      mental: { tilt: true },
    });
    expect(patches[0]).not.toHaveProperty('factsEditedAt');
  });

  it('treats a hero-list reorder (same members) as no fact change', () => {
    const { provider, patches } = editHarness(gepGame({ heroes: ['Tracer', 'Genji'] }));
    provider.editMatch({ matchId: 'gep-1', heroes: ['Genji', 'Tracer'] });
    expect(patches[0].heroes).toEqual(['Genji', 'Tracer']);
    expect(patches[0]).not.toHaveProperty('factsEditedAt');
  });

  it('never stamps factsEditedAt on a manual match, even when facts change', () => {
    const manual: GameRecord = {
      matchId: 'manual-1', timestamp: 1, account: 'Main', role: 'damage', map: 'Ilios',
      result: 'Loss', gameType: 'Competitive', source: 'manual', heroes: ['Tracer'],
    };
    const { provider, patches } = editHarness(manual);
    provider.editMatch({ matchId: 'manual-1', result: 'Win' });
    expect(patches[0].result).toBe('Win');
    expect(patches[0]).not.toHaveProperty('factsEditedAt');
  });
});

describe('logMatch — performance', () => {
  it('stores a performance rating when given', () => {
    const { provider, recorded } = harness();
    provider.logMatch(input({ performance: 88 }));
    expect(recorded[0].performance).toBe(88);
  });

  it('omits performance when not given', () => {
    const { provider, recorded } = harness();
    provider.logMatch(input());
    expect(recorded[0].performance).toBeUndefined();
  });
});

describe('saveReview — performance', () => {
  function reviewHarness() {
    const reviews: Array<{ matchId: string; grades: unknown; flags: unknown }> = [];
    const patches: Array<{ matchId: string; patch: Partial<GameRecord> }> = [];
    const deps = {
      history: {
        setReview: (matchId: string, review: { grades: unknown; flags: unknown }) => {
          reviews.push({ matchId, ...review });
          return true; // a known match id, in these cases — the real store's own success case
        },
        editManual: (matchId: string, patch: Partial<GameRecord>) => { patches.push({ matchId, patch }); },
        // Empty history: saving a ±% also snapshots `rankAtStart`, which reads
        // the match back out to find its track. With no match to find that is a
        // no-op, which is exactly what these SR-persistence cases want.
        all: () => [],
      },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    return { provider: createDataProvider(deps), reviews, patches };
  }

  it('patches performance alongside the review when given', () => {
    const { provider, patches } = reviewHarness();
    provider.saveReview({ matchId: 'm1', grades: {}, flags: {}, performance: 40 });
    expect(patches).toEqual([{ matchId: 'm1', patch: { performance: 40 } }]);
  });

  it('does not touch performance when omitted', () => {
    const { provider, patches } = reviewHarness();
    provider.saveReview({ matchId: 'm1', grades: {}, flags: {} });
    expect(patches).toEqual([]);
  });
});

describe('saveReview — SR %', () => {
  // Stores a mutable game and applies editManual patches with the store's real
  // semantics (null deletes the key, undefined is ignored) so we can assert the
  // stored game's srDelta after the review save.
  function reviewHarness(game: GameRecord) {
    const deps = {
      history: {
        setReview: () => true,
        editManual: (_id: string, patch: Partial<GameRecord>) => {
          const target = game as unknown as Record<string, unknown>;
          for (const [k, v] of Object.entries(patch)) {
            if (v === null) delete target[k];
            else if (v !== undefined) target[k] = v;
          }
        },
        all: () => [game],
      },
      // Saving a ±% also snapshots `rankAtStart`. With no rank anchor on the
      // track there is nothing to snapshot from, so it stays absent — leaving
      // these cases free to assert srDelta alone. That "no anchor, no snapshot"
      // rule has its own coverage in test/rankAtStart.test.ts.
      rankAnchors: { map: () => ({}) },
      placements: { allRuns: () => [] },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    return { provider: createDataProvider(deps), game };
  }
  const compGame = (extra: Partial<GameRecord> = {}): GameRecord => ({
    matchId: 'm1', timestamp: 1, account: 'Main', role: 'damage', map: 'Ilios',
    result: 'Win', gameType: 'Competitive', heroes: ['Tracer'], ...extra,
  });

  it('persists a set SR % onto the match', () => {
    const { provider, game } = reviewHarness(compGame());
    provider.saveReview({ matchId: 'm1', grades: {}, flags: {}, srDelta: 22 });
    expect(game.srDelta).toBe(22);
  });

  it('clears an existing SR % when null is sent', () => {
    const { provider, game } = reviewHarness(compGame({ srDelta: 30 }));
    provider.saveReview({ matchId: 'm1', grades: {}, flags: {}, srDelta: null });
    expect(game.srDelta).toBeUndefined();
  });

  it('leaves an existing SR % unchanged when srDelta is omitted', () => {
    const { provider, game } = reviewHarness(compGame({ srDelta: 30 }));
    provider.saveReview({ matchId: 'm1', grades: {}, flags: {} });
    expect(game.srDelta).toBe(30);
  });
});

describe('editMatch / saveReview — an unknown (demo) match id never silently succeeds (F3)', () => {
  it('editMatch reports saved: false and never patches when the match id is not in real history', () => {
    const patches: Array<Partial<GameRecord>> = [];
    const deps = {
      history: {
        all: () => [], // a demo game is never in real history
        editManual: (_id: string, patch: Partial<GameRecord>) => { patches.push(patch); },
      },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    const provider = createDataProvider(deps);
    expect(provider.editMatch({ matchId: 'demo-1', result: 'Win' })).toEqual({ saved: false });
    expect(patches).toEqual([]);
  });

  it('editMatch reports saved: true and patches when the match id IS real', () => {
    const manualGame: GameRecord = {
      matchId: 'manual-1', timestamp: 1, account: 'Main', role: 'damage', map: 'Ilios',
      result: 'Win', gameType: 'Competitive', source: 'manual', heroes: [],
    };
    const patches: Array<Partial<GameRecord>> = [];
    const deps = {
      history: {
        all: () => [manualGame],
        editManual: (_id: string, patch: Partial<GameRecord>) => { patches.push(patch); },
      },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    const provider = createDataProvider(deps);
    expect(provider.editMatch({ matchId: 'manual-1', result: 'Loss' })).toEqual({ saved: true });
    expect(patches).toEqual([{ result: 'Loss' }]);
  });

  it('saveReview reports saved: false and never touches the manual layer when the id is unknown to real history', () => {
    const patches: Array<{ matchId: string; patch: Partial<GameRecord> }> = [];
    const deps = {
      history: {
        setReview: () => false, // the real store's own "unknown id" case
        editManual: (matchId: string, patch: Partial<GameRecord>) => { patches.push({ matchId, patch }); },
        all: () => [],
      },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    const provider = createDataProvider(deps);
    expect(provider.saveReview({ matchId: 'demo-1', grades: {}, flags: {}, performance: 80, srDelta: 22 }))
      .toEqual({ saved: false });
    expect(patches).toEqual([]);
  });

  it('saveReview reports saved: true when the id is known', () => {
    const deps = {
      history: {
        setReview: () => true,
        editManual: () => {},
        all: () => [],
      },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    const provider = createDataProvider(deps);
    expect(provider.saveReview({ matchId: 'm1', grades: {}, flags: {} })).toEqual({ saved: true });
  });
});

describe('mostPlayedHeroes', () => {
  it('ranks per account/role over the full history', () => {
    const games: GameRecord[] = [
      { matchId: '1', timestamp: 1, account: 'Main', role: 'damage', map: 'Ilios', result: 'Win', gameType: 'Competitive', heroes: ['Tracer'] },
      { matchId: '2', timestamp: 2, account: 'Main', role: 'damage', map: 'Ilios', result: 'Win', gameType: 'Competitive', heroes: ['Tracer'] },
      { matchId: '3', timestamp: 3, account: 'Main', role: 'damage', map: 'Ilios', result: 'Loss', gameType: 'Competitive', heroes: ['Genji'] },
    ];
    const deps = {
      history: { all: () => games },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    const provider = createDataProvider(deps);
    // openQ aggregates across every recorded role for the account, and damage6
    // pools the 5v5 damage games — here the same games, all three logged as damage.
    expect(provider.mostPlayedHeroes()).toEqual({
      Main: { damage: ['Tracer', 'Genji'], openQ: ['Tracer', 'Genji'], damage6: ['Tracer', 'Genji'] },
    });
  });

  it('returns an empty object for no history', () => {
    const deps = {
      history: { all: () => [] },
      getConfig: () => ({ accounts: { main: 'Main' } }),
    } as unknown as DataProviderDeps;
    expect(createDataProvider(deps).mostPlayedHeroes()).toEqual({});
  });
});
