import { describe, it, expect } from 'vitest';
import { roundRosters } from '../src/core/roundRosters';

describe('roundRosters', () => {
  it('counts each round from its own start to the next round\'s start (or now)', () => {
    const r1 = { roster_0: { battleTag: 'A#1', kills: 0, damage: 0 } };
    const r2 = { roster_0: { battleTag: 'A#1', kills: 4, damage: 1500 } };
    const now = { roster_0: { battleTag: 'A#1', heroName: 'Genji', kills: 6, damage: 2000 } };
    expect(roundRosters([r1, r2], now)).toEqual([
      { roster_0: { battleTag: 'A#1', kills: 4, damage: 1500 } },
      { roster_0: { battleTag: 'A#1', heroName: 'Genji', kills: 2, damage: 500 } },
    ]);
  });

  it('takes a counter that went down (a backfill) as-is and leaves unreported ones unset', () => {
    const start = { roster_0: { kills: 9, deaths: 2 } };
    expect(roundRosters([start], { roster_0: { kills: 1 } })).toEqual([{ roster_0: { kills: 1 } }]);
  });

  it('is empty without any round start', () => {
    expect(roundRosters([], { roster_0: { kills: 3 } })).toEqual([]);
  });
});
