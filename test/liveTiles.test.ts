import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** Minimal synchronous localStorage polyfill — Node has no global localStorage. */
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null { return this.map.get(key) ?? null; }
  setItem(key: string, value: string): void { this.map.set(key, String(value)); }
  removeItem(key: string): void { this.map.delete(key); }
}

beforeEach(() => {
  vi.resetModules();
  (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();
});
afterEach(() => { delete (globalThis as { localStorage?: MemoryStorage }).localStorage; });

const load = () => import('../renderer/src/liveTiles');

describe('live tiles', () => {
  it('start with the team totals, then the scoreboard, then the briefing', async () => {
    const { liveTileOrder } = await load();
    expect(liveTileOrder().slice(0, 3)).toEqual(['totals', 'scoreboard', 'briefing']);
  });

  it('a tile that is not on screen keeps its place when the others are reordered', async () => {
    const t = await load();
    t.setLiveTileOrder(['feed', 'totals', 'scoreboard', 'briefing', 'players']);
    // No kill feed yet in this match.
    t.setLiveTileOrder(['briefing', 'totals', 'scoreboard', 'players']);
    expect(t.liveTileOrder()).toEqual(['feed', 'briefing', 'totals', 'scoreboard', 'players']);
  });

  it('drops unknown and doubled tiles from storage and adds missing ones at the end', async () => {
    localStorage.setItem('vantagePref.liveTileOrder', JSON.stringify(['players', 'gone', 'players', 'totals']));
    const { liveTileOrder } = await load();
    expect(liveTileOrder()).toEqual(['players', 'totals', 'scoreboard', 'briefing', 'feed']);
  });

  it('remembers folded tiles, and reset opens and re-sorts everything', async () => {
    const t = await load();
    t.setLiveTileFolded('briefing', true);
    t.setLiveTileFolded('feed', true);
    t.setLiveTileFolded('feed', false);
    t.setLiveTileOrder(['feed', 'players', 'briefing', 'scoreboard', 'totals']);
    expect(t.isLiveTileFolded('briefing')).toBe(true);
    expect(t.isLiveTileFolded('feed')).toBe(false);
    t.resetLiveTiles();
    expect(t.isLiveTileFolded('briefing')).toBe(false);
    expect(t.liveTileOrder()).toEqual(t.DEFAULT_LIVE_TILES);
  });
});
