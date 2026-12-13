import { describe, it, expect } from 'vitest';
import { createMatchPipeline, type MatchPipelineDeps } from '../src/main/matchPipeline';
import type { AppConfig } from '../src/main/config';
import type { GameRecord } from '../src/core/analytics';
import type { MatchRecord, Result } from '../src/core/model';
import type { PendingChangedPayload } from '../src/shared/contract';

/** A full AppConfig for the pipeline's getConfig() dep — no Electron involved. */
function appConfig(p: Partial<AppConfig> = {}): AppConfig {
  return {
    overwatchGameId: 10844,
    runAtLogin: false,
    sensor: 'gep',
    notion: { gametrackerDatabaseId: '', mapsDatabaseId: '', gametrackerUrl: '' },
    accounts: { 'Player#1234': 'Main' },
    mapAliases: {},
    breakReminder: { enabled: true, afterLosses: 2 },
    ...p,
  };
}

function game(p: Partial<GameRecord> & { matchId: string; result: Result }): GameRecord {
  return {
    timestamp: Date.now(),
    account: 'Main',
    role: 'damage',
    map: 'Ilios',
    gameType: 'Competitive',
    heroes: ['Tracer'],
    ...p,
  };
}

/** An aggregated capture record that matchToGame can fully resolve. */
function capturedMatch(matchId: string): MatchRecord {
  return {
    matchId,
    battleTag: 'Player#1234',
    mapName: 'Ilios',
    outcome: 'victory',
    queueType: 'role',
    heroRole: 'damage',
    gameType: 'competitive',
    heroes: ['Tracer'],
    endedAt: 1_000,
  };
}

/**
 * A played competitive match GEP delivered WITHOUT an outcome — matchToGame
 * returns null for it (no win/loss), so the pipeline must hold it as pending.
 */
function noOutcomeMatch(matchId: string, over: Partial<MatchRecord> = {}): MatchRecord {
  const { outcome: _drop, ...rest } = capturedMatch(matchId);
  return { ...rest, ...over };
}

/** In-memory stand-in for the HistoryStore slice the pipeline needs (incl. the pending store). */
function fakeHistory() {
  const games: GameRecord[] = [];
  const pending: MatchRecord[] = [];
  return {
    games,
    pending,
    add(g: GameRecord): boolean {
      if (games.some((x) => x.matchId === g.matchId)) return false;
      games.push(g);
      return true;
    },
    all(): GameRecord[] {
      return [...games];
    },
    addPending(rec: MatchRecord): boolean {
      if (pending.some((x) => x.matchId === rec.matchId)) return false;
      pending.push(rec);
      return true;
    },
    takePending(matchId: string): MatchRecord | undefined {
      const idx = pending.findIndex((x) => x.matchId === matchId);
      return idx < 0 ? undefined : pending.splice(idx, 1)[0];
    },
    removePending(matchId: string): boolean {
      const idx = pending.findIndex((x) => x.matchId === matchId);
      if (idx < 0) return false;
      pending.splice(idx, 1);
      return true;
    },
  };
}

/** Drive createMatchPipeline with plain-object fakes and record every side effect. */
function harness(config: AppConfig = appConfig(), over: Partial<MatchPipelineDeps> = {}) {
  const history = fakeHistory();
  const notifications: Array<{ title: string; body: string }> = [];
  const logged: Array<{ matchId: string; account: string; configured: boolean }> = [];
  let pendingSignals = 0;
  const pendingPayloads: Array<PendingChangedPayload | undefined> = [];
  const deps: MatchPipelineDeps = {
    history,
    aggregator: { handle: () => null },
    getConfig: () => config,
    notify: (title, body) => {
      notifications.push({ title, body });
    },
    log: () => {},
    onGameLogged: (payload) => {
      logged.push(payload);
    },
    onPendingChanged: (payload) => {
      pendingSignals++;
      pendingPayloads.push(payload);
    },
    ...over,
  };
  return {
    pipeline: createMatchPipeline(deps),
    history,
    notifications,
    logged,
    pendingSignals: () => pendingSignals,
    pendingPayloads,
  };
}

