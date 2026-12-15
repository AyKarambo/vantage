import { h, render } from '../../dom';
import type { AppInfo, AppUiSettings } from '../../../../src/shared/contract';
import { bridge } from '../../bridge';
import { button, card, select, toggleRow } from '../../components/primitives';
import { toast } from '../../components/toast';
import { infoTip } from '../../components/infoTip';
import { captureFocus } from '../../focusMemory';
import { formatClaudeDesktopMcpConfig } from '../../../../src/core/mcpConfig';
import { DEFAULT_OVERLAY_HOTKEY, hotkeyFromEvent, hotkeyLabel } from '../../../../src/core/overlay';
import { ZOOM_OPTIONS, ZOOM_DEFAULT, syncZoom } from '../../zoom';
import { store } from '../../store';
import type { ViewContext } from '../view';
import { developerSection } from './developer';

/** The last settings + build info this card painted — survives re-renders so the card never collapses back to "Loading…". */
let cached: { settings: AppUiSettings; info: AppInfo | null } | null = null;

/** Tags `el` as a Settings rail target. */
function tagged(el: HTMLElement, key: string): HTMLElement {
  el.dataset.settingsSection = key;
  return el;
}

/** Close-to-tray + run-at-login + demo data — plus, in dev builds only, the Developer section. */
export function appBehaviorCard(ctx: ViewContext): HTMLElement {
  const body = h('div', { class: 'stack', style: { gap: '10px', marginTop: '4px' } }, h('div', { class: 'hint' }, 'Loading…'));
  // AppInfo is a build-constant (packaged / devMode); fetched alongside settings.
  let info: AppInfo | null = null;

  const load = (): void => {
    void Promise.all([bridge.getAppSettings(), bridge.getAppInfo()]).then(([s, i]) => {
      info = i;
      paint(s);
    });
  };
  // Repaint from the last read at once (#339): a Settings re-render (any
  // Coaching toggle refreshes the snapshot) rebuilds this card, and a
  // "Loading…" stub in its place shrank the page for a tick — enough for the
  // shell's scroll restore to be clamped, which read as the page jumping.
  if (cached) {
    info = cached.info;
    paint(cached.settings);
  }
  load();

  // demoPreference changes the dashboard payload (badge, targets, KPIs), so it
  // needs a store refetch; the other toggles don't touch the dashboard.
  const refetchIfDemo = (p: Partial<AppUiSettings>): void => {
    if (p.demoPreference !== undefined) void store.refresh();
  };

  // Settings apply instantly; the chip flips to show the new state, so no toast.
  function apply(patch: Partial<AppUiSettings>): void {
    void bridge.setAppSettings(patch).then((applied) => {
      paint(applied);
      refetchIfDemo(patch);
    });
  }

  /**
 * The overlay hotkey: shows the current combination; click it, then press the new one.
 * Recorded from `e.code` (the physical key, whatever the layout). Esc cancels.
 */
function hotkeyCapture(s: AppUiSettings, apply: (patch: Partial<AppUiSettings>) => void): HTMLElement {
  const label = hotkeyLabel(s.overlayHotkey);
  const btn = button(label, {
    variant: 'ghost',
    title: 'Click, then press the new key combination (Esc cancels)',
    onClick: () => {
      btn.textContent = 'Press a combination…';
      const onKey = (e: KeyboardEvent): void => {
        if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; // wait for the main key
        e.preventDefault();
        e.stopImmediatePropagation(); // the app's own shortcuts must not act on the combo being recorded
        window.removeEventListener('keydown', onKey, true);
        const hotkey = hotkeyFromEvent(e);
        if (e.key === 'Escape') btn.textContent = label;
        else if (hotkey) apply({ overlayHotkey: hotkey });
        else {
          btn.textContent = label;
          toast('Use Ctrl, Alt or Shift plus a letter, digit, F-key or arrow');
        }
      };
      window.addEventListener('keydown', onKey, true);
    },
  });
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
    h('span', { class: 'toggle-row-label' }, 'Overlay hotkey',
      infoTip('Opens and closes the quick-log overlay while Overwatch is running. It needs a modifier so a plain key '
        + 'is never taken from the game. Opens only between matches.', { label: 'About Overlay hotkey' })),
    btn,
    hotkeyIsDefault(s) ? null : button('Reset', {
      variant: 'ghost', onClick: () => apply({ overlayHotkey: DEFAULT_OVERLAY_HOTKEY }),
    }),
  );
}

