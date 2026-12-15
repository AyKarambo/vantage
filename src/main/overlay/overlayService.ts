import { app } from 'electron';
import type { BrowserWindow } from 'electron';
import * as path from 'path';
import { DEFAULT_OVERLAY_HOTKEY, hotkeyLabel, isValidHotkey, type Hotkey } from '../../core/overlay';
import { shouldEnableDevTools } from '../../core/devMode';
import { hardenWebContents } from '../dashboard/webContentsSecurity';

/**
 * The in-game quick-log overlay, built ONLY on Overwolf's overlay package
 * (`app.overwolf.packages.overlay`) — Vantage never injects or hooks anything
 * itself (Guardrail 1). The overlay shows the same Log match / Review forms as
 * the dashboard, opened by a hotkey, and only BETWEEN matches: nothing here
 * reads or shows live data (see `overlayMayShow` in core/overlay).
 *
 * Off by default. While off, nothing is registered with Overwolf and every
 * `game-launched` is dismissed, so Overwatch is never injected.
 *
 * Structural types for the few overlay-API members used, not the types package
 * (same choice as gep.ts): see @overwolf/ow-electron-packages-types types.d.ts —
 * IOverwolfOverlayApi (~6560), GameLaunchEvent (~6087), OverlayWindowOptions
 * (~5836), IOverlayHotkey (~5944), ExclusiveInputOptions (~6395).
 */
interface OverlayWindow { window: BrowserWindow }
interface OverlayApi {
  registerGames(filter: { gamesIds: number[] }): void;
  createWindow(options: Record<string, unknown>): Promise<OverlayWindow>;
  getActiveGameInfo(): { gameWindowInfo?: { size?: { width: number; height: number } } } | undefined;
  enterExclusiveMode(): void;
  exitExclusiveMode(): void;
  hotkeys: {
    register(hotkey: { name: string; keyCode: string; modifiers: Record<string, boolean>; passthrough: boolean }, callback: (hotkey: unknown, state: 'pressed' | 'released') => void): void;
    unregister(name: string): boolean;
  };
  removeAllListeners(): unknown;
  on(event: 'game-launched', listener: (e: { inject(): void; dismiss(): void }, game: { id: number; classId: number; processInfo?: { isElevated?: boolean } }) => void): unknown;
  on(event: 'game-exit' | 'game-injected', listener: () => void): unknown;
  on(event: 'error' | 'game-injection-error', listener: (...args: unknown[]) => void): unknown;
}

const NAME = 'vantage-quick-log';
const SIZE = { width: 760, height: 640 };

export interface OverlayDeps {
  overwatchGameId: number;
  enabled(): boolean;
  hotkey(): Hotkey;
  /** Whether the overlay may open right now — `overlayMayShow` with the live inputs. */
  mayShow(): boolean;
  log(message: string, ...args: unknown[]): void;
}

export class OverlayService {
  private api?: OverlayApi;
  private win?: OverlayWindow;
  private tracking = false;
  private opening = false;

  constructor(private readonly deps: OverlayDeps) {
    const packages = (app as any).overwolf?.packages;
    if (!packages) {
      deps.log('overwolf.packages unavailable — is this running under ow-electron?');
      return;
    }
    packages.on('ready', (_e: unknown, name: string, version: string) => {
      if (name !== 'overlay') return;
      deps.log(`overlay package ready: ${version}`);
      this.onReady(packages.overlay as OverlayApi);
    });
  }

  /** Re-read the settings (enabled, hotkey) — called on start-up and whenever either changes. */
  apply(): void {
    const api = this.api;
    if (!api) return;
    if (!this.deps.enabled()) {
      api.hotkeys.unregister(NAME);
      this.close();
      return;
    }
    if (!this.tracking) {
      api.registerGames({ gamesIds: [this.deps.overwatchGameId] });
      this.tracking = true;
    }
    this.bindHotkey(api);
  }

  /** Forward a renderer push to the open overlay (data-change events only — never live data). */
  push(channel: string, payload: unknown): void {
    if (this.win && !this.win.window.isDestroyed()) this.win.window.webContents.send(channel, payload);
  }