describe('createMatchPipeline — recordGame dedupe', () => {
  it('adds a new game and returns false without double-adding on a duplicate matchId', () => {
    const { pipeline, history } = harness();
    expect(pipeline.recordGame(game({ matchId: 'm-1', result: 'Win' }))).toBe(true);
    expect(pipeline.recordGame(game({ matchId: 'm-1', result: 'Loss' }))).toBe(false);
    expect(history.games).toHaveLength(1);
    expect(history.games[0].result).toBe('Win'); // the duplicate never replaced the original
  });
});

describe('createMatchPipeline — break reminder', () => {
  it('notifies after the configured loss streak, holds cadence, and re-arms after a win', () => {
    const { pipeline, notifications } = harness();

    pipeline.recordGame(game({ matchId: 'l-1', result: 'Loss', timestamp: 1_000 }));
    expect(notifications).toHaveLength(0);
    pipeline.recordGame(game({ matchId: 'l-2', result: 'Loss', timestamp: 2_000 }));
    expect(notifications).toHaveLength(1);
    expect(notifications[0].title).toBe('Time for a break?');
    expect(notifications[0].body).toContain('2 losses in a row');

    // Re-fire cadence is every further afterLosses losses: quiet at 3, again at 4.
    pipeline.recordGame(game({ matchId: 'l-3', result: 'Loss', timestamp: 3_000 }));
    expect(notifications).toHaveLength(1);
    pipeline.recordGame(game({ matchId: 'l-4', result: 'Loss', timestamp: 4_000 }));
    expect(notifications).toHaveLength(2);

    // A win re-arms the reminder; a fresh loss streak fires again at the threshold.
    pipeline.recordGame(game({ matchId: 'w-1', result: 'Win', timestamp: 5_000 }));
    pipeline.recordGame(game({ matchId: 'l-5', result: 'Loss', timestamp: 6_000 }));
    expect(notifications).toHaveLength(2);
    pipeline.recordGame(game({ matchId: 'l-6', result: 'Loss', timestamp: 7_000 }));
    expect(notifications).toHaveLength(3);
  });

  it('holds its fired state across calls — a Draw mid-streak does not re-fire', () => {
    // A Draw is excluded from streak(), so the loss count stays at the fired
    // threshold. Only the closure-held reminderState (firedAtCount) prevents a
    // re-fire here — this fails if the pipeline resets its state per call.
    const { pipeline, notifications } = harness();
    pipeline.recordGame(game({ matchId: 'l-1', result: 'Loss', timestamp: 1_000 }));
    pipeline.recordGame(game({ matchId: 'l-2', result: 'Loss', timestamp: 2_000 }));
    expect(notifications).toHaveLength(1);
    pipeline.recordGame(game({ matchId: 'd-1', result: 'Draw', timestamp: 3_000 }));
    expect(notifications).toHaveLength(1);
  });

  it('never notifies when the reminder is disabled', () => {
    const { pipeline, notifications } = harness(
      appConfig({ breakReminder: { enabled: false, afterLosses: 2 } }),
    );
    pipeline.recordGame(game({ matchId: 'l-1', result: 'Loss', timestamp: 1_000 }));
    pipeline.recordGame(game({ matchId: 'l-2', result: 'Loss', timestamp: 2_000 }));
    pipeline.recordGame(game({ matchId: 'l-3', result: 'Loss', timestamp: 3_000 }));
    expect(notifications).toHaveLength(0);
  });
});

