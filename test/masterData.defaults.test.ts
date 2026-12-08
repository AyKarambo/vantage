import { describe, it, expect } from 'vitest';
import { DEFAULT_MASTER_DATA, defaultMasterData } from '../src/core/masterData';
import { HEROES_BY_ROLE } from '../src/core/heroes';
import { MAP_MODES, STADIUM_ONLY_MAPS } from '../src/core/maps';
import { RESET_SEASON_STARTS, SEASON_STARTS } from '../src/core/season';

describe('default master-data snapshot', () => {
  it('lists every current map as active', () => {
    for (const name of Object.keys(MAP_MODES)) {
      const entry = DEFAULT_MASTER_DATA.maps.find((m) => m.name === name);
      expect(entry, name).toBeDefined();
      expect(entry?.isActive, name).toBe(true);
    }
  });

  it('excludes Stadium-only maps from the pool entirely', () => {
    for (const name of STADIUM_ONLY_MAPS) {
      expect(DEFAULT_MASTER_DATA.maps.find((m) => m.name === name), name).toBeUndefined();
    }
    // Neon Junction is a normal Hybrid map and must stay.
    expect(DEFAULT_MASTER_DATA.maps.find((m) => m.name === 'Neon Junction')).toBeDefined();
  });

  it('ships known-withheld maps inactive (AC 31)', () => {
    for (const name of ['Paris', 'Horizon Lunar Colony']) {
      const entry = DEFAULT_MASTER_DATA.maps.find((m) => m.name === name);
      expect(entry, name).toBeDefined();
      expect(entry?.isActive, name).toBe(false);
    }
  });

  it('covers every hero from HEROES_BY_ROLE with a valid role', () => {
    const total = Object.values(HEROES_BY_ROLE).reduce((n, p) => n + p.length, 0);
    expect(DEFAULT_MASTER_DATA.heroes.length).toBe(total);
    for (const h of DEFAULT_MASTER_DATA.heroes) {
      expect(['tank', 'damage', 'support']).toContain(h.role);
    }
  });

  it('derives one labelled season per known start', () => {
    expect(DEFAULT_MASTER_DATA.seasons.length).toBe(SEASON_STARTS.length);
    for (const s of DEFAULT_MASTER_DATA.seasons) {
      expect(s.label.length).toBeGreaterThan(0);
      expect(Number.isFinite(s.start)).toBe(true);
    }
    expect(DEFAULT_MASTER_DATA.seasons[DEFAULT_MASTER_DATA.seasons.length - 1].label).toBe('2026 Season 6');
  });

  it('flags the 2026-02-10 and 2026-08-11 ladder resets, and no others (S5 and S6 are regular seasons)', () => {
    for (const s of DEFAULT_MASTER_DATA.seasons) {
      if (RESET_SEASON_STARTS.has(s.start)) expect(s.isReset, s.label).toBe(true);
      else expect(s.isReset, s.label).toBeUndefined();
    }
    const resetLabels = DEFAULT_MASTER_DATA.seasons.filter((s) => s.isReset).map((s) => s.label);
    expect(resetLabels.sort()).toEqual(['2026 Season 1', '2026 Season 4'].sort());
  });

  it('returns a fresh, independent copy each call', () => {
    const a = defaultMasterData();
    a.maps[0].isActive = false;
    expect(defaultMasterData().maps[0].isActive).toBe(true);
  });
});