  /** Close the overlay if it is open (✕ / Esc, a match starting, Overwatch exiting). */
  close(): void {
    this.win?.window.close();
  }

  private onReady(api: OverlayApi): void {
    this.api = api;
    api.removeAllListeners();
    api.on('game-launched', (event, game) => {
      this.deps.log(`overlay: game launched id=${game.id} classId=${game.classId}`);
      if (!this.deps.enabled() || game.id !== this.deps.overwatchGameId) {
        event.dismiss();
        return;
      }
      // An elevated Overwatch can't be injected by a non-elevated app. Log it —
      // never trigger a UAC prompt unasked.
      if (game.processInfo?.isElevated) this.deps.log('overlay: Overwatch runs as administrator — the overlay may not inject');
      event.inject();
    });
    api.on('game-exit', () => this.close());
    api.on('error', (...args) => this.deps.log('overlay: error', ...args));
    api.on('game-injection-error', (...args) => this.deps.log('overlay: injection failed', ...args));
    this.apply();
  }

  private bindHotkey(api: OverlayApi): void {
    api.hotkeys.unregister(NAME);
    const wanted = this.deps.hotkey();
    // Overwolf throws on a code it doesn't know; a hand-edited config could hold one.
    const hotkey = isValidHotkey(wanted) ? wanted : DEFAULT_OVERLAY_HOTKEY;
    try {
      api.hotkeys.register({
        name: NAME,
        keyCode: hotkey.code,
        modifiers: { ctrl: !!hotkey.ctrl, alt: !!hotkey.alt, shift: !!hotkey.shift, meta: !!hotkey.meta },
        passthrough: false,
      }, (_hotkey, state) => {
        if (state === 'pressed') this.toggle();
      });
      this.deps.log(`overlay: hotkey ${hotkeyLabel(hotkey)}`);
    } catch (err) {
      this.deps.log('overlay: could not register the hotkey', String(err));
    }
  }

  private toggle(): void {
    if (this.win) return this.close();
    if (!this.deps.mayShow()) {
      this.deps.log('overlay: not opening — a match is running or GEP is not attached');
      return;
    }
    void this.open();
  }

  /**
   * A fresh window per open: it loads the dashboard bundle in overlay mode, so
   * the data and form state are always current and nothing stale lingers.
   */
  private async open(): Promise<void> {
    const api = this.api;
    if (!api || this.opening) return;
    this.opening = true;
    try {
      const game = api.getActiveGameInfo()?.gameWindowInfo?.size;
      const overlay = await api.createWindow({
        name: NAME,
        ...SIZE,
        // Centered on the game window when its size is known.
        x: game ? Math.max(0, Math.round((game.width - SIZE.width) / 2)) : 100,
        y: game ? Math.max(0, Math.round((game.height - SIZE.height) / 2)) : 100,
        frame: false,
        resizable: false,
        backgroundColor: '#0b0b0f',
        webPreferences: {
          preload: path.join(app.getAppPath(), 'dist', 'main', 'preload.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          devTools: shouldEnableDevTools(app.isPackaged),
        },
      });
      // A match may have started while the window was being created.
      if (!this.deps.mayShow()) {
        overlay.window.close();
        return;
      }
      this.win = overlay;
      overlay.window.on('closed', () => {
        this.win = undefined;
        api.exitExclusiveMode();
      });
      hardenWebContents(overlay.window.webContents);
      // Overwatch hides the cursor, so the forms need Overwolf's exclusive input mode. Entered
      // BEFORE the load can settle, so the order is always enter → (close) → exit: a close
      // during the load must never leave the game with its input intercepted.
      api.enterExclusiveMode();
      void overlay.window.loadFile(path.join(app.getAppPath(), 'renderer', 'index.html'), { query: { overlay: '1' } });
    } catch (err) {
      this.deps.log('overlay: could not open', String(err));
    } finally {
      this.opening = false;
    }
  }
}