describe('createMatchPipeline — competitive capture gate', () => {
  it('drops a quick-play or arcade GEP match before it reaches history', () => {
    const { pipeline, history, notifications } = harness();
    expect(pipeline.recordGame(game({ matchId: 'qp-1', result: 'Win', gameType: 'Unranked' }))).toBe(false);
    expect(pipeline.recordGame(game({ matchId: 'ar-1', result: 'Win', gameType: 'Arcade' }))).toBe(false);
    expect(history.games).toHaveLength(0);
    expect(notifications).toHaveLength(0); // dropped before the break-reminder streak check
  });

  it('writes a competitive GEP match', () => {
    const { pipeline, history } = harness();
    expect(pipeline.recordGame(game({ matchId: 'c-1', result: 'Win', gameType: 'Competitive' }))).toBe(true);
    expect(history.games).toHaveLength(1);
    expect(history.games[0].matchId).toBe('c-1');
  });

  it('always writes a manual log, which is forced competitive', () => {
    const { pipeline, history } = harness();
    expect(pipeline.recordGame(game({ matchId: 'manual-1', result: 'Win', gameType: 'Competitive' }))).toBe(true);
    expect(history.games).toHaveLength(1);
  });

  it('drops a non-competitive match delivered through addMatch (feed path)', () => {
    const { pipeline, history } = harness();
    pipeline.addMatch({ ...capturedMatch('gep-qp'), gameType: 'quickplay' });
    expect(history.games).toHaveLength(0);
  });
});

describe('createMatchPipeline — onGameLogged (F4)', () => {
  it('fires once per newly recorded match with the account and its configured status', () => {
    const { pipeline, logged } = harness(); // config maps Player#1234 → Main
    pipeline.recordGame(game({ matchId: 'c-1', result: 'Win', account: 'Main' }));
    expect(logged).toEqual([{ matchId: 'c-1', account: 'Main', configured: true, role: 'damage', source: 'gep' }]);
  });

  it('marks an unmapped account as not configured', () => {
    const { pipeline, logged } = harness();
    pipeline.recordGame(game({ matchId: 'c-1', result: 'Win', account: 'Rando#4521' }));
    expect(logged).toEqual([{ matchId: 'c-1', account: 'Rando#4521', configured: false, role: 'damage', source: 'gep' }]);
  });

  it('does not fire for a dropped (non-competitive) match or a duplicate', () => {
    const { pipeline, logged } = harness();
    pipeline.recordGame(game({ matchId: 'qp', result: 'Win', gameType: 'Unranked' }));
    pipeline.recordGame(game({ matchId: 'c-1', result: 'Win', account: 'Main' }));
    pipeline.recordGame(game({ matchId: 'c-1', result: 'Loss', account: 'Main' })); // duplicate id
    expect(logged.map((p) => p.matchId)).toEqual(['c-1']);
  });

  it('resolves a captured live match through addMatch and announces it', () => {
    const { pipeline, logged } = harness();
    pipeline.addMatch(capturedMatch('gep-1')); // battleTag Player#1234 → Main
    expect(logged).toEqual([{ matchId: 'gep-1', account: 'Main', configured: true, role: 'damage', source: 'gep' }]);
  });

  it('reports the track and the source, so the renderer can raise the placement offer', () => {
    // The shell only raises the offer for `source: 'gep'` — the log form asks
    // for its own manual saves — so the manual/gep split is load-bearing, not
    // decoration. `sourceOf` falls back to the `manual`-prefixed matchId.
    const { pipeline, logged } = harness();
    pipeline.recordGame(game({ matchId: 'manual-9', result: 'Win', account: 'Main', role: 'tank' }));
    expect(logged).toEqual([
      { matchId: 'manual-9', account: 'Main', configured: true, role: 'tank', source: 'manual' },
    ]);
  });
});

describe('createMatchPipeline — addMatch', () => {
  it('resolves the record into history exactly once, ignoring a duplicate', () => {
    const { pipeline, history } = harness();

    pipeline.addMatch(capturedMatch('gep-1'));
    expect(history.games).toHaveLength(1);
    expect(history.games[0]).toMatchObject({ matchId: 'gep-1', result: 'Win', account: 'Main' });

    pipeline.addMatch(capturedMatch('gep-1'));
    expect(history.games).toHaveLength(1);
  });
});

