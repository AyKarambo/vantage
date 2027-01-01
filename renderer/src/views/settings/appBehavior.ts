import { h, render } from '../../dom';
import type { AppInfo, AppUiSettings } from '../../../../src/shared/contract';
import { bridge } from '../../bridge';
import { button, card, select, settingRow, toggleRow } from '../../components/primitives';
import { toast } from '../../components/toast';
import { captureFocus } from '../../focusMemory';
import { formatClaudeDesktopMcpConfig } from '../../../../src/core/mcpConfig';
import { DEFAULT_OVERLAY_HOTKEY, hotkeyFromEvent, hotkeyLabel } from '../../../../src/core/overlay';
import { ZOOM_OPTIONS, ZOOM_DEFAULT, syncZoom } from '../../zoom';
import { store } from '../../store';
import type { ViewContext } from '../view';
import { developerSection } from './developer';

/** The last settings + build info this card painted — survives re-renders so the card never collapses back to "Loading…". */
let cached: { settings: AppUiSettings; info: AppInfo | null } | null = null;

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
  return settingRow('Overlay hotkey', h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
    btn,
    hotkeyIsDefault(s) ? null : button('Reset', {
      variant: 'ghost', onClick: () => apply({ overlayHotkey: DEFAULT_OVERLAY_HOTKEY }),
    }),
  ), 'Needs Ctrl, Alt or Shift, so a plain key is never taken from the game.');
}

const hotkeyIsDefault = (s: AppUiSettings): boolean => hotkeyLabel(s.overlayHotkey) === hotkeyLabel(DEFAULT_OVERLAY_HOTKEY);

/** The resolved bridge path + a one-click Claude Desktop config copy, shown while MCP is on (W4). */
function mcpBridgeBlock(bridgePath: string): HTMLElement {
  return h('div', { style: { marginTop: '8px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
    h('code', { class: 'mono u-dim', style: { fontSize: 'var(--fs-caption)', wordBreak: 'break-all' } }, bridgePath),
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
      settingRow('Text size', select(
        ZOOM_OPTIONS.map((o) => ({ value: String(o.value), label: o.label })),
        String(s.uiZoom ?? ZOOM_DEFAULT),
        (v) => { syncZoom(Number(v)); apply({ uiZoom: Number(v) }); },
      ), 'Also Ctrl and + or −.'),
      toggleRow({
        label: 'Run at login',
        on: s.runAtLogin,
        onChange: () => apply({ runAtLogin: !s.runAtLogin }),
        hint: 'Starts hidden in the tray.',
      }),
      toggleRow({
        label: 'Demo data',
        on: s.demoPreference === 'on',
        onChange: () => apply({ demoPreference: s.demoPreference === 'on' ? 'off' : 'on' }),
        hint: ctx.data.hasRealHistory ? 'No visible effect — you have tracked games.' : 'A sample season to look around with, until you have games of your own.',
      }),
      toggleRow({
        label: 'Tell me when tracking is down',
        on: s.gepNotifications,
        onChange: () => apply({ gepNotifications: !s.gepNotifications }),
        hint: 'A notification when Overwolf’s game events fail, and when they are back.',
      }),
      toggleRow({
        label: 'Live kill feed',
        on: s.liveKillFeed,
        onChange: () => apply({ liveKillFeed: !s.liveKillFeed }),
        hint: 'On the Live screen.',
      }),
      toggleRow({
        label: 'Live stats per round',
        on: s.liveRoundStats,
        onChange: () => apply({ liveRoundStats: !s.liveRoundStats }),
        hint: 'Off shows the whole match, like the game’s own scoreboard.',
      }),
      toggleRow({
        label: 'Detect scrims',
        on: s.scrimDetection,
        onChange: () => apply({ scrimDetection: !s.scrimDetection }),
        hint: 'Full custom lobbies show up in Review. Scrims never count toward rank or readiness.',
      }),
      toggleRow({
        label: 'Open Live on match start',
        on: s.autoSwitchToLive,
        onChange: () => apply({ autoSwitchToLive: !s.autoSwitchToLive }),
        hint: 'Never pulls Vantage in front of your game.',
      }),
      toggleRow({
        label: 'Open Review on match end',
        on: s.autoSwitchToReview,
        onChange: () => apply({ autoSwitchToReview: !s.autoSwitchToReview }),
        hint: 'Never pulls Vantage in front of your game.',
      }),
      h('div', null,
        toggleRow({
          label: 'In-game quick log (overlay)',
          on: s.overlayEnabled,
          onChange: () => apply({ overlayEnabled: !s.overlayEnabled }),
          info: 'Uses Overwolf’s own overlay and shows no live data. While off, Vantage doesn’t ask Overwolf to inject '
            + 'Overwatch at all. Turning it off closes the overlay, but a game it was already injected into stays so until '
            + 'Overwatch restarts.',
          hint: 'A hotkey opens Review and Log match over Overwatch, only between matches. Applies from the next Overwatch start.',
        }),
        s.overlayEnabled ? hotkeyCapture(s, apply) : null,
      ),
      h('div', null,
        toggleRow({
          label: 'Let an AI assistant read and log (MCP)',
          on: s.mcpEnabled,
          onChange: () => apply({ mcpEnabled: !s.mcpEnabled }),
          // Say plainly what having this on exposes — the pipe is reachable by
          // any program running as this user — as the one inline line, since
          // it's the fact that should decide whether to leave it on.
          hint: s.mcpEnabled ? 'Any program running as you can reach it while on — turn it off when unused.' : 'Works with Claude Desktop and Claude Code, only on this computer.',
        }),
        // W4 — turning the toggle on used to leave you to find the absolute
        // bridge path by hand from the README; the main process already
        // resolves it (packaged vs dev), so show it and offer the exact
        // Claude Desktop config block instead of making anyone type it.
        s.mcpEnabled && info?.mcpBridgePath ? mcpBridgeBlock(info.mcpBridgePath) : null,
      ),
      // Dev builds only: the release bundle compiles this branch (and developer.ts) out.
      __DEV_TOOLS__ ? developerSection(ctx, s, apply) : null,
    );
    focus.restore();
  }

  return card({ title: 'App behavior' }, body);
}
