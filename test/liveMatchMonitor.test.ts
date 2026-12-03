import { describe, it, expect, vi } from 'vitest';
import { createLiveMatchMonitor, PUBLISH_INTERVAL_MS, toPayload } from '../src/main/liveMatchMonitor';
import { INITIAL_LIVE_MATCH, reduceLiveMatch } from '../src/core/liveMatch';
import { DOORS_FALLBACK_MS } from '../src/core/roundClock';
import type { GepMessage } from '../src/core/model';
import type { LiveMatchPayload } from '../src/shared/contract';

const info = (feature: string, key: string, value: unknown): GepMessage =>
  ({ kind: 'info', feature, key, value } as GepMessage);
const event = (key: string, value: unknown): GepMessage =>
  ({ kind: 'event', feature: 'match_info', key, value } as GepMessage);
const roster = (slot: number, p: Record<string, unknown>): GepMessage =>
  info('roster', `roster_${slot}`, JSON.stringify(p));

function harness(opts: { killFeed?: boolean } = {}) {
  let clock = 0;
  const published: LiveMatchPayload[] = [];
  const monitor = createLiveMatchMonitor({
    publish: (p) => published.push(p),
    killFeedEnabled: () => opts.killFeed ?? true,
    now: () => clock,
  });
  return { monitor, published, tick: (ms: number) => { clock += ms; }, at: (ms: number) => { clock = ms; } };
}

describe('liveMatchMonitor — publishing', () => {
  it('publishes a phase change immediately, without waiting for the throttle', () => {
    const { monitor, published } = harness();
    monitor.message(event('match_start', null));
    expect(published).toHaveLength(1);
    expect(published[0].live).toBe(true);
  });

  it('throttles mid-match roster ticks to one publish per window', () => {
    const { monitor, published, tick } = harness();
    monitor.message(event('match_start', null)); // publishes, and opens the window
    published.length = 0;

    // Everything inside the window the match_start publish opened is coalesced.
    monitor.message(roster(0, { battle_tag: 'A#1', kills: 1 }));
    monitor.message(roster(0, { battle_tag: 'A#1', kills: 2 }));
    monitor.message(roster(0, { battle_tag: 'A#1', kills: 3 }));
    expect(published).toHaveLength(0);

    // Once the window passes, the next tick publishes — carrying the LATEST
    // state, not a backlog: the fold is a running state, not a queue.
    tick(PUBLISH_INTERVAL_MS);
    monitor.message(roster(0, { battle_tag: 'A#1', kills: 4 }));
    expect(published).toHaveLength(1);
    expect(published[0].roster[0]).toMatchObject({ eliminations: 4 });

    // And the window closes again behind it.
    monitor.message(roster(0, { battle_tag: 'A#1', kills: 5 }));
    expect(published).toHaveLength(1);
  });

  it('never publishes when the fold changed nothing', () => {
    const { monitor, published, tick } = harness();
    monitor.message(event('match_start', null));
    published.length = 0;
    tick(PUBLISH_INTERVAL_MS * 5);
    monitor.message(roster(0, { battle_tag: 'A#1', kills: 1 }));
    published.length = 0;
    tick(PUBLISH_INTERVAL_MS * 5);
    monitor.message(roster(0, { battle_tag: 'A#1', kills: 1 })); // identical
    expect(published).toHaveLength(0);
  });

  it('stays silent while idle, however much the feed chatters', () => {
    const { monitor, published, tick } = harness();
    for (let i = 0; i < 10; i++) {
      tick(PUBLISH_INTERVAL_MS);
      monitor.message(info('game_info', 'game_state', 'ended'));
      monitor.message(roster(0, { battle_tag: 'A#1' }));
    }
    expect(published).toHaveLength(0);
  });

  it('publishes the end of a match at once', () => {
    const { monitor, published } = harness();
    monitor.message(event('match_start', null));
    published.length = 0;
    monitor.message(event('match_end', null));
    expect(published).toHaveLength(1);
    expect(published[0].live).toBe(false);
  });
});

describe('liveMatchMonitor — detach', () => {
  it('ends a live match when GEP detaches, and says so immediately', () => {
    // The blocker this exists for: a crash or alt-F4 emits no match_end, so
    // without this the board would show a stale scoreboard as CURRENT for the
    // rest of the session while the status bar correctly reads "no match".
    const { monitor, published } = harness();
    monitor.message(event('match_start', null));
    monitor.message(roster(0, { battle_tag: 'A#1', is_local: true }));
    published.length = 0;

    monitor.setAttached(false);

    expect(published).toHaveLength(1);
    expect(published[0].live).toBe(false);
    expect(published[0].roster).toEqual([]);
  });

  it('does nothing when detaching while already idle', () => {
    const { monitor, published } = harness();
    monitor.setAttached(false);
    expect(published).toHaveLength(0);
  });

  it('attaching alone publishes nothing — it is not news', () => {
    const { monitor, published } = harness();
    monitor.setAttached(true);
    expect(published).toHaveLength(0);
  });
});

