import { describe, it, expect } from 'vitest';
import { hasQueueType, queueOfRole, resolveQueue, resolveRole, trackOf } from '../src/core/resolvers/role';
import { heroRoleOfTrack, isSixVSixRole } from '../src/core/model';
import { activeQueueSession, normalizeQueueSession } from '../src/core/queueSession';
import { sittingStillOpen } from '../src/core/sessionSettings';
import { hasOpenQueueRoster, isSixVSix, matchToGame, roleOfCapture } from '../src/core/gameRecord';
import type { MatchRecord, RosterPlayer } from '../src/core/model';

const players = (n: number): RosterPlayer[] => Array.from({ length: n }, (_, i) => ({ battleTag: `P${i}#1` }));

function capture(over: Partial<MatchRecord> = {}): MatchRecord {
  return {
    matchId: 'm', battleTag: 'Player#1234', mapName: 'Ilios', outcome: 'victory',
    queueType: 'ROLE_QUEUE', heroRole: 'DAMAGE', gameType: 'RANKED', heroes: ['Genji'], endedAt: 1_000,
    ...over,
  };
}

describe('resolveQueue', () => {
  it('takes OPEN_QUEUE at its word, whatever the lobby or session says', () => {
    expect(resolveQueue('OPEN_QUEUE')).toBe('open');
    expect(resolveQueue('OPEN_QUEUE', { sixVSix: false, session: 'role6' })).toBe('open');
  });

  it('tells 5v5 from 6v6 Role Queue by the lobby size', () => {
    expect(resolveQueue('ROLE_QUEUE')).toBe('role5');
    expect(resolveQueue('ROLE_QUEUE', { sixVSix: true })).toBe('role6');
  });

  it('never lets a remembered session choice override a role queue GEP reported', () => {
    expect(resolveQueue('ROLE_QUEUE', { sixVSix: false, session: 'role6' })).toBe('role5');
    expect(resolveQueue('ROLE_QUEUE', { sixVSix: true, session: 'role5' })).toBe('role6');
    expect(resolveQueue('ROLE_QUEUE', { sixVSix: true, session: 'open' })).toBe('role6');
  });

  it('without a queue type, reads Open Queue from the roster or the session, else the lobby size', () => {
    expect(resolveQueue(undefined, { openRoster: true })).toBe('open');
    expect(resolveQueue(undefined, { session: 'open' })).toBe('open');
    expect(resolveQueue(undefined, { sixVSix: true })).toBe('role6');
    expect(resolveQueue(undefined)).toBe('role5');
  });

  it('lets the lobby size beat a remembered role-queue pick', () => {
    expect(resolveQueue(undefined, { sixVSix: false, session: 'role6' })).toBe('role5');
    expect(resolveQueue(undefined, { sixVSix: true, session: 'role5' })).toBe('role6');
  });

  it('never reads a reported role queue as Open Queue from the roster', () => {
    expect(resolveQueue('ROLE_QUEUE', { openRoster: true })).toBe('role5');
  });

  it('knows which queue types GEP actually reported', () => {
    expect(hasQueueType('ROLE_QUEUE')).toBe(true);
    expect(hasQueueType('open')).toBe(true);
    expect(hasQueueType(undefined)).toBe(false);
    expect(hasQueueType('mystery')).toBe(false);
  });
});

describe('resolveRole — queues tracked as their own role', () => {
  it('maps 6v6 Role Queue to the 6v6 track of the hero role, apart from 5v5', () => {
    expect(resolveRole('ROLE_QUEUE', 'DAMAGE', { sixVSix: true })).toBe('damage6');
    expect(resolveRole('ROLE_QUEUE', 'TANK', { sixVSix: true, session: 'role5' })).toBe('tank6');
    expect(resolveRole('ROLE_QUEUE', 'TANK', { session: 'role6' })).toBe('tank');
    expect(resolveRole(undefined, 'TANK', { sixVSix: true, session: 'role5' })).toBe('tank6');
    expect(resolveRole('ROLE_QUEUE', 'healer', { sixVSix: true })).toBe('support6');
    expect(resolveRole('ROLE_QUEUE', 'DAMAGE')).toBe('damage');
    expect(resolveRole('ROLE_QUEUE', undefined, { sixVSix: true })).toBeUndefined();
  });

  it('keeps Open Queue one track whatever the role', () => {
    expect(resolveRole('OPEN_QUEUE', 'TANK', { sixVSix: true })).toBe('openQ');
    expect(trackOf('open', 'support')).toBe('openQ');
  });

  it('builds the track from queue + hero role, and reads the hero role back', () => {
    expect(trackOf('role5', 'tank')).toBe('tank');
    expect(trackOf('role6', 'support')).toBe('support6');
    expect(isSixVSixRole('support6')).toBe(true);
    expect(isSixVSixRole('support')).toBe(false);
    expect(heroRoleOfTrack('tank6')).toBe('tank');
    expect(heroRoleOfTrack('damage')).toBe('damage');
    expect(heroRoleOfTrack('openQ')).toBeUndefined();
  });

  it('round-trips through queueOfRole', () => {
    expect(queueOfRole('openQ')).toBe('open');
    for (const r of ['tank6', 'damage6', 'support6'] as const) expect(queueOfRole(r)).toBe('role6');
    expect(queueOfRole('support')).toBe('role5');
  });
});

