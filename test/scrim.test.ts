import { describe, it, expect } from 'vitest';
import { isScrimCandidate, SCRIM_MIN_MINUTES } from '../src/core/scrim';
import { classifyGameType, gameTypeLabel, isCompetitive, isScrim } from '../src/core/matchFilter';
import { computeDashboard } from '../src/core/dashboardData';
import type { GameRecord } from '../src/core/analytics';
import type { MatchRecord, RosterPlayer } from '../src/core/model';

const lobby = (n: number): RosterPlayer[] => Array.from({ length: n }, (_, i) => ({ battleTag: `P${i}#1` }));

function custom(over: Partial<MatchRecord> = {}): MatchRecord {
  return {
    matchId: 's', battleTag: 'Player#1234', mapName: 'Busan', gameType: 'CUSTOM_GAME',
    heroes: ['Genji'], roster: lobby(10), durationMinutes: 12, endedAt: 1_000, ...over,
  };
}

describe('isScrimCandidate', () => {
  it('takes a full-lobby custom game on a competitive map', () => {
    expect(isScrimCandidate(custom())).toBe(true);
    expect(isScrimCandidate(custom({ roster: lobby(12) }))).toBe(true);
  });

  it('passes on anything short of a full lobby, an off-pool map, or a warm-up', () => {
    expect(isScrimCandidate(custom({ roster: lobby(9) }))).toBe(false);
    expect(isScrimCandidate(custom({ roster: undefined }))).toBe(false);
    expect(isScrimCandidate(custom({ mapName: 'Practice Range' }))).toBe(false);
    expect(isScrimCandidate(custom({ durationMinutes: SCRIM_MIN_MINUTES - 1 }))).toBe(false);
  });

  it('only ever looks at custom games', () => {
    expect(isScrimCandidate(custom({ gameType: 'RANKED' }))).toBe(false);
    expect(isScrimCandidate(custom({ gameType: 'UNRANKED' }))).toBe(false);
  });

  it('does not rule a game out just because its length is unknown', () => {
    expect(isScrimCandidate(custom({ durationMinutes: undefined }))).toBe(true);
  });
});

describe('the Scrim game type', () => {
  it('classifies apart from competitive and custom', () => {
    expect(classifyGameType('Scrim')).toBe('scrim');
    expect(isScrim('Scrim')).toBe(true);
    expect(isCompetitive('Scrim')).toBe(false);
    expect(gameTypeLabel('Scrim')).toBe('Scrim');
    expect(isScrim('CUSTOM_GAME')).toBe(false);
  });
});

describe('computeDashboard — scrims', () => {
  const at = Date.now() - 60_000;
  const demo = { active: false, preference: 'off', hasRealHistory: true } as Parameters<typeof computeDashboard>[2];
  const g = (matchId: string, gameType: string, result: GameRecord['result']): GameRecord => ({
    matchId, timestamp: at, account: 'Main', role: 'damage', map: 'Busan', result, gameType, heroes: ['Genji'],
  });

  it('lists scrims on their own and leaves every competitive stat alone', () => {
    const d = computeDashboard([g('r1', 'Competitive', 'Win'), g('s1', 'Scrim', 'Loss'), g('s2', 'Scrim', 'Loss')], {}, demo);
    expect(d.scrims.map((m) => m.matchId).sort()).toEqual(['s1', 's2']);
    expect(d.matches.map((m) => m.matchId)).toEqual(['r1']);
    expect(d.matchesTotal).toBe(1);
  });
});
