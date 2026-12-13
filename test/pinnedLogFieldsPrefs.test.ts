import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * "Always show" pins for Log match and Review (`pinnedLogFields`): the default
 * pins skill rating + targets, toggling persists, and keys an older or newer
 * build wrote are dropped. Same localStorage polyfill pattern as
 * `matchColumnsPrefs.test.ts`.
 */
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null { return this.map.has(key) ? this.map.get(key)! : null; }
  setItem(key: string, value: string): void { this.map.set(key, String(value)); }
  removeItem(key: string): void { this.map.delete(key); }
  clear(): void { this.map.clear(); }
}

beforeEach(() => {
  vi.resetModules();
  (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();
});

afterEach(() => {
  delete (globalThis as { localStorage?: MemoryStorage }).localStorage;
});

describe('prefs.ts — pinned Log match / Review fields', () => {
  it('pins skill rating and targets until the player changes it', async () => {
    const { pinnedLogFields } = await import('../renderer/src/prefs');
    expect([...pinnedLogFields()].sort()).toEqual(['sr', 'targets']);
  });

  it('pinning and unpinning persists', async () => {
    const { pinnedLogFields, setLogFieldPinned } = await import('../renderer/src/prefs');
    setLogFieldPinned('targets', false);
    setLogFieldPinned('performance', true);
    expect([...pinnedLogFields()].sort()).toEqual(['performance', 'sr']);
    setLogFieldPinned('sr', false);
    setLogFieldPinned('performance', false);
    expect(pinnedLogFields().size).toBe(0);
  });

  it('drops keys this build does not know', async () => {
    localStorage.setItem('vantagePref.pinnedLogFields', JSON.stringify(['sr', 'voiceChat']));
    const { pinnedLogFields } = await import('../renderer/src/prefs');
    expect([...pinnedLogFields()]).toEqual(['sr']);
  });
});

describe('prefs.ts — Review pins are their own', () => {
  it('follows the Log match pins until Review is set on its own', async () => {
    const { pinnedLogFields, setLogFieldPinned } = await import('../renderer/src/prefs');
    setLogFieldPinned('performance', true);
    expect([...pinnedLogFields('review')].sort()).toEqual(['performance', 'sr', 'targets']);
    setLogFieldPinned('targets', false, 'review');
    expect([...pinnedLogFields('review')].sort()).toEqual(['performance', 'sr']);
  });

  it('changing Review leaves Log match alone, and the other way round', async () => {
    const { pinnedLogFields, setLogFieldPinned } = await import('../renderer/src/prefs');
    setLogFieldPinned('targets', false, 'review');
    expect([...pinnedLogFields('review')]).toEqual(['sr']);
    expect([...pinnedLogFields('log')].sort()).toEqual(['sr', 'targets']);
    setLogFieldPinned('party', true, 'log');
    expect([...pinnedLogFields('review')]).toEqual(['sr']);
  });
});