describe('isSixVSix / roleOfCapture', () => {
  it('reads a roster over ten players as 6v6 (5v5 never has more than ten slots)', () => {
    expect(isSixVSix({ roster: players(12) })).toBe(true);
    expect(isSixVSix({ roster: players(10) })).toBe(false);
  });

  it('falls back to the 6v6 game_mode ids when the roster came up short', () => {
    expect(isSixVSix({ roster: players(9), gepExtras: { gameMode: '295' } })).toBe(true);
    expect(isSixVSix({ roster: players(9), gepExtras: { gameMode: '21' } })).toBe(false);
  });

  it('puts a 12-player Role Queue capture on its 6v6 role track, never a 5v5 one', () => {
    expect(roleOfCapture(capture({ roster: players(12) }))).toBe('damage6');
    expect(matchToGame(capture({ roster: players(12) }), {})?.role).toBe('damage6');
    expect(matchToGame(capture({ roster: players(10) }), {})?.role).toBe('damage');
  });

  it('applies the session queue when the capture has no queue type', () => {
    expect(matchToGame(capture({ queueType: undefined }), {}, undefined, 'open')?.role).toBe('openQ');
  });

  it('keeps a 5v5 Role Queue capture on its 5v5 track even when the session was set to 6v6', () => {
    expect(matchToGame(capture({ roster: players(10) }), {}, undefined, 'role6')?.role).toBe('damage');
  });
});

describe('hasOpenQueueRoster', () => {
  const team = (t: number, roles: string[]): RosterPlayer[] => roles.map((heroRole) => ({ heroRole, team: t }));
  const rq = [...team(0, ['TANK', 'DAMAGE', 'DAMAGE', 'SUPPORT', 'SUPPORT']), ...team(1, ['tank', 'offense', 'dps', 'healer', 'support'])];

  it('accepts the fixed Role Queue makeup, whatever the role spelling', () => {
    expect(hasOpenQueueRoster({ roster: rq })).toBe(false);
  });

  it('reads two tanks (or three of any role) on one 5v5 team as Open Queue', () => {
    expect(hasOpenQueueRoster({ roster: [...team(0, ['TANK', 'TANK', 'DAMAGE', 'SUPPORT', 'SUPPORT']), ...team(1, [])] })).toBe(true);
    expect(hasOpenQueueRoster({ roster: team(1, ['DAMAGE', 'DAMAGE', 'DAMAGE']) })).toBe(true);
  });

  it('allows two tanks per team in a 6v6 lobby', () => {
    const six = [...team(0, ['TANK', 'TANK', 'DAMAGE', 'DAMAGE', 'SUPPORT', 'SUPPORT']), ...team(1, ['TANK', 'TANK'])];
    expect(hasOpenQueueRoster({ roster: six, gepExtras: { gameMode: '295' } })).toBe(false);
    expect(hasOpenQueueRoster({ roster: team(0, ['TANK', 'TANK', 'TANK']), gepExtras: { gameMode: '295' } })).toBe(true);
  });

  it('counts per team, and ignores unrevealed heroes and slots without a team', () => {
    expect(hasOpenQueueRoster({ roster: [...team(0, ['TANK']), ...team(1, ['TANK'])] })).toBe(false);
    expect(hasOpenQueueRoster({ roster: team(0, ['UNKNOWN', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN']) })).toBe(false);
    expect(hasOpenQueueRoster({ roster: [{ heroRole: 'TANK' }, { heroRole: 'TANK' }] })).toBe(false);
    expect(hasOpenQueueRoster({})).toBe(false);
  });

  it('files a capture without a queue type under Open Queue when its roster proves it', () => {
    const mixed = team(0, ['TANK', 'TANK', 'DAMAGE', 'SUPPORT', 'SUPPORT']);
    expect(matchToGame(capture({ queueType: undefined, roster: mixed }), {}, undefined, 'role5')?.role).toBe('openQ');
    expect(matchToGame(capture({ queueType: undefined, roster: rq }), {})?.role).toBe('damage');
  });
});

describe('queueSession', () => {
  const gapMinutes = 60;
  const since = 10 * 60_000;

  it('rejects anything that is not a valid choice', () => {
    expect(normalizeQueueSession({ queue: 'role6', since })).toEqual({ queue: 'role6', since });
    expect(normalizeQueueSession({ queue: 'solo', since })).toBeUndefined();
    expect(normalizeQueueSession({ queue: 'open', since: 0 })).toBeUndefined();
    expect(normalizeQueueSession(null)).toBeUndefined();
  });

  it('stays in effect while matches keep the sitting going, and lapses at the first long pause', () => {
    const state = { queue: 'role6', since };
    const matchTimes = [since + 50 * 60_000, since + 100 * 60_000];
    expect(activeQueueSession(state, { gapMinutes, now: since + 140 * 60_000, matchTimes })).toBe('role6');
    expect(activeQueueSession(state, { gapMinutes, now: since + 170 * 60_000, matchTimes })).toBeUndefined();
  });

  it('sittingStillOpen ignores match ends outside (since, now]', () => {
    expect(sittingStillOpen(since, { gapMinutes, now: since + 30 * 60_000, matchTimes: [1] })).toBe(true);
    expect(sittingStillOpen(since, { gapMinutes, now: since + 61 * 60_000 })).toBe(false);
  });
});