describe('liveMatchMonitor — payload', () => {
  const withRoster = (): ReturnType<typeof harness> => {
    const h = harness();
    h.monitor.message(event('match_start', null));
    h.monitor.message(roster(0, { battle_tag: 'Me#1', hero_name: 'ANA', team: 0, kills: 3, healed: 9000 }));
    h.monitor.message(roster(1, { battle_tag: 'Foe#2', hero_name: 'GENJI', team: 1, kills: 5 }));
    h.monitor.message(info('game_info', 'battle_tag', 'Me#1'));
    return h;
  };

  it('renders scoreboard rows with the local player resolved and roles derived', () => {
    const { monitor } = withRoster();
    const p = monitor.snapshot();
    const me = p.roster.find((r) => r.name === 'Me#1');
    expect(me).toMatchObject({ isLocal: true, hero: 'Ana', role: 'support', eliminations: 3, healing: 9000 });
    expect(p.roster.find((r) => r.name === 'Foe#2')).toMatchObject({ isLocal: false, role: 'damage' });
    expect(p.teamsKnown).toBe(true);
  });

  it('reports teamsKnown false when the feed never gave team numbers', () => {
    const { monitor } = harness();
    monitor.message(event('match_start', null));
    monitor.message(roster(0, { battle_tag: 'Me#1', is_local: true }));
    monitor.message(roster(1, { battle_tag: 'Foe#2' }));
    expect(monitor.snapshot().teamsKnown).toBe(false);
  });

  it('marks team deaths unknown until both sides have reported them', () => {
    // 0–0 would read as "nobody has died yet"; unknown is the honest answer.
    const { monitor } = harness();
    monitor.message(event('match_start', null));
    expect(monitor.snapshot().totals.deathsKnown).toBe(false);

    monitor.message(roster(0, { battle_tag: 'Me#1', is_local: true, team: 0, deaths: 2 }));
    expect(monitor.snapshot().totals.deathsKnown).toBe(false); // only your side so far

    monitor.message(roster(1, { battle_tag: 'Foe#2', team: 1, deaths: 1 }));
    const p = monitor.snapshot();
    expect(p.totals).toMatchObject({
      yours: { deaths: 2 }, theirs: { deaths: 1 }, known: true, deathsKnown: true,
    });
  });

  it('withholds the kill feed when the user turned it off — at the source', () => {
    // Withheld here rather than hidden in the view, so it never crosses the bridge.
    const { monitor } = harness({ killFeed: false });
    monitor.message(event('match_start', null));
    monitor.message(event('kill_feed', JSON.stringify({ attacker: 'Me', victim: 'Foe', is_attacker_teammate: true })));
    expect(monitor.snapshot().feed).toEqual([]);
  });

  it('still tracks the feed internally, so switching back on is not blank', () => {
    // The fold keeps recording regardless; only the projection withholds. Turning
    // the feed back on mid-match therefore shows what happened meanwhile, not a
    // restart from empty.
    let enabled = false;
    const monitor = createLiveMatchMonitor({
      publish: vi.fn(), killFeedEnabled: () => enabled, now: () => 0,
    });
    monitor.message(event('match_start', null));
    monitor.message(event('kill_feed', JSON.stringify({ attacker: 'Me', victim: 'Foe', is_attacker_teammate: true })));
    expect(monitor.snapshot().feed).toEqual([]);
    enabled = true;
    expect(monitor.snapshot().feed).toHaveLength(1);
  });
});

describe('liveMatchMonitor — round clock', () => {
  it('publishes a round boundary at once, even inside the throttle window', () => {
    const { monitor, published, at } = harness();
    at(0);
    monitor.message(event('match_start', null));
    at(28_000);
    monitor.message(info('roster', 'roster_0', JSON.stringify({ battle_tag: 'A#1', kills: 0 })));
    at(28_200); // < PUBLISH_INTERVAL_MS after the last push
    monitor.message(event('round_start', null));
    // The first round waits for its doors too: stopped, carrying the fallback start.
    expect(published.at(-1)?.clock).toEqual({ phase: 'hero-select', bankedMs: 0, runningSince: 28_200 + DOORS_FALLBACK_MS });
  });

  it('carries the clock only while live', () => {
    const { monitor, published, at } = harness();
    at(0);
    monitor.message(event('match_start', null));
    expect(published.at(-1)?.clock).toEqual({ phase: 'hero-select', bankedMs: 0 });
    at(5_000);
    monitor.message(event('match_end', null));
    expect(published.at(-1)?.clock).toBeUndefined();
  });
});