const hotkeyIsDefault = (s: AppUiSettings): boolean => hotkeyLabel(s.overlayHotkey) === hotkeyLabel(DEFAULT_OVERLAY_HOTKEY);

/** The resolved bridge path + a one-click Claude Desktop config copy, shown while MCP is on (W4). */
function mcpBridgeBlock(bridgePath: string): HTMLElement {
  return h('div', { style: { marginTop: '8px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
    h('code', { class: 'mono u-dim', style: { fontSize: '11px', wordBreak: 'break-all' } }, bridgePath),
    button('Copy Claude Desktop config', {
      variant: 'ghost',
      title: 'Copies the mcpServers JSON block Claude Desktop’s config file expects.',
      onClick: () => {
        void navigator.clipboard.writeText(formatClaudeDesktopMcpConfig(bridgePath)).then(
          () => toast('Config copied to clipboard'),
          () => toast('Couldn’t copy — clipboard unavailable'),
        );
      },
    }),
  );
}

/**
   * Each row is **Label** ⓘ · control (#339): the "what does this do / why"
   * prose sits behind the ⓘ, and the muted line underneath is kept only for a
   * fact the decision needs — what closing the window does right now, that
   * demo data has no effect, that the MCP pipe is reachable while it's on.
   */
  function paint(s: AppUiSettings): void {
    cached = { settings: s, info };
    // A toggle here repaints this card in place, which replaces the switch the
    // player just pressed — put focus back on its replacement.
    const focus = captureFocus(body);
    render(body,
      toggleRow({
        label: 'Keep Vantage in the tray on close',
        on: s.closeToTray,
        onChange: () => apply({ closeToTray: !s.closeToTray }),
        hint: s.closeToTray
          ? 'Closing the window (✕) keeps tracking games in the background.'
          : 'Closing the window (✕) quits Vantage entirely.',
      }),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
        h('span', { class: 'toggle-row-label' }, 'Text size',
          infoTip('Zooms the whole app. Also Ctrl+= / Ctrl+- to step, Ctrl+Shift+0 to reset — see the ? cheatsheet.',
            { label: 'About Text size' })),
        select(
          ZOOM_OPTIONS.map((o) => ({ value: String(o.value), label: o.label })),
          String(s.uiZoom ?? ZOOM_DEFAULT),
          (v) => { syncZoom(Number(v)); apply({ uiZoom: Number(v) }); },
        ),
      ),
      toggleRow({
        label: 'Run at login',
        on: s.runAtLogin,
        onChange: () => apply({ runAtLogin: !s.runAtLogin }),
        info: 'Starts hidden in the tray so it never steals focus from a game.',
      }),
      toggleRow({
        label: 'Demo data',
        on: s.demoPreference === 'on',
        onChange: () => apply({ demoPreference: s.demoPreference === 'on' ? 'off' : 'on' }),
        info: 'Preloads a realistic sample season to explore the app. Real data always wins: once you have tracked '
          + 'games this has no visible effect, and applies again only if your history is empty.',
        hint: ctx.data.hasRealHistory ? 'No visible effect — you have tracked games.' : undefined,
      }),
      toggleRow({
        label: 'GEP alerts',
        on: s.gepNotifications,
        onChange: () => apply({ gepNotifications: !s.gepNotifications }),
        info: 'Notifies you when Overwatch game events go down (an Overwolf outage) and when they recover. '
          + 'The in-app banner shows either way.',
      }),
      toggleRow({
        label: 'Live kill feed',
        on: s.liveKillFeed,
        onChange: () => apply({ liveKillFeed: !s.liveKillFeed }),
        info: 'Shows the kill feed on the Live screen. Off stops the feed being sent to the window at all; the '
          + 'scoreboard, per-team totals and players-you’ve-met section stay as they are.',
      }),
      toggleRow({
        label: 'Live stats per round',
        on: s.liveRoundStats,
        onChange: () => apply({ liveRoundStats: !s.liveRoundStats }),
        info: 'The Live scoreboard and team totals reset at every round change, so each round reads on its own. '
          + 'Off shows the whole match, like the game’s own scoreboard. You can also switch it on the Live screen.',
      }),
      toggleRow({
        label: 'Detect scrims',
        on: s.scrimDetection,
        onChange: () => apply({ scrimDetection: !s.scrimDetection }),
        info: 'A custom game with a full lobby on a competitive map lands in Review, where you can save it as a '
          + 'scrim. Scrims get their own list on Matches and never count toward rank, placements, readiness or tilt. '
          + 'Scrim workshop codes work the same way.',
      }),
      toggleRow({
        label: 'Open Live on match start',
        on: s.autoSwitchToLive,
        onChange: () => apply({ autoSwitchToLive: !s.autoSwitchToLive }),
        info: 'Switches to the Live screen when a match starts. Never pulls Vantage in front of your game.',
      }),
      toggleRow({
        label: 'Open Review on match end',
        on: s.autoSwitchToReview,
        onChange: () => apply({ autoSwitchToReview: !s.autoSwitchToReview }),
        info: 'Opens that game’s Review page when the match ends — or Needs result, if no result came through. '
          + 'Never pulls Vantage in front of your game.',
      }),
      h('div', null,
        toggleRow({
          label: 'In-game quick log (overlay)',
          on: s.overlayEnabled,
          onChange: () => apply({ overlayEnabled: !s.overlayEnabled }),
          info: 'A hotkey opens Review and Log match over Overwatch so you don’t have to alt-tab, using Overwolf’s '
            + 'overlay. It only opens between matches — never during one — and shows no live data. Off by default; '
            + 'while off, Vantage doesn’t ask Overwolf to inject Overwatch at all.',
          hint: 'Takes effect the next time Overwatch starts. Turning it off closes the overlay, but a game it was '
            + 'already injected into stays so until Overwatch restarts.',
        }),
        s.overlayEnabled ? hotkeyCapture(s, apply) : null,
      ),
      h('div', null,
        toggleRow({
          label: 'MCP endpoint',
          on: s.mcpEnabled,
          onChange: () => apply({ mcpEnabled: !s.mcpEnabled }),
          info: 'Lets an AI assistant (Claude Desktop or Claude Code) read your stats and log matches, reviews and '
            + 'targets for you, over a local-only connection. Nothing is sent anywhere by Vantage itself. Takes '
            + 'effect immediately.',
          // Say plainly what having this on exposes — the pipe is reachable by
          // any program running as this user — as the one inline line, since
          // it's the fact that should decide whether to leave it on.
          hint: s.mcpEnabled ? 'Any program running as you can reach it while on — turn it off when unused.' : undefined,
        }),
        // W4 — turning the toggle on used to leave you to find the absolute
        // bridge path by hand from the README; the main process already
        // resolves it (packaged vs dev), so show it and offer the exact
        // Claude Desktop config block instead of making anyone type it.
        s.mcpEnabled && info?.mcpBridgePath ? mcpBridgeBlock(info.mcpBridgePath) : null,
      ),
      // Dev builds only: the release bundle compiles this branch (and developer.ts) out.
      // Tagged so the Settings rail's "Developer" category can jump straight to it.
      __DEV_TOOLS__ ? tagged(developerSection(ctx, s, apply), 'developer') : null,
    );
    focus.restore();
  }

  return card({ title: 'App behavior' }, body);
}