describe('createMatchPipeline — uncertain matches held for Review', () => {
  it('holds a played competitive match with no GEP outcome (never in history), and notifies', () => {
    const { pipeline, history, notifications } = harness();

    pipeline.addMatch(noOutcomeMatch('gep-no-result'));

    // matchToGame yields null (no win/loss) → the match is held, not dropped.
    expect(history.games).toHaveLength(0);
    expect(history.pending.map((r) => r.matchId)).toEqual(['gep-no-result']);
    // The user is told the match needs review, with the confirm-or-dismiss copy.
    expect(notifications).toEqual([
      {
        title: 'Match needs review',
        body: 'A match ended without a confirmed result or queue — set it in Review, or dismiss it if it wasn’t a real match.',
      },
    ]);
  });

  it('holds a competitive (RANKED) match with no result — the regression: not auto-logged, not dropped', () => {
    const { pipeline, history, notifications } = harness();
    pipeline.addMatch(noOutcomeMatch('ranked-no-result', { gameType: 'RANKED' }));
    expect(history.games).toHaveLength(0);
    expect(history.pending.map((r) => r.matchId)).toEqual(['ranked-no-result']);
    expect(notifications).toHaveLength(1);
  });

  it('holds a played match with an UNKNOWN/missing game_type and no result (the account-swap drop)', () => {
    // The real bug: after an account swap GEP delivered the match with a null
    // game_type AND no outcome. It classifies as neither competitive nor a known
    // non-competitive mode, so it must be HELD for the user — never silently
    // dropped. This is the key new assertion.
    const { pipeline, history, notifications } = harness();
    pipeline.addMatch(noOutcomeMatch('swap-drop', { gameType: undefined }));
    expect(history.games).toHaveLength(0);
    expect(history.pending.map((r) => r.matchId)).toEqual(['swap-drop']);
    expect(notifications).toHaveLength(1);
  });

  it('holds an unknown-game_type match that DOES carry a result — not auto-logged, not dropped', () => {
    // A result is present, but the game_type is unknown, so we can't confirm
    // it's a trackable competitive game. Hold it for the user rather than
    // fabricating a game_type or auto-logging it into analytics.
    const { pipeline, history } = harness();
    pipeline.addMatch({ ...capturedMatch('unknown-with-result'), gameType: undefined });
    expect(history.games).toHaveLength(0);
    expect(history.pending.map((r) => r.matchId)).toEqual(['unknown-with-result']);
  });

  it('fires onPendingChanged once when a match is held, and dedupes a re-held id', () => {
    const { pipeline, history, pendingSignals } = harness();
    pipeline.addMatch(noOutcomeMatch('gep-no-result'));
    expect(pendingSignals()).toBe(1);
    // A second delivery of the same id is a pending no-op: not re-added, no signal.
    pipeline.addMatch(noOutcomeMatch('gep-no-result'));
    expect(history.pending).toHaveLength(1);
    expect(pendingSignals()).toBe(1);
  });

  // "Open Review on match end" needs to tell a match that JUST ended without a result
  // from the user tidying the list, so the hold names its match id and nothing else does.
  it('names the match it just held in the onPendingChanged payload', () => {
    const { pipeline, pendingPayloads } = harness();
    pipeline.addMatch(noOutcomeMatch('gep-no-result'));
    expect(pendingPayloads).toEqual([{ held: 'gep-no-result' }]);
  });

  it('dismissing a held match signals with no held id — it is housekeeping, not a match ending', () => {
    const { pipeline, pendingPayloads } = harness();
    pipeline.addMatch(noOutcomeMatch('gep-no-result'));
    pipeline.dismissPending('gep-no-result');
    expect(pendingPayloads).toEqual([{ held: 'gep-no-result' }, undefined]);
  });

  it('drops an EXPLICITLY non-competitive no-outcome match (quickplay/arcade) — not held, no notify', () => {
    const { pipeline, history, notifications, pendingSignals } = harness();
    pipeline.addMatch(noOutcomeMatch('qp-no-result', { gameType: 'quickplay' }));
    pipeline.addMatch(noOutcomeMatch('ar-no-result', { gameType: 'arcade' }));
    expect(history.games).toHaveLength(0);
    expect(history.pending).toHaveLength(0);
    expect(notifications).toHaveLength(0);
    expect(pendingSignals()).toBe(0);
  });

  it('does not hold an empty/aborted competitive capture (nothing was played)', () => {
    const { pipeline, history, notifications } = harness();
    pipeline.addMatch(noOutcomeMatch('gep-empty', { heroes: [], roster: [], eliminations: undefined }));
    expect(history.pending).toHaveLength(0);
    expect(history.games).toHaveLength(0);
    expect(notifications).toHaveLength(0);
  });

  it('resolvePending moves the held match into history with the chosen result, and clears pending', () => {
    const { pipeline, history, logged } = harness();
    pipeline.addMatch(noOutcomeMatch('gep-no-result'));
    expect(history.pending).toHaveLength(1);

    expect(pipeline.resolvePending('gep-no-result', 'Win')).toBe(true);
    // It left the pending store and landed in history as a real, resolved game.
    expect(history.pending).toHaveLength(0);
    expect(history.games).toHaveLength(1);
    expect(history.games[0]).toMatchObject({ matchId: 'gep-no-result', result: 'Win', account: 'Main' });
    // Resolving runs the same path as a live game, so the live signal fires.
    expect(logged.map((p) => p.matchId)).toEqual(['gep-no-result']);
  });

  it('resolvePending maps Loss/Draw onto the raw outcome and returns false for an unknown id', () => {
    const loss = harness();
    loss.pipeline.addMatch(noOutcomeMatch('m-loss'));
    expect(loss.pipeline.resolvePending('m-loss', 'Loss')).toBe(true);
    expect(loss.history.games[0].result).toBe('Loss');

    const draw = harness();
    draw.pipeline.addMatch(noOutcomeMatch('m-draw'));
    expect(draw.pipeline.resolvePending('m-draw', 'Draw')).toBe(true);
    expect(draw.history.games[0].result).toBe('Draw');

    // Unknown id → nothing taken, nothing added.
    expect(draw.pipeline.resolvePending('ghost', 'Win')).toBe(false);
    expect(draw.history.games).toHaveLength(1);
  });

  it('resolvePending lands an UNKNOWN-game_type held match in history (the confirm-to-track path)', () => {
    // The account-swap case: held with a missing game_type. Confirming a result
    // must actually track it — not bounce it back into pending. The user's
    // confirm stamps it competitive so it passes the competitive-only gate.
    const { pipeline, history, logged } = harness();
    pipeline.addMatch(noOutcomeMatch('swap-confirm', { gameType: undefined }));
    expect(history.pending).toHaveLength(1);

    expect(pipeline.resolvePending('swap-confirm', 'Loss')).toBe(true);
    expect(history.pending).toHaveLength(0);
    expect(history.games).toHaveLength(1);
    expect(history.games[0]).toMatchObject({ matchId: 'swap-confirm', result: 'Loss', gameType: 'Competitive' });
    expect(logged.map((p) => p.matchId)).toEqual(['swap-confirm']);
  });

  it('dismissPending removes a held match (never logged), returns true, and fires onPendingChanged', () => {
    const { pipeline, history, logged, pendingSignals } = harness();
    pipeline.addMatch(noOutcomeMatch('gep-dismiss'));
    expect(history.pending).toHaveLength(1);
    expect(pendingSignals()).toBe(1); // one signal from the hold

    expect(pipeline.dismissPending('gep-dismiss')).toBe(true);
    // Gone from pending, and it NEVER entered history.
    expect(history.pending).toHaveLength(0);
    expect(history.games).toHaveLength(0);
    expect(logged).toEqual([]);
    // A second signal fired for the dismissal.
    expect(pendingSignals()).toBe(2);
  });

  it('dismissPending returns false for an unknown id and fires no signal', () => {
    const { pipeline, history, pendingSignals } = harness();
    pipeline.addMatch(noOutcomeMatch('gep-keep'));
    expect(pendingSignals()).toBe(1);

    expect(pipeline.dismissPending('ghost')).toBe(false);
    // The real held match is untouched, and no extra signal fired.
    expect(history.pending.map((r) => r.matchId)).toEqual(['gep-keep']);
    expect(pendingSignals()).toBe(1);
  });
});