describe('toPayload', () => {
  it('is idle and empty for the initial state', () => {
    expect(toPayload(INITIAL_LIVE_MATCH, true)).toMatchObject({
      live: false, roster: [], feed: [], teamsKnown: false,
    });
  });

  it('carries endedAt through so the idle screen can say a match just finished', () => {
    let s = reduceLiveMatch(INITIAL_LIVE_MATCH, event('match_start', null), 1000);
    s = reduceLiveMatch(s, event('match_end', null), 4000);
    expect(toPayload(s, true)).toMatchObject({ live: false, endedAt: 4000 });
  });

  it('publishes a match joined mid-way at once, flagged so the clock is not read as elapsed time', () => {
    const { monitor, published, at } = harness();
    at(5000);
    monitor.message(info('game_info', 'game_type', 'RANKED'));
    monitor.message(info('game_info', 'game_state', 'match_in_progress'));
    expect(published.at(-1)).toMatchObject({ live: true, startedAt: 5000, joinedMidMatch: true, gameType: 'RANKED' });
    expect(toPayload(reduceLiveMatch(INITIAL_LIVE_MATCH, event('match_start', null), 1), true).joinedMidMatch).toBeUndefined();
  });

  it('carries every round alongside the whole match once a round has started', () => {
    let s = reduceLiveMatch(INITIAL_LIVE_MATCH, event('match_start', null), 0);
    expect(toPayload(s, true).rounds).toEqual([]);
    s = reduceLiveMatch(s, event('round_start', null), 10);
    s = reduceLiveMatch(s, info('roster', 'roster_0', JSON.stringify({ battle_tag: 'Me#1', is_local: true, team: 0, damage: 900 })), 20);
    s = reduceLiveMatch(s, event('round_end', null), 30);
    s = reduceLiveMatch(s, event('round_start', null), 40);
    s = reduceLiveMatch(s, info('roster', 'roster_0', JSON.stringify({ damage: 1000 })), 50);
    const p = toPayload(s, true);
    expect(p.roster[0].damage).toBe(1000);
    expect(p.rounds).toMatchObject([
      { number: 1, roster: [{ name: 'Me#1', damage: 900 }] },
      { number: 2, roster: [{ name: 'Me#1', damage: 100 }] },
    ]);
  });
});

describe('liveMatchMonitor — 5v5 ordering and team totals', () => {
  const build = (opts: { killFeed?: boolean } = {}) => {
    const h = harness(opts);
    h.monitor.message(event('match_start', null));
    // Deliberately out of role order and out of team order in the SLOTS, so the
    // ordering below is the function's doing rather than the feed's.
    h.monitor.message(roster(0, { battle_tag: 'FoeSup#1', hero_name: 'ANA', hero_role: 'SUPPORT', team: 1, damage: 500, healed: 4000, deaths: 2 }));
    h.monitor.message(roster(1, { battle_tag: 'MySup#1', hero_name: 'KIRIKO', hero_role: 'SUPPORT', team: 0, damage: 900, healed: 6000, deaths: 1 }));
    h.monitor.message(roster(2, { battle_tag: 'MyDps#1', hero_name: 'GENJI', hero_role: 'DAMAGE', team: 0, damage: 5000, healed: 0, deaths: 3 }));
    h.monitor.message(roster(3, { battle_tag: 'Me#1', hero_name: 'ORISA', hero_role: 'TANK', team: 0, is_local: true, damage: 4000, healed: 0, deaths: 4 }));
    h.monitor.message(roster(4, { battle_tag: 'FoeTank#1', hero_name: 'SIGMA', hero_role: 'TANK', team: 1, damage: 3000, healed: 0, deaths: 5 }));
    return h;
  };

  it('orders your team first, then tank → damage → support', () => {
    const p = build().monitor.snapshot();
    expect(p.roster.map((r) => r.name)).toEqual(['Me#1', 'MyDps#1', 'MySup#1', 'FoeTank#1', 'FoeSup#1']);
  });

  it('sums damage, healing and deaths per side', () => {
    const p = build().monitor.snapshot();
    expect(p.totals).toEqual({
      yours: { damage: 9900, healing: 6000, deaths: 8 },
      theirs: { damage: 3500, healing: 4000, deaths: 7 },
      known: true,
      deathsKnown: true,
    });
  });

  it('shows team deaths that equal the sum of the D column on the same payload', () => {
    // The deaths total and the per-row D column must never be able to disagree.
    const p = build().monitor.snapshot();
    const sum = (team: number): number => p.roster
      .filter((r) => r.team === team)
      .reduce((a, r) => a + (r.deaths ?? 0), 0);
    expect(p.totals.yours.deaths).toBe(sum(0));
    expect(p.totals.theirs.deaths).toBe(sum(1));
  });

  it('keeps the totals when the kill feed is switched off', () => {
    // The whole point of reading them off the roster: they are the game's own
    // scoreboard numbers, not anything derived from kill events.
    const p = build({ killFeed: false }).monitor.snapshot();
    expect(p.feed).toEqual([]);
    expect(p.totals.known).toBe(true);
    expect(p.totals.deathsKnown).toBe(true);
    expect(p.totals.yours.deaths).toBe(8);
    expect(p.totals.yours.damage).toBe(9900);
  });

  it('reports totals unknown when the feed gave no teams', () => {
    const { monitor } = harness();
    monitor.message(event('match_start', null));
    monitor.message(roster(0, { battle_tag: 'Me#1', is_local: true, damage: 1000 }));
    monitor.message(roster(1, { battle_tag: 'Foe#2', damage: 900 }));
    expect(monitor.snapshot().totals.known).toBe(false);
  });
});
