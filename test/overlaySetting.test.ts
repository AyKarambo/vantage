import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DEFAULT_OVERLAY_HOTKEY } from '../src/core/overlay';

/**
 * The in-game overlay is opt-in: until the user switches it on, Vantage never
 * asks Overwolf to track or inject Overwatch, so a config that has never
 * mentioned it must resolve to off with the default hotkey.
 */
describe('overlay settings', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vantage-overlay-setting-'));
    vi.resetModules();
    vi.doMock('electron', () => ({
      app: { getPath: () => tmpDir, getAppPath: () => process.cwd() },
    }));
  });

  afterEach(() => {
    vi.doUnmock('electron');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('defaults to off with the default hotkey', async () => {
    const { loadConfig } = await import('../src/main/config/appConfig');
    const ui = loadConfig().ui;
    expect(ui.overlayEnabled).toBe(false);
    expect(ui.overlayHotkey).toEqual(DEFAULT_OVERLAY_HOTKEY);
  });

  it('stays off when the user config writes an unrelated ui setting', async () => {
    fs.writeFileSync(path.join(tmpDir, 'config.local.json'), JSON.stringify({ ui: { closeToTray: false } }));
    const { loadConfig } = await import('../src/main/config/appConfig');
    expect(loadConfig().ui.overlayEnabled).toBe(false);
  });

  it('persists a new hotkey and the opt-in through saveLocalUiConfig', async () => {
    const { loadConfig, saveLocalUiConfig } = await import('../src/main/config/appConfig');
    saveLocalUiConfig({ overlayEnabled: true, overlayHotkey: { code: 'F9', alt: true } });
    const ui = loadConfig().ui;
    expect(ui.overlayEnabled).toBe(true);
    expect(ui.overlayHotkey).toEqual({ code: 'F9', alt: true });
  });
});