describe('createMatchPipeline — party (#319)', () => {
  const roster = (...mates: Array<[string, number]>): MatchRecord['roster'] => [
    { battleTag: 'Player#1234', team: 0, isLocal: true },
    ...mates.map(([battleTag, team]) => ({ battleTag, team })),
  ];
  const withParty = (matchId: string, groupSize: number, r: MatchRecord['roster']): MatchRecord =>
    ({ ...capturedMatch(matchId), groupSize, roster: r });
  const friends = (...names: string[]) => () => new Set(names.map((n) => n.toLowerCase()));

  it('auto-labels a capture when own-team friends account for the whole party', () => {
    const { pipeline, history } = harness(appConfig(), { friendKeys: friends('Alice', 'Bob') });
    pipeline.addMatch(withParty('gep-p1', 3, roster(['Alice#1', 0], ['Bob#2', 0], ['Carol#3', 0], ['Eve#9', 1])));
    expect(history.games[0].party).toEqual({ members: ['Alice#1', 'Bob#2'], source: 'auto' });
  });

  it.each([
    ['no friend on the team', 2, roster(['Carol#3', 0])],
    ['fewer friends than the party', 3, roster(['Alice#1', 0], ['Carol#3', 0])],
    ['more friends than the party', 2, roster(['Alice#1', 0], ['Bob#2', 0])],
    ['a friend only on the enemy team', 2, roster(['Alice#1', 1], ['Carol#3', 0])],
  ])('leaves the party unset with %s', (_label, size, r) => {
    const { pipeline, history } = harness(appConfig(), { friendKeys: friends('Alice', 'Bob') });
    pipeline.addMatch(withParty('gep-p2', size, r));
    expect(history.games[0]).not.toHaveProperty('party');
    expect(history.games[0].groupSize).toBe(size);
  });

  it('probes getInfo at match_start only when no party count is held, and seeds it', async () => {
    const seeded: Array<number | undefined> = [];
    let held = false;
    let probes = 0;
    const { pipeline } = harness(appConfig(), {
      aggregator: {
        handle: () => null,
        hasPartyCount: () => held,
        seedPartyCount: (n) => { seeded.push(n); },
      },
      probeInfo: async () => { probes++; return { res: { game_info: { party_player_count: '2' } } }; },
    });
    const start = { kind: 'event' as const, feature: 'match_info', key: 'match_start', value: null };

    pipeline.feed(start);
    await Promise.resolve();
    await Promise.resolve();
    expect(probes).toBe(1);
    expect(seeded).toEqual([2]);

    held = true;
    pipeline.feed(start);
    pipeline.feed({ kind: 'info', feature: 'game_info', key: 'party_player_count', value: 3 });
    await Promise.resolve();
    expect(probes).toBe(1);
  });

  it('logs and survives a failed probe', async () => {
    const logs: unknown[][] = [];
    const { pipeline } = harness(appConfig(), {
      aggregator: { handle: () => null, hasPartyCount: () => false, seedPartyCount: () => {} },
      probeInfo: () => Promise.reject(new Error('gone')),
      log: (...args) => { logs.push(args); },
    });
    pipeline.feed({ kind: 'event', feature: 'match_info', key: 'match_start', value: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(logs.some((l) => String(l[0]).includes('party count probe failed'))).toBe(true);
  });
});

describe('createMatchPipeline — Season 6 queues and non-matches', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => ({ battleTag: `P${i}#1` }));

  it('skips Practice Range / tutorial / vs AI silently — by game_type or by game_mode', () => {
    const { pipeline, history, notifications } = harness();
    pipeline.addMatch(noOutcomeMatch('range-type', { gameType: 'PRACTICE' }));
    pipeline.addMatch(noOutcomeMatch('vs-ai', { gameType: 'VS_AI' }));
    pipeline.addMatch(noOutcomeMatch('range-mode', { gameType: undefined, gepExtras: { gameMode: '90' } }));
    expect(history.pending).toHaveLength(0);
    expect(history.games).toHaveLength(0);
    expect(notifications).toHaveLength(0);
  });

  it('holds a 6v6 match GEP reports as UNRANKED (competitive 6v6 RQ) for Review, and files it once confirmed', () => {
    const { pipeline, history } = harness();
    const sixVSix = {
      ...capturedMatch('rq6-unranked'), gameType: 'UNRANKED', queueType: 'UNKNOWN', roster: twelve,
      gepExtras: { gameMode: '296' },
    };
    pipeline.addMatch(sixVSix);
    expect(history.games).toHaveLength(0);
    expect(history.pending.map((r) => r.matchId)).toEqual(['rq6-unranked']);

    expect(pipeline.resolvePending('rq6-unranked', 'Loss', 'role6')).toBe(true);
    expect(history.games[0]).toMatchObject({ matchId: 'rq6-unranked', role: 'damage6', result: 'Loss' });
  });

  it('files a confirmed UNRANKED 6v6 match as 6v6 Role Queue when no queue is picked', () => {
    const { pipeline, history } = harness();
    pipeline.addMatch({
      ...capturedMatch('rq6-default'), gameType: 'UNRANKED', queueType: 'UNKNOWN', roster: twelve,
      gepExtras: { gameMode: '292' },
    });
    expect(pipeline.resolvePending('rq6-default', 'Win')).toBe(true);
    expect(history.games[0]).toMatchObject({ matchId: 'rq6-default', role: 'damage6', result: 'Win' });
  });

  it('still drops a 5v5 UNRANKED / quick-play match without holding it', () => {
    const { pipeline, history, notifications } = harness();
    const fiveVFive = Array.from({ length: 10 }, (_, i) => ({ battleTag: `P${i}#1` }));
    pipeline.addMatch({ ...capturedMatch('qp5'), gameType: 'UNRANKED', queueType: 'UNKNOWN', roster: fiveVFive });
    expect(history.games).toHaveLength(0);
    expect(history.pending).toHaveLength(0);
    expect(notifications).toHaveLength(0);
  });

  it('tracks a 12-player Role Queue capture on its 6v6 role track, off the 5v5 tracks', () => {
    const { pipeline, history } = harness();
    pipeline.addMatch({ ...capturedMatch('rq6'), queueType: 'ROLE_QUEUE', roster: twelve });
    expect(history.games[0]).toMatchObject({ matchId: 'rq6', role: 'damage6' });
  });

  it('holds a match whose queue GEP never reported, instead of guessing the queue', () => {
    const { pipeline, history } = harness();
    pipeline.addMatch({ ...capturedMatch('no-queue'), queueType: undefined });
    expect(history.games).toHaveLength(0);
    expect(history.pending.map((r) => r.matchId)).toEqual(['no-queue']);
  });

  it('tracks a match without a queue type as Open Queue when a team broke the role makeup', () => {
    const { pipeline, history } = harness();
    const roster = ['tank', 'tank', 'damage', 'support', 'support'].map((heroRole) => ({ heroRole, team: 0 }));
    pipeline.addMatch({ ...capturedMatch('open-roster'), queueType: undefined, roster });
    expect(history.pending).toHaveLength(0);
    expect(history.games[0]).toMatchObject({ matchId: 'open-roster', role: 'openQ' });
  });

  it('keeps a reported 5v5 Role Queue match on its 5v5 track although the session says 6v6', () => {
    const now = 5 * 3_600_000;
    const config = appConfig({ queueSession: { queue: 'role6', since: now - 60_000 } });
    const { pipeline, history } = harness(config, { now: () => now });
    pipeline.addMatch({ ...capturedMatch('rq5'), queueType: 'ROLE_QUEUE' });
    expect(history.games[0]).toMatchObject({ matchId: 'rq5', role: 'damage' });
  });

  it('tracks it right away with the queue remembered for this session', () => {
    const now = 5 * 3_600_000;
    const config = appConfig({ queueSession: { queue: 'open', since: now - 60_000 } });
    const { pipeline, history } = harness(config, { now: () => now });
    pipeline.addMatch({ ...capturedMatch('remembered'), queueType: undefined });
    expect(history.pending).toHaveLength(0);
    expect(history.games[0]).toMatchObject({ matchId: 'remembered', role: 'openQ' });
  });

  it('forgets the remembered queue once the session has ended', () => {
    const now = 10 * 3_600_000;
    const config = appConfig({ queueSession: { queue: 'open', since: now - 5 * 3_600_000 } });
    const { pipeline, history } = harness(config, { now: () => now });
    pipeline.addMatch({ ...capturedMatch('lapsed'), queueType: undefined });
    expect(history.pending.map((r) => r.matchId)).toEqual(['lapsed']);
  });

  it('resolvePending files the match under the queue the player picked — even over GEP’s', () => {
    const { pipeline, history } = harness();
    pipeline.addMatch(noOutcomeMatch('picked', { queueType: 'ROLE_QUEUE' }));
    expect(pipeline.resolvePending('picked', 'Win', 'open')).toBe(true);
    expect(history.games[0]).toMatchObject({ matchId: 'picked', role: 'openQ' });
  });

  it('resolvePending without a pick never re-holds a match that lacks a queue type', () => {
    const { pipeline, history } = harness();
    pipeline.addMatch({ ...capturedMatch('guess'), queueType: undefined });
    expect(pipeline.resolvePending('guess', 'Loss')).toBe(true);
    expect(history.pending).toHaveLength(0);
    expect(history.games[0]).toMatchObject({ matchId: 'guess', role: 'damage', result: 'Loss' });
  });
});

describe('createMatchPipeline — scrims', () => {
  const lobby = Array.from({ length: 10 }, (_, i) => ({ battleTag: `P${i}#1` }));
  const scrim = (matchId: string): MatchRecord =>
    ({ ...capturedMatch(matchId), gameType: 'CUSTOM_GAME', queueType: undefined, roster: lobby, durationMinutes: 15 });

  it('holds a full-lobby custom game on a competitive map as a possible scrim', () => {
    const { pipeline, history, notifications } = harness();
    pipeline.addMatch(scrim('s1'));
    expect(history.pending.map((r) => r.matchId)).toEqual(['s1']);
    expect(notifications[0]?.title).toBe('Scrim detected');
  });

  it('skips custom games when scrim detection is off, and any custom game that isn’t a scrim', () => {
    const off = harness(appConfig({ ui: { scrimDetection: false } as AppConfig['ui'] }));
    off.pipeline.addMatch(scrim('s-off'));
    expect(off.history.pending).toHaveLength(0);
    const { pipeline, history } = harness();
    pipeline.addMatch({ ...scrim('half'), roster: lobby.slice(0, 6) });
    expect(history.pending).toHaveLength(0);
  });

  it('saves a confirmed one as a scrim, off the ladder: no placement offer, no break reminder', () => {
    const { pipeline, history, logged, notifications } = harness();
    pipeline.recordGame(game({ matchId: 'l1', result: 'Loss' }));
    for (const id of ['s1', 's2']) {
      pipeline.addMatch(scrim(id));
      expect(pipeline.resolvePending(id, 'Loss')).toBe(true);
    }
    expect(history.games.filter((g) => g.gameType === 'Scrim').map((g) => g.role)).toEqual(['damage', 'damage']);
    expect(logged.map((l) => l.matchId)).toEqual(['l1']);
    expect(notifications.some((n) => n.title === 'Time for a break?')).toBe(false);
  });
});
