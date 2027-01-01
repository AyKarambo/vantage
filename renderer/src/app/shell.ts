/**
 * The application shell: frameless title bar, sidebar navigation, the content
 * host, and the status bar. It owns the view registry and re-renders the active
 * view whenever the store changes. Views stay dumb — they receive a snapshot and
 * a small context of callbacks.
 */
import { h, render } from '../dom';
import type { AppState, ViewId, ViewParams } from '../store';
import { sameParams } from '../backStack';
import { captureFocus } from '../focusMemory';
import type { AppUiSettings, DashboardData, GameLoggedPayload, GepStatusPayload, LogLevel, ProAccess, Role, SessionTraining } from '../../../src/shared/contract';
import type { BreakReminderSettings } from '../../../src/core/breakReminder';
import { shouldAutoSwitch } from '../../../src/core/accountsManage';
import { demoTransition } from '../../../src/core/demoPreference';
import { DETAIL_PARENT, statusText, store } from '../store';
import { bridge } from '../bridge';
import { getGepStatus, initGepStatus, subscribeGepStatus } from '../gepStatus';
import { getLiveMatch, initLiveMatch, subscribeLiveMatch, subscribeMatchStart } from '../liveMatch';
import { getDevModeAuthStatus, initDevModeAuthStatus, subscribeDevModeAuthStatus } from '../devModeAuthStatus';
import { classifyDevModeBadge } from '../../../src/core/devMode';
import { liveTeamKills } from '../../../src/core/liveMatch';
import { initShortcuts, overlayCapturing, registerShortcut, shortcutGroups } from '../shortcuts';
import { isUpwardAction, nextScrollTop, resolveScroller, type ScrollAction } from '../scrollNav';
import { openPopover } from '../components/popover';
import { openModal } from '../components/overlay';
import { mountToastHost, toast } from '../components/toast';
import { skeletonView } from '../components/skeleton';
import { button } from '../components/primitives';
import { clickableRow } from '../components/clickableRow';
import { matchClock, pct, relTime, roleLabel, signed, streakText } from '../format';
import { getWinrateScheme, setWinrateScheme, wrHsl } from '../theme';
import { WINRATE_SCHEME_OPTIONS } from '../winrateScheme';
import { getDensity, setDensity, DENSITY_OPTIONS } from '../density';
import { initZoom, zoomIn, zoomOut, zoomReset } from '../zoom';
import { accountPlacementNote, rankParts } from '../../../src/core/rankDisplay';
import { classifyGameType } from '../../../src/core/matchFilter';
import { RECENT_REVIEW_WINDOW_MS } from '../../../src/core/dashboardData';
import { maybeOfferPlacements } from './placementOffer';
import { openRankAdjustment } from './rankAdjustment';
import { roleStatus } from '../roleStatus';
import { sidebarChip } from '../sidebarChip';
import {
  overviewIcon, liveIcon, reviewIcon, matchesIcon, playersIcon, focusIcon, targetsIcon, mentalIcon,
  readinessIcon, heroesIcon, mapsIcon, trendsIcon, logsIcon, settingsIcon, aboutIcon, faqIcon,
} from '../components/icons';
import { overview } from '../views/overview';
import { live, liveClockText } from '../views/live';
import { matches } from '../views/matches';
import { matchDetail } from '../views/matchDetail';
import { players } from '../views/players';
import { playerHistory } from '../views/playerHistory';
import { maps } from '../views/maps';
import { heroes } from '../views/heroes';
import { focus } from '../views/focus';
import { mental } from '../views/mental';
import { trends } from '../views/trends';
import { readiness } from '../views/readiness';
import { targets } from '../views/targets';
import { targetDetail } from '../views/targets/detail';
import { accountDetail } from '../views/accountDetail';
import { notion } from '../views/notion';
import { review } from '../views/review';
import { ensureFeed as ensureLogFeed, logViewer, pauseFollow, subscribeLogStats, type LogStats } from '../views/logViewer';
import { settings } from '../views/settings';
import { about } from '../views/about';
import { faq } from '../views/faq';
import { filterBar, filterBarReason, type ViewContext, type ViewRender } from '../views/view';
import { gradedThisSession, migrateLegacyReviews } from '../reviews';
import { isLockedView, proViewOf, showsProBadge, type ProView } from '../proAccess';
import { proLockView, proPreviewBanner } from '../components/proLock';
import { prefs } from '../prefs';
import { openLogMatch } from './log-match';
import { openPalette } from './palette';
import { openOnboarding, shouldOnboard } from './onboarding';
import { openDataLocationPrompt } from './dataLocationPrompt';
import { openWhatsNewPrompt } from './whatsNewPrompt';
import { changelogSince, shouldShowWhatsNew } from '../../../src/core/whatsNew';
import { CHANGELOG } from '../generated/changelog';
import { sessionModeToggle, setSessionMode, trainingAvailable } from '../components/sessionModeToggle';

// matchDetail, playerHistory, targetDetail and accountDetail are parameterized views: registered
// here (routable) but not in NAV — the sidebar keeps their parent list highlighted.
const VIEWS: Record<ViewId, ViewRender> = { overview, live, review, matches, matchDetail, players, playerHistory, targetDetail, accountDetail, maps, heroes, focus, mental, trends, readiness, targets, notion, logs: logViewer, settings, about, faq };

/** Views that suppress the global filter bar — their data is account-agnostic
 *  (readiness tracks the player, not a per-account selection) or otherwise
 *  unaffected by it, so showing the bar would imply a control that does nothing.
 *  playerHistory is a cross-history drill-down over the full local index — the
 *  all-time record under Players, whose own list IS filter-scoped. faq
 *  is static help copy, unaffected by any filter. */
const FILTERLESS_VIEWS: ReadonlySet<ViewId> = new Set(['readiness', 'about', 'playerHistory', 'faq', 'live', 'settings', 'accountDetail', 'logs']);

/** Readiness shares its tab strip with filtered screens, so its bar stays mounted
 *  with a reason in it — dropping it would make the tabs jump. Every other
 *  {@link FILTERLESS_VIEWS} screen just has no bar. */
const FILTERLESS_REASON: Partial<Record<ViewId, string>> = {
  readiness: 'Readiness reads your whole history, every account — the verdict would be wrong scoped to a slice of it.',
};

/** Display order for the account switcher's per-role expansion. */
const SWITCHER_ROLES: Role[] = ['tank', 'damage', 'support', 'openQ', 'tank6', 'damage6', 'support6'];

interface NavItem {
  id: ViewId;
  label: string;
  /**
   * A text glyph (rendered as-is), or a FACTORY for an inline-SVG node — a
   * factory, not a built node, since the icon is also reused in the command
   * palette's Screen rows (K6): a DOM node can only live in one place at a
   * time, so the persistent sidebar button and a palette row (rebuilt on
   * every keystroke) each need their own fresh instance, not the same one
   * fought over.
   */
  icon: string | (() => Node);
  /**
   * The digit this screen answers to as `Ctrl+<key>` — a property OF the screen,
   * not of its position. Shortcuts used to be handed out by sidebar order and
   * capped at nine, so inserting an item renumbered everything below it and
   * silently pushed the tenth off the end entirely. Omit it and the screen has
   * no digit shortcut (the palette still reaches it).
   *
   * `0` is the tenth key on the row, not a zeroth screen. There is no
   * application menu, so Electron registers no zoom accelerator to collide with
   * it — the browser preview is the one place the host may still steal it.
   */
  key?: number;
}

/**
 * Below this width the sidebar auto-collapses to an icon rail when the user
 * hasn't pinned an explicit state (W7) — matches the width `minWidth: 960`
 * (dashboardWindow.ts) is chosen against, so Win+Left/Right snapping to half
 * a 1080p display lands inside the "auto-collapsed" range rather than
 * leaving the nav a keyhole at the window's actual minimum size.
 */
const SIDEBAR_NARROW_QUERY = window.matchMedia('(max-width: 1180px)');

// Regrouped by moment (K6) rather than the old Workspace/Insights/App split,
// which mixed screens by "kind of thing" instead of when you'd reach for
// them — Focus and Targets are one workflow but sat three items apart under
// Insights, Readiness sat under Insights despite rendering without the filter
// bar, and Live sat between Overview and Review despite being neither.
const NAV: Array<{ group: string; items: NavItem[] }> = [
  {
    group: 'Now',
    items: [
      // Digits are pinned per screen (see NavItem.key), so this list can be
      // reordered or added to without moving anyone's muscle memory. Players
      // takes Ctrl+0 — the tenth key — rather than displacing Maps..Trends.
      { id: 'overview', label: 'Home', icon: overviewIcon, key: 1 },
      { id: 'live', label: 'Live', icon: liveIcon, key: 2 },
    ],
  },
  {
    group: 'After the session',
    items: [
      { id: 'review', label: 'Review', icon: reviewIcon, key: 3 },
      { id: 'matches', label: 'Matches', icon: matchesIcon, key: 4 },
      { id: 'players', label: 'Players', icon: playersIcon, key: 0 },
    ],
  },
  {
    // Focus kept as its own screen next to Targets rather than folded into
    // it — the spec's "Overview teases → Focus prioritizes → Targets
    // commits" hierarchy needs Focus to still be reachable on its own.
    group: 'Improve',
    items: [
      { id: 'focus', label: 'Focus', icon: focusIcon, key: 7 },
      { id: 'targets', label: 'Targets', icon: targetsIcon },
      { id: 'mental', label: 'Mental', icon: mentalIcon, key: 8 },
      { id: 'readiness', label: 'Readiness', icon: readinessIcon },
    ],
  },
  {
    group: 'Reference',
    items: [
      { id: 'heroes', label: 'Heroes', icon: heroesIcon, key: 6 },
      { id: 'maps', label: 'Maps', icon: mapsIcon, key: 5 },
      { id: 'trends', label: 'Trends', icon: trendsIcon, key: 9 },
    ],
  },
  {
    // Data and App were separate groups until the nav outgrew the sidebar. They
    // were a thin distinction to begin with — "your data lives here" vs "the app
    // lives here" is not a split anyone navigates by — and merging them buys back
    // a whole group header without hiding anything.
    group: 'App',
    items: [
      { id: 'logs', label: 'Logs', icon: logsIcon },
      { id: 'settings', label: 'Settings', icon: settingsIcon },
      { id: 'about', label: 'About', icon: aboutIcon },
      { id: 'faq', label: 'FAQ', icon: faqIcon },
    ],
  },
];

/**
 * Screens that share one sidebar entry and switch with tabs at the top of the
 * page (UX board 01): the sidebar names a handful of places instead of every
 * screen, so a newcomer doesn't have to learn what Focus, Targets, Mental and
 * Readiness each are before finding their way around. `NAV` above stays the
 * registry of every screen — the palette and the Ctrl+digit keys still list
 * them one by one.
 */
interface NavSection { label: string; icon: () => Node; views: ViewId[] }
const SECTIONS: NavSection[] = [
  { label: 'Improve', icon: focusIcon, views: ['focus', 'targets', 'mental', 'readiness'] },
  { label: 'Stats', icon: trendsIcon, views: ['heroes', 'maps', 'trends', 'players'] },
];

/** The sidebar, top to bottom: the places you go every day … */
const SIDEBAR_MAIN: Array<ViewId | NavSection> = ['overview', 'live', 'review', 'matches', ...SECTIONS];
/** … and, in a compact row at the bottom that nothing covers, the ones you rarely need. */
const SIDEBAR_FOOTER: ViewId[] = ['settings', 'faq', 'logs', 'about'];

const NAV_ITEMS = new Map(NAV.flatMap((g) => g.items).map((i) => [i.id, i]));
const sectionOf = (view: ViewId): NavSection | undefined => SECTIONS.find((s) => s.views.includes(view));

export class App {
  private readonly sidebarHost = h('aside', { class: 'sidebar' });
  // Persistent sidebar nodes. The sidebar is built once and then mutated in
  // place, so a background refresh (notably the window-focus refetch, which
  // patches `refreshing` synchronously) can never tear down a nav button
  // between its mousedown and mouseup. A rebuilt button mid-click swallows the
  // click — that was the "have to click a screen twice to switch it" bug.
  private readonly avatarEl = h('div', { class: 'avatar' });
  private readonly accountNameEl = h('div', { class: 'account-name' });
  private readonly accountSubEl = h('div', { class: 'account-sub' });
  private readonly accountChip = h('div', {
    class: 'sidebar-account',
    role: 'button',
    tabindex: '0',
    title: 'Switch account · manage accounts',
    on: {
      click: (e: Event) => { const d = store.get().data; if (d) this.openAccountSwitcher(e.currentTarget as HTMLElement, d); },
      keydown: (e: Event) => {
        const key = (e as KeyboardEvent).key;
        const d = store.get().data;
        if ((key === 'Enter' || key === ' ') && d) { e.preventDefault(); this.openAccountSwitcher(e.currentTarget as HTMLElement, d); }
      },
    },
  },
    this.avatarEl,
    h('div', { class: 'row-main' }, this.accountNameEl, this.accountSubEl),
    h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, '▾'),
  );
  /** Each screen's sidebar button — a section's screens all map to its one entry. */
  private readonly navButtons = new Map<ViewId, HTMLButtonElement>();
  /** The screen each section last showed, so its sidebar entry returns there. */
  private readonly lastInSection = new Map<NavSection, ViewId>();
  private readonly sessionBody = h('div');
  private readonly sessionCardEl = h('div', { class: 'sidebar-session' },
    h('div', { class: 'nav-group' }, 'Current session'),
    this.sessionBody,
  );
  /** Collapse/expand the rail (Ctrl B does the same). A full-width bar of its
   *  own, directly below the account chip, so it reads as a clear control
   *  rather than a small corner glyph — see .sidebar-collapse in app.css.
   *  Persistent like every other sidebar node — applyCollapsed mutates the
   *  icon/label spans in place, the button is never rebuilt per state. */
  private readonly collapseIcon = h('span', { class: 'sidebar-collapse-icon' }, '«');
  private readonly collapseLabel = h('span', { class: 'sidebar-collapse-label' }, 'Collapse');
  private readonly collapseToggle = h('button', {
    class: 'sidebar-collapse',
    on: { click: () => this.toggleCollapsed() },
  }, this.collapseIcon, this.collapseLabel) as HTMLButtonElement;
  private sidebarBuilt = false;
  private readonly gepBanner = h('div', { class: 'gep-banner hidden' });
  private readonly filterHost = h('div', { class: 'filterbar-wrap hidden' });
  private readonly contentHost = h('main', { class: 'content' });
  private readonly statusLabel = h('span', { class: 'status-label' }, 'Loading…');
  private readonly busySpin = h('span', { class: 'busy-indicator hidden', title: 'Refreshing…' });
  private readonly staleLink = h('button', {
    class: 'stale-link hidden',
    title: 'The last refresh failed — click to retry',
    on: { click: () => void store.refresh() },
  }, '⚠ stale — retry');
  // A real button (F2), not a span with a click handler — so it's keyboard-
  // reachable and its cursor and intent are honest before you even click.
  private readonly demoBadge = h('button', {
    class: 'badge badge--demo hidden',
    style: { border: 'none', cursor: 'pointer', font: 'inherit' },
    title: 'Sample season — click to turn demo data off',
    on: { click: () => store.setView('settings', { section: 'appBehavior' }) },
  }, 'Demo data');
  private readonly devBadge = h('span', { class: 'badge badge--dev hidden' });
  private readonly gepDot = h('span', { class: 'status-dot' });
  private readonly gepLabel = h('span', { class: 'gep-label' }, '');
  /** What the content host currently shows — re-render only when this changes. */
  private lastRendered: { data: DashboardData; view: ViewId; params: ViewParams; epoch: number } | null = null;
  /** The snapshot the filter bar was last built for. Background refreshes patch
   *  `refreshing`/`status` without changing `data`, so re-rendering the bar then
   *  would tear down its live controls mid-click and swallow the click — the
   *  same class of bug as the sidebar rebuild. Only rebuild on a new snapshot. */
  private lastFilterData: DashboardData | null = null;
  private lastFilterView: ViewId | null = null;
  /** True while a pointer is held down inside the content host. A same-route
   *  data refresh that lands mid-press is deferred (see {@link renderContent})
   *  rather than tearing the pressed element out from under its click — the same
   *  class of bug as the sidebar/filter-bar rebuilds, but async and rarer. */
  private contentPressed = false;
  /** A content refresh held back during a press; flushed once the press ends. */
  private pendingContentRender = false;
  /** Per-route scroll positions, restored when navigating back (session only). */
  private readonly scrollMemory = new Map<string, number>();

  constructor(mount: HTMLElement) {
    render(mount, this.build());
    store.subscribe((state) => this.onState(state));
    // Only matters while the pref is 'auto' (applyCollapsed resolves that
    // against the query's live match state either way) — registered once,
    // for the window's lifetime.
    SIDEBAR_NARROW_QUERY.addEventListener('change', () => this.applyCollapsed());
    this.bindGlobals();
    mountToastHost();
    initGepStatus();
    subscribeGepStatus(() => { this.renderGepIndicator(); this.renderGepBanner(); });
    this.renderGepIndicator();
    this.renderGepBanner();
    // The live-match feed. The nav dot is mutated in place (never rebuilt), so
    // a push landing mid-click can't swallow the click — the same discipline
    // the rest of the sidebar follows.
    initLiveMatch();
    subscribeLiveMatch(() => this.renderLiveNav());
    this.renderLiveNav();
    subscribeMatchStart(() => this.switchToLiveIfWanted());
    // Start the log feed at shell mount, not on Logs' first render (W5) — the
    // error/warning counter should reflect the whole session, since a player
    // usually opens Logs BECAUSE something already went wrong, not before.
    ensureLogFeed();
    subscribeLogStats((stats) => this.renderLogsNav(stats));
    initDevModeAuthStatus();
    subscribeDevModeAuthStatus(() => this.renderDevBadge());
    this.renderDevBadge();
    initZoom();
    // A no-outcome match held (or resolved) refetches so the Review "Needs
    // result" section stays in step with the pending store.
    bridge.onPendingChanged((p) => {
      void store.refresh();
      // A match that ended without a confirmed result is "the end of a match" too:
      // it is waiting under Review's Needs-result card, not in history.
      if (p?.held) void this.switchToReviewIfWanted({ matchId: p.held, held: true });
    });
    // Any write that moves the dashboard — a review's ±SR, a rank anchor, a
    // placement run, an import — refetches, so the top-left rank chip can never
    // sit on a pre-write value. Covers writes this window didn't make itself
    // (the MCP server acting for the user), which is why it's a push and not a
    // rule each view has to remember.
    bridge.onDataChanged(() => void store.refresh());
    // Keep "updated Xm" honest while the app idles.
    setInterval(() => {
      const s = store.get();
      if (s.data && !s.stale && !s.error) this.statusLabel.textContent = statusText(s.data);
    }, 60_000);
    void store.refresh();
    // Live logging: a just-tracked or hand-logged match refetches the open
    // dashboard (composes with the focus-refresh below for pushes dropped
    // while the window was closed) — also following onto the account it
    // landed on when that differs from the one currently scoped (F4). ONE
    // subscription: a second, plain `() => store.refresh()` listener used to
    // sit beside this one, so every match paid for two full dashboard reads
    // instead of the one `logMatch`'s own push already promises (W8).
    bridge.onGameLogged((payload) => this.onGameLogged(payload));
    // The first-run demo prompt + tour are driven from onState once real data
    // has loaded (so the persisted demo choice is known before we decide).
  }

  /**
   * A competitive match was just recorded (live or hand-logged). When the view
   * is scoped to a specific account and the match landed on a DIFFERENT
   * configured/known account, switch the account filter onto it so the dashboard
   * follows the account being played — never from "All accounts", never for an
   * Unknown/unmapped account (see {@link shouldAutoSwitch}). Otherwise just pull
   * the fresh data in so the new match shows without waiting for a window focus.
   */
  private onGameLogged(payload: GameLoggedPayload): void {
    if (shouldAutoSwitch(store.get().filters.account, payload)) {
      store.setFilters({ account: payload.account }); // persists + refreshes
      // L3: this silently changes the WHOLE dashboard's account scope — worth
      // a notice on its own, distinct from the log card's own save toast
      // (which already names the account it stored). Live-tracked switches
      // are excluded: they land while the player is still in Overwatch,
      // looking at neither Vantage nor a toast either way.
      if (payload.source === 'manual') toast(`Now showing ${payload.account}`);
    } else {
      void store.refresh();
    }
    // An auto-tracked match never passes through the log form, which is the only
    // place that used to ask about placements — so a player who queued into
    // their first ranked game on a fresh account was never offered a run
    // (issue #200). Manual logs are excluded: the form asks for itself.
    //
    // Deliberately NOT gated on `document.hasFocus()`. This fires the moment a
    // live match ends, when the player is still in Overwatch and Vantage is
    // behind it by definition — a focus gate would skip exactly the case this
    // exists for. The modal simply waits until they alt-tab back.
    if (payload.source === 'gep') {
      void maybeOfferPlacements(payload.account, payload.role, () => void store.refresh());
      void this.switchToReviewIfWanted({ matchId: payload.matchId });
    }
  }

  /**
   * "Open Review on match end" (Settings → App behavior): once a live-tracked
   * match has been recorded — or held for a missing result (`held`) — open its
   * Review page. The setting is read when the push arrives, so a toggle applies
   * to the very next match. It moves the SCREEN only — never the window's focus
   * or visibility.
   *
   * Waits for a fresh dashboard first: Review's deep link only opens a card the
   * inbox already holds and consumes the link on its first render, so
   * navigating before the new match has landed would lose it.
   *
   * Does nothing while Review is already open. The refresh has already put the
   * game in front of you there, and navigating would only reset the card you are
   * working on — the case when you grade on a second screen, and also when you
   * set a held match's result (which records it, and so ends up here too).
   *
   * A held match lives in Review's Needs-result card, not in the inbox, so it
   * opens Review itself. A recorded one opens its own card — unless the Role
   * filter hides it from the inbox, in which case its own page opens rather than
   * an unrelated game's card.
   */
  private async switchToReviewIfWanted(match: { matchId: string; held?: boolean }): Promise<void> {
    try {
      if (!(await bridge.getAppSettings()).autoSwitchToReview) return;
      await store.refresh();
      const { view, data } = store.get();
      if (view === 'review') return;
      if (match.held) {
        if (data?.pendingMatches?.some((m) => m.matchId === match.matchId)) store.setView('review');
        return;
      }
      const inInbox = data?.reviewInbox.some((m) => m.matchId === match.matchId) ?? false;
      store.setView(inInbox ? 'review' : 'matchDetail', { matchId: match.matchId });
    } catch {
      /* settings unreadable or the refresh failed — stay where you are */
    }
  }

  /**
   * Catch-up for offers whose push never arrived: `DashboardWindow.push`
   * silently drops when no window is open, so a match tracked while Vantage was
   * closed (or minimized to tray) reaches no `onGameLogged` handler at all.
   * Asking again for the most recently played track on focus costs one IPC call
   * that answers `null` almost every time, and is what keeps the fix from
   * depending on the player happening to open Review.
   */
  private catchUpPlacementOffer(): void {
    const latest = store.get().data?.matches?.find((m) => classifyGameType(m.gameType) === 'competitive');
    if (!latest) return;
    void maybeOfferPlacements(latest.account, latest.role, () => void store.refresh());
  }

  private build(): HTMLElement {
    return h('div', { class: 'app' },
      this.titlebar(),
      h('div', { class: 'body' },
        this.sidebarHost,
        h('div', { class: 'content-col' }, this.gepBanner, this.filterHost, this.contentHost),
      ),
      h('footer', { class: 'statusbar' },
        h('button', {
          class: 'gep-indicator',
          title: 'Connection status — click for details',
          on: { click: (e) => this.openGepPopover(e.currentTarget as HTMLElement) },
        }, this.gepDot, this.gepLabel),
        this.statusLabel, this.busySpin, this.staleLink, this.demoBadge, this.devBadge,
        h('button', {
          class: 'statusbar-link',
          style: { marginLeft: 'auto', background: 'none', border: 'none', color: 'var(--text-2)', cursor: 'pointer', font: 'inherit', fontSize: 'var(--fs-caption)' },
          title: 'Help & FAQ — the intro tour is still one click away from there',
          on: { click: () => store.setView('faq') },
        }, 'Help'),
      ),
    );
  }

  private titlebar(): HTMLElement {
    const control = (label: string, cls: string, fn: () => void) =>
      h('button', { class: `win-btn ${cls}`, on: { click: fn } }, label);
    return h('header', { class: 'titlebar' },
      h('div', { class: 'titlebar-brand' }, h('span', { class: 'brand-mark' }), 'Vantage'),
      h('div', { class: 'titlebar-center' },
        h('button', { class: 'titlebar-search', on: { click: () => this.openPalette() } },
          h('span', { class: 'kbd' }, 'Ctrl K'), 'Search'),
        // L1: logging a match is the app's primary write, yet the only route
        // used to be Ctrl+K then typing/picking it, or this pill opening the
        // palette and still needing Enter — a real button + its own global
        // key (Ctrl+L, bound in bindGlobals) reaches it in one step from
        // anywhere.
        h('button', { class: 'titlebar-search titlebar-log', on: { click: () => openLogMatch(this.context()) } },
          '+ Log match', h('span', { class: 'kbd' }, 'Ctrl L')),
      ),
      h('div', { class: 'titlebar-controls' },
        control('—', 'win-btn--min', () => bridge.window.minimize()),
        control('▢', 'win-btn--max', () => bridge.window.toggleMaximize()),
        control('✕', 'win-btn--close', () => bridge.window.close()),
      ),
    );
  }

  private context(): ViewContext {
    const data = store.get().data!;
    return {
      data,
      params: store.get().params,
      navigate: (view, params) => store.setView(view, params),
      openLogMatch: () => openLogMatch(this.context()),
      setFilter: (patch) => store.setFilters(patch),
      refresh: () => void store.refresh(),
    };
  }

  /**
   * A Pro screen shown over the demo dataset from its lock page (#337) — the
   * one way a user with real history can see what Pro does. Held here, not in
   * the store: it's a transient view mode, dropped on leaving the screen.
   */
  private proPreview: { view: ProView; data: DashboardData } | null = null;

  /** The routed view, or — for a Pro screen without access — its lock page / demo preview. */
  private renderView(state: AppState): HTMLElement {
    const el = this.renderScreen(state);
    const section = sectionOf(DETAIL_PARENT[state.view as keyof typeof DETAIL_PARENT] ?? state.view);
    if (section) el.prepend(this.sectionTabs(section, state));
    return el;
  }

  /** The tab strip above a section's screens — the sidebar names the section, these the screens in it. */
  private sectionTabs(section: NavSection, state: AppState): HTMLElement {
    const active = DETAIL_PARENT[state.view as keyof typeof DETAIL_PARENT] ?? state.view;
    const access = state.data?.pro;
    return h('div', { class: 'section-tabs', role: 'tablist', 'aria-label': section.label },
      ...section.views.map((v) => {
        const item = NAV_ITEMS.get(v)!;
        return h('button', {
          class: `section-tab${v === active ? ' is-active' : ''}`,
          role: 'tab',
          'aria-selected': v === active ? 'true' : 'false',
          title: item.key !== undefined ? `${item.label} · ${comboLabel(`ctrl+${item.key}`)}` : item.label,
          on: { click: () => store.setView(v) },
        },
          item.label,
          access && showsProBadge(v, access) ? h('span', { class: 'nav-badge nav-badge--pro' }, 'PRO') : null,
        );
      }));
  }

  private renderScreen(state: AppState): HTMLElement {
    const ctx = this.context();
    const pro = proViewOf(state.view);
    const locked = isLockedView(state.view, ctx.data.pro);
    // Leaving the previewed screen (or gaining access) ends the preview.
    if (this.proPreview && (this.proPreview.view !== pro || !locked)) this.proPreview = null;
    if (pro && this.proPreview) {
      const el = VIEWS[state.view]({ ...ctx, data: this.proPreview.data });
      el.prepend(proPreviewBanner(() => this.endProPreview()));
      return el;
    }
    if (pro && locked) return proLockView(ctx, pro, { onPreview: () => void this.startProPreview(pro) });
    return VIEWS[state.view](ctx);
  }

  private async startProPreview(view: ProView): Promise<void> {
    try {
      const data = await bridge.getProPreview(store.get().filters);
      this.proPreview = { view, data };
      store.rerender();
    } catch {
      toast('The demo preview couldn’t load — try again in a moment.');
    }
  }

  private endProPreview(): void {
    this.proPreview = null;
    store.rerender();
  }

  /** The "PRO" badge on the Pro screens' nav items, mutated in place like the Review badge. */
  private updateProBadges(access: ProAccess | undefined): void {
    for (const [id, btn] of this.navButtons) {
      // A section's entry stands for several screens — its tabs carry the PRO marks.
      if (btn.dataset.section) continue;
      const show = !!access && showsProBadge(id, access);
      const existing = btn.querySelector<HTMLElement>('.nav-badge--pro');
      if (show && !existing) btn.append(h('span', { class: 'nav-badge nav-badge--pro', title: 'Part of Vantage Pro' }, 'PRO'));
      else if (!show) existing?.remove();
    }
  }

  private migrated = false;
  private firstRunHandled = false;
  /** The `isSample` this shell last observed — `undefined` until the first snapshot, so that one never itself reads as a transition (F2). */
  private lastIsSample: boolean | undefined;

  private onState(state: AppState): void {
    // Compare BEFORE overwriting — demoTransition needs the value from the
    // PREVIOUS call, not this one.
    const transition = demoTransition(this.lastIsSample, state.data?.isSample ?? false);
    this.lastIsSample = state.data?.isSample ?? false;
    if (transition === 'demo-retired') this.announceDemoRetired();

    this.renderSidebar(state);
    this.renderFilters(state);
    this.renderContent(state);
    this.statusLabel.textContent = state.status;
    this.busySpin.classList.toggle('hidden', !state.refreshing);
    this.staleLink.classList.toggle('hidden', !state.stale);
    this.demoBadge.classList.toggle('hidden', !state.data?.isSample);
    this.maybeFirstRun(state);
    // One-time legacy-review migration, only when real tracked history exists
    // (importing against the demo season's ids would drop data). Gated on
    // hasRealHistory, not isSample — a fresh-start user has neither.
    if (!this.migrated && state.data?.hasRealHistory) {
      this.migrated = true;
      void migrateLegacyReviews().then((imported) => {
        if (imported) void store.refresh();
      });
    }
  }

  /**
   * The demo season just retired (F2) — the moment history gains its first
   * real game, `effectiveDemo` flips every 150 sample games, 4 sample
   * accounts and however many sample targets over to whatever the player
   * actually has, with nothing said about it before this. A toast marks the
   * moment; resetting the dismissed pref re-arms the Overview unlock-ladder
   * card even if a PRIOR demo-retirement's card was already dismissed (rare,
   * but deleting your only real game brings demo back, and a later first
   * real game deserves the same announcement, not permanent silence).
   */
  private announceDemoRetired(): void {
    toast('Your first tracked game is in — the demo season retired. Everything from here is yours.', {
      action: { label: 'View Overview', run: () => store.setView('overview') },
    });
    prefs.set('firstRealGameBannerDismissed', false);
  }

  /**
   * Once, after the first real snapshot: ask where to keep data (only on a
   * fresh install — `needsFirstRunChoice`), then the tour — its own second
   * step folds in the demo-data choice when `demoPreference` is still
   * `'unset'` (F5: one ask, in place, instead of a separate blocking prompt
   * immediately followed by the tour restating the same choice) — then
   * (only if the tour didn't just run) "What's new". The data-location step
   * runs first because it must complete before meaningful data is written
   * (spec C1/C4).
   */
  private maybeFirstRun(state: AppState): void {
    if (this.firstRunHandled || !state.data) return;
    this.firstRunHandled = true;
    const openTour = (): void => {
      if (shouldOnboard()) {
        openOnboarding(state.data!.demoPreference === 'unset');
        // Never show "What's new" on the same launch as the intro tour — a
        // brand-new (or still-touring) user doesn't need release notes on top.
      } else {
        this.maybeWhatsNew();
      }
    };
    void bridge.getDataLocation().then((loc) => {
      if (loc.needsFirstRunChoice) openDataLocationPrompt(openTour);
      else openTour();
    });
  }

  /**
   * "What's new" — the two rules that decide this live in `src/core/whatsNew.ts`:
   * a fresh install (`lastSeenVersion` unset) shows nothing, but this is the one
   * place that fact is recorded, so the *next* update has something to compare
   * against — skip recording and the feature never fires for this user, ever.
   * An upgrade shows the modal and records `version` on dismissal (any dismissal
   * counts — see {@link openWhatsNewPrompt}). Everything else (same version,
   * older version, unparseable version) shows nothing and records nothing.
   */
  private maybeWhatsNew(): void {
    void Promise.all([bridge.getAppSettings(), bridge.getAppInfo()]).then(([settings, info]) => {
      const { lastSeenVersion } = settings;
      const { version } = info;
      if (lastSeenVersion === undefined) {
        // Fresh install: nothing to show, but record silently so an upgrade
        // from here on has a baseline to compare against.
        void bridge.setAppSettings({ lastSeenVersion: version });
        return;
      }
      if (!shouldShowWhatsNew(lastSeenVersion, version)) return;
      const entries = changelogSince(CHANGELOG, lastSeenVersion);
      if (entries.length === 0) {
        // A showable version with no usable notes (e.g. only an unstamped
        // "Unreleased" heading) — record it so it isn't retried forever, but
        // don't pop an empty modal.
        void bridge.setAppSettings({ lastSeenVersion: version });
        return;
      }
      openWhatsNewPrompt(entries, () => void bridge.setAppSettings({ lastSeenVersion: version }));
    });
  }

  /** The one global filter bar — persistent above every screen, unified look.
   *  Hidden on {@link FILTERLESS_VIEWS} screens, where its controls would do
   *  nothing, and on the cold-start skeleton; {@link FILTERLESS_REASON} says
   *  which one keeps the row with a sentence instead. */
  private renderFilters(state: AppState): void {
    const reason = FILTERLESS_REASON[state.view];
    const hidden = !state.data || (FILTERLESS_VIEWS.has(state.view) && !reason);
    this.filterHost.classList.toggle('hidden', hidden);
    if (!state.data || hidden) return;
    // Reruns on a fresh snapshot (new filter options) or a view change that
    // flips the reason text; otherwise keeps the DOM (and any open <select>).
    if (this.lastFilterData === state.data && this.lastFilterView === state.view) return;
    render(this.filterHost, reason ? filterBarReason(reason) : filterBar(state.data, (patch) => store.setFilters(patch)));
    this.lastFilterData = state.data;
    this.lastFilterView = state.view;
  }

  private renderContent(state: AppState): void {
    if (!state.data) {
      this.lastRendered = null;
      render(this.contentHost, state.error ? this.errorCard(state.error) : skeletonView());
      return;
    }
    // Background refreshes and status-only patches keep the current DOM (and
    // scroll position); re-render only for a new snapshot, route, or an
    // explicit rerender() epoch bump.
    const key = { data: state.data, view: state.view, params: state.params, epoch: state.renderEpoch };
    const last = this.lastRendered;
    // Every ViewParams key counts, via the backStack key table — a param this
    // memo didn't list (Settings' `section`, Players' `search`) used to be
    // dropped on the floor when it changed on the screen already showing.
    const sameRoute = !!last && last.view === key.view && last.epoch === key.epoch && sameParams(last.params, key.params);
    if (sameRoute && last.data === key.data) return;
    // Having passed the equality check with every non-`data` field equal means
    // only the snapshot changed — a background refresh. If the user is pressing
    // inside the content host, defer it: replacing the pressed element mid-click
    // makes the browser drop the click (down/up must share a target), which is
    // how an in-content navigation click gets swallowed. Flushed on release
    // (see bindGlobals). Same deferral when a text SELECTION (not a press) is
    // sitting inside the content host (K2, issue #197) — a background refresh
    // (notably the window-focus refetch) used to wipe a selection made just
    // before alt-tabbing away to paste it, with nothing having been pressed at
    // all by the time it fired; flushed by the `selectionchange` listener in
    // `bindGlobals` once the selection clears or moves elsewhere. Route/epoch
    // changes fall through and render at once either way.
    if (sameRoute && (this.contentPressed || this.hasSelectionInContent())) {
      this.pendingContentRender = true;
      return;
    }
    // Remember where the outgoing route was scrolled; restore it when a
    // navigation (not a data refresh on the same route) returns here.
    if (last) this.scrollMemory.set(routeKey(last.view, last.params), this.contentHost.scrollTop);
    const navigated = !last || routeKey(last.view, last.params) !== routeKey(key.view, key.params);
    // A same-route re-render (e.g. a master-data edit round-tripping through
    // store.refresh()) replaces the DOM. That resets scrollTop to 0 and, because
    // a brand-new `.view` is mounted, replays the `rise-in` entry animation —
    // the page visibly slides/fades back in as if freshly entered. Capture the
    // scroll first, then restore it and cancel the entry animation so an in-place
    // refresh is seamless. Real navigation keeps both the animation and the
    // per-route scroll memory.
    const priorScroll = this.contentHost.scrollTop;
    // Same idea for keyboard focus (#339): flipping a Settings toggle refreshes
    // the snapshot and rebuilds the view, which used to drop focus to <body>.
    const focus = navigated ? null : captureFocus(this.contentHost);
    render(this.contentHost, this.renderView(state));
    this.lastRendered = key;
    if (navigated) {
      this.contentHost.scrollTop = this.scrollMemory.get(routeKey(key.view, key.params)) ?? 0;
    } else {
      const view = this.contentHost.firstElementChild as HTMLElement | null;
      if (view) view.style.animation = 'none';
      this.contentHost.scrollTop = priorScroll;
      focus?.restore();
    }
  }

  /** True while a non-collapsed text selection sits inside the content host (K2) — a background refresh must not silently wipe it. */
  private hasSelectionInContent(): boolean {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return false;
    return !!sel.anchorNode && this.contentHost.contains(sel.anchorNode);
  }

  /** Cold-start failure: nothing to show — offer an explicit retry. */
  private errorCard(error: string): HTMLElement {
    return h('div', { class: 'view' },
      h('div', { class: 'card', style: { maxWidth: '460px', margin: '60px auto', textAlign: 'center' } },
        h('div', { style: { fontSize: 'var(--fs-heading)', fontWeight: '600', marginBottom: '6px' } }, 'Couldn’t load the dashboard'),
        h('div', { class: 'u-muted', style: { fontSize: 'var(--fs-body)', marginBottom: '14px' } }, error),
        button('Retry', { variant: 'primary', onClick: () => void store.refresh() }),
      ),
    );
  }

  private renderSidebar(state: AppState): void {
    if (!this.sidebarBuilt) this.buildSidebar();
    const d = state.data;
    // The chip doubles as the account switcher. PINNED, it is that account — a
    // manual choice is never silently overridden. Unpinned it says "All
    // accounts" outright (it used to borrow the most recently played account's
    // name, which named ONE account over a dashboard showing every one) and its
    // sub-line attributes the rank to whichever account it belongs to. The
    // wording lives in sidebarChip.ts; this only paints it.
    const chip = sidebarChip(d);
    this.avatarEl.textContent = chip.glyph;
    this.avatarEl.classList.toggle('is-all', chip.scope === 'all');
    this.accountNameEl.textContent = chip.name;
    this.accountSubEl.textContent = chip.sub;
    // One line with an ellipsis (app.css); the full line is the tooltip.
    // The FULL form — the sub-line is clamped to two lines, so the tooltip is
    // the escape hatch that clamp depends on and must not shrink with it.
    this.accountSubEl.title = chip.subFull;
    // The collapsed rail (Ctrl B) hides `accountNameEl`/`accountSubEl` entirely,
    // leaving only the avatar glyph — this is the one place that still says
    // which account and rank are pinned there (K6).
    this.accountChip.title = `${chip.name} · ${chip.subFull} — click to switch account`;

    // Saving a review doesn't refetch, so subtract the games graded since the
    // last snapshot (only those the snapshot still counts as pending) — scoped
    // to the same recency window pendingReviewsRecent itself counts over (R1),
    // so a session spent grading week-old games can't under-subtract a badge
    // that was never counting them in the first place.
    const now = Date.now();
    const gradedOverlapRecent = d
      ? d.reviewInbox.filter((m) => gradedThisSession.has(m.matchId) && now - m.timestamp < RECENT_REVIEW_WINDOW_MS).length
      : 0;
    const pendingReviews = d ? Math.max(0, d.pendingReviewsRecent - gradedOverlapRecent) : 0;
    // Parameterized views highlight their parent list in the sidebar. Read from
    // DETAIL_PARENT rather than a second hand-written branch chain, so the
    // parenting is expressed exactly once (it also drives relaunch restore).
    const activeNav: ViewId = DETAIL_PARENT[state.view as keyof typeof DETAIL_PARENT] ?? state.view;
    const activeBtn = this.navButtons.get(activeNav);
    for (const btn of new Set(this.navButtons.values())) btn.classList.toggle('is-active', btn === activeBtn);
    const section = sectionOf(activeNav);
    if (section) this.lastInSection.set(section, activeNav);
    this.updateReviewBadge(pendingReviews, d?.pendingReviews ?? 0, d?.isSample ?? false);
    this.updateProBadges(d?.pro);

    render(this.sessionBody,
      this.sessionSummary(state),
      // Stats ↔ Training (issue #342) — outside the summary's click-through so
      // flipping the mode never also navigates to Matches.
      d ? sessionModeToggle(this.context(), { compact: true }) : null);
  }

  /**
   * Build the sidebar skeleton once — account chip, nav buttons, session card —
   * as stable DOM nodes. Everything that changes per snapshot is mutated in
   * place afterwards; the nodes themselves are never recreated, so a background
   * refresh can't destroy a nav button under an in-progress click.
   */
  private buildSidebar(): void {
    // The nav lives in its own scrollable box between the top row (account chip
    // + rail toggle) and the session card, both of which stay pinned. Without
    // it the sidebar's flex children simply overflow their container — at the
    // app's own 1300×840 spec size the nav is already taller than the space it
    // has, so the session card was being pushed straight down over the status
    // bar. Every nav item added since made that worse, and would again.
    const navButton = (cls: string, label: string, icon: string | (() => Node), title: string, onClick: () => void): HTMLButtonElement =>
      h('button', {
        class: cls,
        // Always set, not only while collapsed: the rail shrinks the label, and
        // a title that appears and disappears with the rail is a title nobody
        // learns to expect. Names the Ctrl+digit too (K6).
        title,
        on: { click: onClick },
      },
        // icon is a text glyph or an SVG-node factory — a fresh instance per
        // call, since the same factory also builds the palette's copy (K6).
        h('span', { class: 'nav-icon' }, typeof icon === 'string' ? icon : icon()),
        // Wrapped rather than a bare text node so the rail can restyle the
        // words without touching the icon beside them.
        h('span', { class: 'nav-label' }, label),
      );
    const screenTitle = (item: NavItem): string =>
      item.key !== undefined ? `${item.label} · ${comboLabel(`ctrl+${item.key}`)}` : item.label;

    const mainButtons = SIDEBAR_MAIN.map((entry) => {
      if (typeof entry === 'string') {
        const item = NAV_ITEMS.get(entry)!;
        const btn = navButton('nav-item', item.label, item.icon, screenTitle(item), () => store.setView(item.id));
        this.navButtons.set(item.id, btn);
        return btn;
      }
      // A section opens wherever you last were inside it.
      const btn = navButton('nav-item', entry.label, entry.icon,
        `${entry.label} — ${entry.views.map((v) => NAV_ITEMS.get(v)!.label).join(', ')}`,
        () => store.setView(this.lastInSection.get(entry) ?? entry.views[0]));
      btn.dataset.section = entry.label;
      for (const v of entry.views) this.navButtons.set(v, btn);
      return btn;
    });
    // One menu instead of four loose icons (UX board 01): Settings, Help,
    // Logs and About live behind a single labelled button, which lights up
    // while any of them is open and carries the Logs error dot.
    const footBtn = navButton('nav-item sidebar-more', 'Settings & help', settingsIcon,
      'Settings, Help, Logs, About', () => this.openMoreMenu(footBtn));
    footBtn.setAttribute('aria-haspopup', 'menu');
    for (const id of SIDEBAR_FOOTER) this.navButtons.set(id, footBtn);
    render(
      this.sidebarHost,
      this.accountChip,
      // Its own full-width bar between the chip and the nav — a bigger,
      // harder-to-miss target than a small corner glyph, and it reads as the
      // seam between "who I am" and "where I'm going" that it actually is.
      this.collapseToggle,
      h('nav', { class: 'sidebar-nav' }, ...mainButtons),
      this.sessionCardEl,
      // Last on purpose: always in view below the session card, never under it.
      h('nav', { class: 'sidebar-foot', 'aria-label': 'App' }, footBtn),
    );
    this.applyCollapsed();
    this.sidebarBuilt = true;
  }

  /**
   * Collapse the sidebar to an icon-only rail, and back.
   *
   * The scroll box below already guarantees the nav can never push anything out
   * of the sidebar, so this is not a second fix for that — it is for the case
   * scrolling handles correctly but unpleasantly: a short window where the nav
   * is technically fine and practically a keyhole. Collapsed, all of it fits.
   *
   * `sidebarCollapsed` is tri-state (W7): `'auto'` (fresh-install default)
   * follows {@link SIDEBAR_NARROW_QUERY} — collapsed below it, expanded above
   * — so the window can Win+Left/Right snap to half a 1080p display without
   * the nav becoming a keyhole; the toggle here and `Ctrl+B` always PIN an
   * explicit `'open'`/`'collapsed'`, opting out of the width-driven behavior
   * from then on (today's sticky-boolean toggle, unchanged in spirit).
   */
  private toggleCollapsed(): void {
    const next: 'open' | 'collapsed' = this.effectiveCollapsed() ? 'open' : 'collapsed';
    prefs.set('sidebarCollapsed', next);
    this.applyCollapsed();
  }

  /** The actual collapsed/expanded state right now — resolves `'auto'` against the live media-query match. */
  private effectiveCollapsed(): boolean {
    const pref = prefs.get('sidebarCollapsed') ?? 'auto';
    return pref === 'auto' ? SIDEBAR_NARROW_QUERY.matches : pref === 'collapsed';
  }

  private applyCollapsed(): void {
    const collapsed = this.effectiveCollapsed();
    this.sidebarHost.classList.toggle('is-collapsed', collapsed);
    this.collapseIcon.textContent = collapsed ? '»' : '«';
    this.collapseLabel.textContent = collapsed ? 'Expand' : 'Collapse';
    this.collapseToggle.title = collapsed ? 'Expand the sidebar (Ctrl B)' : 'Collapse the sidebar (Ctrl B)';
    this.collapseToggle.setAttribute('aria-label', this.collapseToggle.title);
    this.collapseToggle.setAttribute('aria-expanded', String(!collapsed));
  }

  /** Reflect the pending-review count on the Review nav item in place, so the
   *  button (a live click target) is never rebuilt. */
  /**
   * "Switch to Live when a match starts" (Settings → App behavior). The setting
   * is read at the moment the start arrives rather than cached, so flipping it
   * applies to the very next match. It moves the SCREEN only — never the
   * window's focus or visibility, since Vantage must not pull focus off a game.
   */
  private switchToLiveIfWanted(): void {
    if (store.get().view === 'live') return;
    void bridge.getAppSettings().then((s) => {
      if (s.autoSwitchToLive) store.setView('live');
    }).catch(() => { /* settings unreadable — stay where you are */ });
  }

  /**
   * A live dot on the Live nav item while a match is running, so the screen
   * advertises itself without stealing focus. Mutated in place for the same
   * reason every other sidebar update is: a rebuilt button between mousedown
   * and mouseup swallows the click.
   */
  private renderLiveNav(): void {
    const btn = this.navButtons.get('live');
    if (!btn) return;
    const p = getLiveMatch();
    const isLive = p?.live === true;
    const existing = btn.querySelector<HTMLElement>('.nav-live-indicator');
    if (!isLive) {
      existing?.remove();
      return;
    }
    // "Ilios · 12:34 · kills 3–4 (your team – enemy team)" once the map and both
    // sides' deaths have reported in; a plain "A match is in progress" before then.
    // The round clock when the payload carries one (hero select / between
    // rounds read as such), else the older wall clock.
    const clock = p!.clock ? liveClockText(p!) : p!.startedAt ? matchClock(p!.startedAt) : undefined;
    const kills = p!.totals.deathsKnown ? liveTeamKills(p!.totals) : null;
    const killsText = kills ? `${kills.yours}–${kills.theirs}` : null;
    const title = [p!.map, clock, killsText ? `kills ${killsText} (your team – enemy team)` : undefined]
      .filter(Boolean).join(' · ') || 'A match is in progress';
    // A small kills chip beside the dot, only once both sides have
    // reported deaths — the same `deathsKnown` gate and `liveTeamKills` flip the
    // Live screen's own tally uses, so the two can never disagree on a number.
    const chipText = killsText;
    if (existing) {
      existing.title = title;
      const dot = existing.querySelector('.nav-live-dot')!;
      const chip = existing.querySelector('.nav-live-deaths');
      if (chipText) {
        if (chip) chip.textContent = chipText;
        else dot.before(h('span', { class: 'nav-live-deaths num' }, chipText));
      } else {
        chip?.remove();
      }
    } else {
      btn.append(h('span', { class: 'nav-live-indicator', title },
        chipText ? h('span', { class: 'nav-live-deaths num' }, chipText) : null,
        h('span', { class: 'nav-live-dot' }),
      ));
    }
  }

  /**
   * A dot on the Logs nav item once an error has been logged this session
   * (W5) — the same mutate-in-place idiom as {@link renderLiveNav}. Warnings
   * are routine (e.g. the startup "notion shape validation skipped" warn), so
   * only errors light it — a warning-only session should stay quiet.
   */
  private renderLogsNav(stats: LogStats): void {
    const btn = this.navButtons.get('logs');
    if (!btn) return;
    const existing = btn.querySelector('.nav-live-dot');
    const title = `${stats.errors} error${stats.errors === 1 ? '' : 's'} logged this session`;
    this.logErrors = stats.errors;
    if (stats.errors > 0 && existing) {
      existing.setAttribute('title', title);
    } else if (stats.errors > 0) {
      btn.append(h('span', { class: 'nav-live-dot', title }));
    } else {
      existing?.remove();
    }
  }

  /** `pending` is the recency-scoped count the badge shows (R1); `total` is the
   *  full lifetime backlog, named only in the title — the badge itself only
   *  ever shows "this week", never a number that only ever grows. */
  private updateReviewBadge(pending: number, total: number, isSample: boolean): void {
    const btn = this.navButtons.get('review');
    if (!btn) return;
    const existing = btn.querySelector<HTMLElement>('.nav-badge');
    // The collapsed rail (app.css `.sidebar.is-collapsed .nav-badge`) shrinks
    // this to a bare dot with no visible number — the title is the only place
    // "how many" survives there, so it's set even though the expanded rail's
    // own visible digits make it redundant there.
    // Demo mode (F3): grading these never saves, so the badge shouldn't read
    // like a real backlog either — muted styling, and the title says so.
    const title = isSample
      ? `${pending} demo games — grading them is practice only, nothing is saved`
      : `${pending} from this week · ${total} in total`;
    const shown = pending > 99 ? '99+' : String(pending);
    const cls = `nav-badge${isSample ? ' nav-badge--muted' : ''}`;
    if (pending > 0) {
      if (existing) { existing.textContent = shown; existing.title = title; existing.className = cls; }
      else btn.append(h('span', { class: cls, title }, shown));
    } else {
      existing?.remove();
    }
  }

  /** Errors logged this session — the Logs entry of the Settings & help menu names the count. */
  private logErrors = 0;

  /** The sidebar's Settings & help menu (UX board 01). */
  private openMoreMenu(anchor: HTMLElement): void {
    const active = store.get().view;
    openPopover(anchor, (close) => {
      const item = (id: ViewId, label: string, hint: string | null): HTMLElement => {
        const nav = NAV_ITEMS.get(id)!;
        return h('button', {
          class: `acct-menu-item more-menu-item${active === id ? ' is-active' : ''}`,
          role: 'menuitem',
          on: { click: () => { close(); store.setView(id); } },
        },
          h('span', { class: 'nav-icon' }, typeof nav.icon === 'string' ? nav.icon : nav.icon()),
          h('span', { class: 'acct-menu-name' }, label),
          hint ? h('span', { class: 'acct-menu-rank u-dim' }, hint) : null,
        );
      };
      const errors = this.logErrors;
      return h('div', { class: 'acct-menu', role: 'menu' },
        item('settings', 'Settings', 'accounts, coaching, appearance'),
        item('faq', 'Help', 'how Vantage works'),
        item('logs', 'Logs', errors ? `${errors} error${errors === 1 ? '' : 's'} this session` : null),
        item('about', 'About', 'version, report a bug'),
      );
    });
  }

  /** The top-left chip's account switcher: scope the dashboard to an account (or all), or jump to account management. */
  private openAccountSwitcher(anchor: HTMLElement, d: DashboardData): void {
    const current = d.filters.account;
    openPopover(anchor, (close) => {
      // A per-account rank line, when that account has an anchor set. Same shared
      // parts as every other surface (no movement arrow — Overview KPI only), so
      // protection reads identically here. "All accounts" has no single rank.
      //
      // A placement run APPENDS to that rank, it does not replace it. This used to
      // take the first open run on the account regardless of role, so one stale
      // Support run hid an account's real rank behind `Placements N/10` — the menu
      // then contradicted the header chip above it, which is the second half of
      // #184. `accountRanks` is the same role-aggregated, suppression-aware value
      // the header shows, so leading with it keeps the two in agreement, and
      // `accountPlacementNote` says what the open runs are doing in a few words.
      const rankSub = (account: string): HTMLElement | null => {
        const note = accountPlacementNote(d.placements.filter((p) => p.account === account));
        const rk = d.accountRanks[account];
        if (!rk) {
          // No rank to lead with — a track mid-placements with nothing behind it.
          return note ? h('span', { class: 'acct-menu-rank u-dim' }, note) : null;
        }
        // Short: this sits in the popover's content-sized third track, where a
        // long rank steals width from the account NAME beside it (a collapsible
        // minmax(0, 1fr)) rather than clipping.
        const p = rankParts({ tier: rk.tier, division: rk.division, progressPct: rk.progressPct, protected: rk.protected, short: true });
        const rank = `${p.rankLabel} · ${p.bufferPctText}${p.shield ? ' 🛡' : ''}`;
        return h('span', { class: 'acct-menu-rank u-dim' }, note ? `${rank} · ${note}` : rank);
      };
      // The ACTIVE account expands into one line per role it tracks — everything
      // else stays the single collapsed line above, so the popover doesn't turn
      // into every account's full roster at once (that's what Settings is for).
      const roleRows = (account: string): HTMLElement | null => {
        const perRole = d.accountRoleRanks[account];
        const runs = d.placements.filter((p) => p.account === account);
        const roles = SWITCHER_ROLES.filter((role) => perRole?.[role] || runs.some((p) => p.role === role));
        if (!roles.length) return null;
        // A two-column grid of its own (role | status) so the labels and the
        // texts line up across rows; each row is `display: contents`.
        return h('div', { class: 'acct-menu-roles' },
          ...roles.map((role) => {
            const openRun = runs.find((p) => p.role === role && !p.completed);
            // Short: a ~168px status column at the panel's 320px minimum, where
            // "Placements 4/10 · Platinum 4 (predicted)" wraps to two lines.
            const status = roleStatus(perRole?.[role], openRun, false, true);
            return h('div', { class: 'acct-menu-role-row' },
              h('span', null, roleLabel(role)),
              h('span', { class: status.tone === 'placement' ? 'acct-menu-role-accent' : undefined }, status.text),
            );
          }),
        );
      };
      // A muted "N games · last played Xd" line under the name (W2) — games
      // from the already-filtered byAccount breakdown (the same number every
      // other by-X split on this payload uses), last-played from the
      // UNFILTERED accountActivity map so a Role filter can't hide that this
      // account was just played on a different role tonight.
      const activityLine = (account: string): HTMLElement | null => {
        const games = d.byAccount.find((g) => g.key === account)?.games ?? 0;
        const lastPlayed = d.accountActivity[account];
        if (!games && lastPlayed === undefined) return null;
        const parts = [`${games} game${games === 1 ? '' : 's'}`];
        if (lastPlayed !== undefined) parts.push(`last played ${relTime(lastPlayed)}`);
        return h('span', { class: 'acct-menu-activity' }, parts.join(' · '));
      };
      // Every row is one grid (see .acct-menu-item): check | name | rank, with
      // the active account's per-role table spanning the name and rank columns
      // beneath. Flat children rather than nested flex columns, so names, rank
      // texts and role lines share the same column edges across every row.
      const item = (label: string, active: boolean, run: () => void, account?: string): HTMLElement => {
        return h('button', { class: `acct-menu-item${active ? ' is-active' : ''}`, on: { click: () => { run(); close(); } } },
          active ? h('span', { class: 'acct-menu-check' }, '✓') : null,
          h('span', { class: 'acct-menu-name' }, label),
          account ? rankSub(account) : null,
          account ? activityLine(account) : null,
          active && account ? roleRows(account) : null,
        );
      };
      // Tonight's account first (W2) — most-recently-played account leads the
      // list instead of the alphabetical order `options.accounts` is sorted
      // in; an account never played (no accountActivity entry, shouldn't
      // happen for a real one) sorts last rather than crashing the compare.
      const byRecency = [...d.options.accounts].sort(
        (a, b) => (d.accountActivity[b] ?? -Infinity) - (d.accountActivity[a] ?? -Infinity),
      );
      return h('div', { class: 'acct-menu' },
        item('All accounts', current === 'all', () => store.setFilters({ account: 'all' })),
        ...byRecency.map((a) => item(a, current === a, () => store.setFilters({ account: a }), a)),
        h('div', { class: 'acct-menu-sep' }),
        item('Manage accounts →', false, () => store.setView('settings')),
      );
    }, { panelClass: 'popover-panel--wide' });
  }

  /** The "Current session" body, re-rendered into the persistent session card. */
  private sessionSummary(state: AppState): HTMLElement {
    const s = state.data?.session;
    const gapMinutes = state.data?.sessionSettings.gapMinutes ?? 180;
    const gapText = gapMinutes % 60 === 0 ? `${gapMinutes / 60}h` : `${gapMinutes}m`;
    const tip = `A sitting is games with no gap longer than ${gapText} between them — follows the account switcher, not the role/date filter.`;
    if (!s || !s.games) {
      // S3: named the actual rule instead of a bare "no session yet" — the
      // gap threshold is a real, user-configurable number nothing here used
      // to surface.
      return h('div', { class: 'u-muted', style: { fontSize: 'var(--fs-caption)', marginTop: '4px', lineHeight: '1.4' }, title: tip },
        state.data?.sessionMode.mode === 'training'
          ? `No games in the last ${gapText} — your next game starts a training sitting`
          : `No games in the last ${gapText} — your next game starts a new sitting`);
    }
    if (s.training) return this.trainingSessionSummary(s.training, s.date, tip);
    const topMap = s.topMaps[0];
    return h('div', {
      style: { marginTop: '5px', cursor: 'pointer' },
      title: tip,
      ...clickableRow(() => store.setView('matches', { day: s.date })),
    },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px' } },
        h('span', { class: 'num', style: { fontSize: 'var(--fs-heading)', fontWeight: '600' } }, `${s.wins}–${s.losses}`),
        h('span', { style: { fontSize: 'var(--fs-caption)', color: 'var(--win-text)' } }, `${signed(s.wins - s.losses)} net`),
        h('span', { class: 'u-muted', style: { fontSize: 'var(--fs-caption)' } }, `· ${pct(s.winrate)}`),
      ),
      // Streak + top map (S3) — the Session payload always carried these;
      // nothing here used to read them.
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '3px' } },
        h('span', { class: `num ${s.streak.type === 'W' ? 'is-win' : s.streak.type === 'L' ? 'is-loss' : 'u-dim'}`, style: { fontSize: 'var(--fs-caption)' } }, streakText(s.streak)),
        topMap ? h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, `${topMap.key} ×${topMap.games}`) : null,
      ),
    );
  }

  /**
   * The Current session card for a training sitting (issue #342): how many
   * graded games hit every focus target, the sitting's execution and its
   * Hit / Partial / Miss tally — in place of the W–L, which a training sitting
   * isn't judged by (it still counts everywhere else).
   */
  private trainingSessionSummary(t: SessionTraining, date: string, tip: string): HTMLElement {
    const ungraded = t.games - t.graded;
    return h('div', {
      class: 'session-training',
      style: { marginTop: '5px', cursor: 'pointer' },
      title: `${tip}
A game counts as hit when every target you worked on in it was a Hit. Execution: the share of full hits.`,
      ...clickableRow(() => store.setView('matches', { day: date })),
    },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px' } },
        h('span', { class: 'num', style: { fontSize: 'var(--fs-heading)', fontWeight: '600' } }, t.graded ? `${t.hitGames}/${t.graded}` : '—'),
        h('span', { class: 'u-muted', style: { fontSize: 'var(--fs-caption)' } }, t.graded ? 'targets hit' : 'nothing graded yet'),
        t.score != null
          ? h('span', { class: 'num', style: { fontSize: 'var(--fs-caption)', color: wrHsl(t.score) } }, `· ${pct(t.score)}`)
          : null,
      ),
      t.score != null
        ? h('span', { class: 'exec-bar session-training-bar' },
            h('span', { class: 'exec-bar-fill', style: { width: `${Math.round(t.score * 100)}%`, background: wrHsl(t.score) } }))
        : null,
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '3px', flexWrap: 'wrap' } },
        t.attempts
          ? h('span', { class: 'num u-dim', style: { fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' } }, `${t.hits} hit · ${t.partials} partial · ${t.misses} miss`)
          : null,
        ungraded ? h('span', { style: { fontSize: 'var(--fs-caption)', color: 'var(--accent-text)' } }, `${ungraded} to grade`) : null,
      ),
    );
  }

  /** The status-bar connection indicator: dot color + short truthful label. */
  private renderGepIndicator(): void {
    const s = getGepStatus();
    const state = s && s.sensor === 'gep' ? s.state : 'no-game';
    this.gepDot.className = `status-dot is-${state}`;
    this.gepLabel.textContent = gepLabelText(s);
  }

  /**
   * The status-bar "Dev mode" badge: hidden while no attempt was made or the
   * outcome is still pending (so it never flashes the authenticated look ahead
   * of a real confirmation), green once the runtime confirms the dev-mode
   * launch, red if it failed — with the failure detail (when the main process
   * sent one) surfaced in the tooltip.
   */
  private renderDevBadge(): void {
    const s = getDevModeAuthStatus();
    // No pull has resolved yet: same as an unattempted run for display purposes
    // (classifyDevModeBadge maps this to 'hidden' either way).
    const state = classifyDevModeBadge({ attempted: s?.attempted ?? false, outcome: s?.outcome ?? 'pending' });
    if (state !== 'failed') {
      this.devBadge.className = `badge badge--dev${state === 'authenticated' ? '' : ' hidden'}`;
      this.devBadge.textContent = 'Dev mode';
      this.devBadge.title = 'Running in ow-electron Dev Mode — live GEP data via your Overwolf dev key';
      return;
    }
    this.devBadge.className = 'badge badge--dev-failed';
    this.devBadge.textContent = 'Dev mode failed';
    this.devBadge.title = s?.detail
      ? `Dev Mode authentication failed: ${s.detail}`
      : 'Dev Mode authentication failed — GEP will not attach. Check the terminal/log for details.';
  }

  /**
   * The app-wide GEP banner (top of content), mutated in place so it never tears
   * down the active view. Shows a "restart to apply" prompt when a fixed GEP
   * package is staged, a "GEP update needed" warning when the loaded package is
   * below Overwolf's required minimum (the "No game" while Overwatch runs case),
   * an outage explanation while Overwolf's service is
   * degraded/down, a "Restart Vantage" prompt when the feed has sent nothing
   * since Overwatch was detected (GEP's game plugin failed to load), or — lowest
   * priority, since the others are the more
   * actionable Overwolf-side reads — a heads-up that the feed has gone quiet
   * mid-match (S6), so a stalled scoreboard on Live doesn't read as broken.
   * Hidden when none of that applies — an outage is never asserted without an
   * authoritative feed reading.
   */
  private renderGepBanner(): void {
    const s = getGepStatus();
    const outage = s?.serviceStatus === 'down' || s?.serviceStatus === 'degraded';
    const staged = Boolean(s?.updateStaged);
    const stale = s?.state === 'stale';
    const silent = s?.state === 'silent';
    const outdated = Boolean(s?.gepOutdated);
    if (!outage && !staged && !stale && !silent && !outdated) {
      this.gepBanner.className = 'gep-banner hidden';
      render(this.gepBanner);
      return;
    }
    if (staged) {
      this.gepBanner.className = 'gep-banner is-update';
      render(this.gepBanner,
        h('span', { class: 'gep-banner-text' },
          'A fix for Overwatch game events is ready. Restart Vantage to apply it.'),
        h('button', {
          class: 'gep-banner-action',
          on: { click: () => void bridge.applyGepUpdate() },
        }, 'Restart to apply'),
      );
      return;
    }
    // Loaded package below Overwolf's minimum: it refuses to inject, so Vantage reads
    // "No game" with Overwatch running. Outranks the generic outage banner (which
    // would wrongly promise automatic recovery), but not a staged fix.
    if (outdated) {
      this.gepBanner.className = 'gep-banner is-outage';
      render(this.gepBanner,
        h('span', { class: 'gep-banner-text' },
          `Overwatch tracking is off: Overwolf now requires GEP ${s?.gepMinVersion ?? 'a newer version'}`
          + `${s?.gepPackageVersion ? ` (you have ${s.gepPackageVersion})` : ''}. Updates roll out in phases — `
          + "Vantage will offer a restart as soon as it's downloaded."),
        h('button', {
          class: 'gep-banner-link',
          title: 'Open Overwolf’s game-events status page',
          on: { click: () => void bridge.openExternal('https://support.overwolf.com/support/solutions/9000115816') },
        }, 'Overwolf status ↗'),
      );
      return;
    }
    if (outage) {
      this.gepBanner.className = 'gep-banner is-outage';
      render(this.gepBanner,
        h('span', { class: 'gep-banner-text' },
          s?.serviceMessage
            ? `Overwatch game events are down — Overwolf: ${s.serviceMessage}. Vantage resumes tracking automatically when it's fixed.`
            : "Overwatch game events are down on Overwolf's side (not a Vantage bug). Vantage resumes tracking automatically once it's fixed."),
        h('button', {
          class: 'gep-banner-link',
          title: 'Open Overwolf’s game-events status page',
          on: { click: () => void bridge.openExternal('https://support.overwolf.com/support/solutions/9000115816') },
        }, 'Overwolf status ↗'),
      );
      return;
    }
    // Attached but not one event since: GEP's game plugin failed to load, and
    // only a restart reloads it. Below an outage, where a restart can't help.
    if (silent) {
      this.gepBanner.className = 'gep-banner is-update';
      render(this.gepBanner,
        h('span', { class: 'gep-banner-text' },
          'Overwatch is running, but no game data has arrived since it started. Restart Vantage to reconnect. '
          + 'Overwatch can stay open.'),
        h('button', {
          class: 'gep-banner-action',
          on: { click: () => void bridge.applyGepUpdate() },
        }, 'Restart Vantage'),
      );
      return;
    }
    this.gepBanner.className = 'gep-banner is-stale';
    render(this.gepBanner,
      h('span', { class: 'gep-banner-text' },
        'No data from the game for a while — the scoreboard on Live may be behind. Vantage keeps listening; this clears itself once events resume.'),
      h('button', {
        class: 'gep-banner-link',
        title: 'Open the log viewer',
        on: { click: () => store.setView('logs') },
      }, 'Open Logs →'),
    );
  }

  /**
   * Click-for-details: live-updating popover with the feed's vitals (S6).
   * `lastError` leads, in a warning tone, since a reader scanning top-down for
   * "what's wrong" used to find it dead last; a footer of next steps replaces
   * what was otherwise a diagnostic dead end.
   */
  private openGepPopover(anchor: HTMLElement): void {
    const body = h('div', { class: 'gep-popover' });
    const paint = (): void => {
      const s = getGepStatus();
      const rows: Array<[string, string, boolean?]> = s
        ? [
            ...(s.lastError ? [['Last error', s.lastError, true] as [string, string, boolean]] : []),
            ['State', gepLabelText(s)],
            ['Source', s.sensor === 'gep' ? 'Overwolf GEP' : 'Counterwatch'],
            ...(s.gepPackageVersion ? [['GEP package', s.gepPackageVersion] as [string, string]] : []),
            ...(s.gepOutdated && s.gepMinVersion
              ? [['Required GEP', `${s.gepMinVersion} — update pending`, true] as [string, string, boolean]]
              : []),
            ['Last event', s.lastEventAt ? relTime(s.lastEventAt) : '—'],
            ['Events this session', String(s.eventsThisSession)],
            ['Match in progress', s.matchInProgress ? 'Yes' : 'No'],
            ['Attached', s.attachedAt ? `${relTime(s.attachedAt)} ago` : 'Not attached'],
          ]
        : [['State', 'Unknown — no status received yet']];
      render(body,
        h('div', { class: 'gep-popover-title' }, 'Game feed'),
        ...rows.map(([k, v, warn]) =>
          h('div', { class: `gep-popover-row${warn ? ' is-warn' : ''}` },
            h('span', { class: 'u-muted' }, k),
            h('span', { class: 'num' }, v),
          ),
        ),
        h('div', { class: 'gep-popover-actions' },
          h('button', { class: 'gep-banner-link', on: { click: () => store.setView('logs') } }, 'Logs →'),
          h('button', { class: 'gep-banner-link', on: { click: () => store.setView('settings') } }, 'Alerts…'),
          s?.matchInProgress
            ? h('button', { class: 'gep-banner-link', on: { click: () => store.setView('live') } }, 'Open Live →')
            : null,
        ),
      );
    };
    paint();
    const unsub = subscribeGepStatus(paint);
    const tick = setInterval(paint, 10_000); // keep relative times honest
    openPopover(anchor, () => body, {
      onClose: () => {
        unsub();
        clearInterval(tick);
      },
    });
  }

  /**
   * Ctrl+K — palette (guarded against double-open via the mounted panel).
   * Settings/Logs current state is fetched once per open (M5) so their
   * palette hints read "currently on/off" instead of a bare action name —
   * cheap, since these are already-loaded main-process config, not a disk read.
   */
  private openPalette(): void {
    if (!store.get().data || document.querySelector('.palette')) return;
    const ctx = this.context();
    void Promise.all([bridge.getAppSettings(), bridge.getLogLevel(), bridge.getBreakReminder()])
      .then(([appSettings, logLevel, breakReminder]) => {
        if (!store.get().data || document.querySelector('.palette')) return;
        openPalette(ctx, {
          nav: NAV.flatMap((g) => g.items.map((i) => ({
            id: i.id, label: i.label,
            kbd: i.key !== undefined ? comboLabel(`ctrl+${i.key}`) : undefined,
            // A fresh instance, not the sidebar's own node (K6) — see NavItem.icon.
            icon: typeof i.icon === 'string' ? undefined : i.icon(),
          }))),
          actions: [
            { label: 'Log match', kbd: 'Ctrl L', run: () => openLogMatch(ctx) },
            {
              label: 'Add cheater compensation…',
              hint: 'rank refund after a ban',
              run: () => {
                const f = store.get().filters;
                openRankAdjustment({
                  ...(f.account !== 'all' ? { account: f.account } : {}),
                  ...(f.role !== 'all' ? { role: f.role as Role } : {}),
                });
              },
            },
            // Stats ↔ Training (issue #342): the palette names the mode it switches TO.
            // Training is Vantage Pro (#337).
            ...(!ctx.data.pro.full ? [] : [ctx.data.sessionMode.mode === 'training'
              ? { label: 'Session mode: Stats', hint: 'Matches leads with win/loss again', run: () => setSessionMode(ctx, 'stats') }
              : trainingAvailable(ctx)
                ? { label: 'Session mode: Training', hint: 'judge this sitting by your targets, not the result', run: () => setSessionMode(ctx, 'training') }
                : { label: 'Session mode: Training — pick a target first', hint: 'opens Targets', run: () => ctx.navigate('targets') }]),
            { label: 'Keyboard shortcuts', kbd: '?', run: () => this.openCheatsheet() },
            { label: 'Replay the intro tour', hint: 'also on the FAQ screen', run: () => openOnboarding() },
            { label: 'Report a bug', hint: 'on the About screen', run: () => store.setView('about') },
            ...settingsActions(appSettings, logLevel, breakReminder),
            ...WINRATE_SCHEME_OPTIONS.map((opt) => ({
              label: `Winrate colours: ${opt.label}`,
              hint: getWinrateScheme() === opt.value ? 'currently on' : undefined,
              run: () => {
                setWinrateScheme(opt.value);
                store.rerender();
                toast(`Winrate colours: ${opt.label}`);
              },
            })),
            // Density (W7) — same "flip it without a trip to Settings" idiom
            // as the winrate colours above; purely a CSS attribute, so no
            // store.rerender() is needed for the effect to show.
            ...DENSITY_OPTIONS.map((opt) => ({
              label: `Density: ${opt.label}`,
              hint: getDensity() === opt.value ? 'currently on' : undefined,
              run: () => {
                setDensity(opt.value);
                toast(`Density: ${opt.label}`);
              },
            })),
          ],
        });
      });
  }

  private openCheatsheet(): void {
    openModal(() =>
      h('div', { class: 'cheatsheet' },
        h('h3', { style: { fontSize: 'var(--fs-heading)', marginBottom: '12px' } }, 'Keyboard shortcuts'),
        ...shortcutGroups().map((g) =>
          h('div', null,
            h('div', { class: 'nav-group' }, g.group),
            ...g.items.map((s) =>
              h('div', { class: 'cheatsheet-row' },
                h('span', { class: 'kbd' }, comboLabel(s.combo)),
                h('span', { class: 'u-muted', style: { fontSize: 'var(--fs-body)' } }, s.description),
              ),
            ),
          ),
        ),
      ),
    );
  }

  /** Step through the filtered match list from a detail page (←older / →newer). */
  private stepMatch(direction: 1 | -1): void {
    const state = store.get();
    const matches = state.data?.matches ?? [];
    const idx = matches.findIndex((m) => m.matchId === state.params.matchId);
    const next = matches[idx + direction];
    if (idx >= 0 && next) store.setView('matchDetail', { matchId: next.matchId });
  }

  /**
   * Ctrl+Home/End & PageUp/Down — jump/page the ACTIVE view's real scroller.
   * Resolved per keypress (Heroes' `.table-wrap` and Logs' `.log-lines` own
   * their scrolling; everything else scrolls the content host) and assigned
   * directly — the same idiom as renderContent's scroll restore, so per-route
   * scroll memory keeps reading truthful positions.
   *
   * An upward jump on the Logs tail pauses live-follow first — otherwise the
   * next streamed entry immediately re-pins `.log-lines` to the bottom,
   * silently undoing the Ctrl+Home/PageUp the user just pressed.
   */
  private scrollContent(action: ScrollAction): void {
    const el = resolveScroller(this.contentHost);
    if (isUpwardAction(action) && el.classList.contains('log-lines')) pauseFollow();
    el.scrollTop = nextScrollTop(action, el);
  }

  private bindGlobals(): void {
    initShortcuts();
    registerShortcut({
      combo: 'ctrl+k', description: 'Command palette — search, actions, log a match', group: 'Global',
      allowInInput: true, run: () => this.openPalette(),
    });
    // L1: reachable from anywhere in one step, like Ctrl+K — but unlike
    // Ctrl+K (which may reasonably reach OVER another overlay to search),
    // this directly opens a modal, so it stays gated behind !overlayCapturing()
    // to never stack a second dialog on top of an open one.
    registerShortcut({
      combo: 'ctrl+l', description: 'Log a match', group: 'Global',
      allowInInput: true, when: () => !overlayCapturing(), run: () => openLogMatch(this.context()),
    });
    registerShortcut({ combo: '?', description: 'This cheatsheet', group: 'Global', run: () => this.openCheatsheet() });
    registerShortcut({
      combo: 'ctrl+b', description: 'Collapse / expand the sidebar', group: 'Global',
      allowInInput: true, run: () => this.toggleCollapsed(),
    });
    // Text-size zoom (W7). `Ctrl+0` is already the Players nav shortcut, so
    // reset uses `Ctrl+Shift+0` — comboOf() doesn't track Shift as its own
    // modifier, so the binding is the literal character Shift+0 produces on a
    // US layout ('ctrl+)'), same convention the '?' cheatsheet binding
    // already relies on for its own shifted-symbol key.
    registerShortcut({
      combo: 'ctrl+=', description: 'Zoom in', group: 'Global', allowInInput: true, run: () => zoomIn(),
    });
    registerShortcut({
      combo: 'ctrl+-', description: 'Zoom out', group: 'Global', allowInInput: true, run: () => zoomOut(),
    });
    registerShortcut({
      combo: 'ctrl+)', description: 'Reset zoom (100%)', group: 'Global', allowInInput: true, run: () => zoomReset(),
    });
    // Explicit keys only — a screen without one simply has no digit shortcut
    // (the palette still reaches it). Duplicates would be a typo, so the first
    // wins and the rest are dropped rather than shadowing each other by
    // registration order.
    const claimed = new Set<number>();
    for (const item of NAV.flatMap((g) => g.items)) {
      if (item.key === undefined || claimed.has(item.key)) continue;
      claimed.add(item.key);
      registerShortcut({
        combo: `ctrl+${item.key}`, description: `Go to ${item.label}`, group: 'Navigate',
        run: () => store.setView(item.id),
      });
    }
    registerShortcut({
      combo: 'escape', description: 'Back — the previous screen', group: 'Navigate',
      // No allowInInput, deliberately: the dispatcher's overlay probe is exactly
      // what leaves Escape to an open modal/drawer/popover/palette for its own
      // dismissal, and its typing guard keeps Escape usable inside a field.
      when: () => store.backLabel() !== null, run: () => { store.goBack(); },
    });
    registerShortcut({
      combo: 'alt+arrowleft', description: 'Back — the previous screen', group: 'Navigate', hidden: true,
      when: () => store.backLabel() !== null, run: () => { store.goBack(); },
    });
    registerShortcut({
      combo: 'arrowleft', description: 'Older match (on a match detail)', group: 'Navigate',
      when: () => store.get().view === 'matchDetail', run: () => this.stepMatch(1),
    });
    registerShortcut({
      combo: 'arrowright', description: 'Newer match (on a match detail)', group: 'Navigate',
      when: () => store.get().view === 'matchDetail', run: () => this.stepMatch(-1),
    });
    // List/scroll navigation (#72). No allowInInput, so the dispatcher's
    // isTyping/overlayOpen guards keep caret Home/End and open modals intact.
    // Plain Home/End stay unbound on purpose — only the ctrl variants + paging.
    registerShortcut({
      combo: 'ctrl+home', description: 'Jump to the top of the current view', group: 'Navigate',
      run: () => this.scrollContent('top'),
    });
    registerShortcut({
      combo: 'ctrl+end', description: 'Jump to the bottom of the current view', group: 'Navigate',
      run: () => this.scrollContent('bottom'),
    });
    registerShortcut({
      combo: 'pageup', description: 'Scroll up one page', group: 'Navigate',
      run: () => this.scrollContent('page-up'),
    });
    registerShortcut({
      combo: 'pagedown', description: 'Scroll down one page', group: 'Navigate',
      run: () => this.scrollContent('page-down'),
    });
    // Window focus re-pulls newly tracked games (stale-while-revalidate).
    window.addEventListener('focus', () => void store.refresh().then(() => this.catchUpPlacementOffer()));
    // Track a press inside the content host so renderContent can hold back a
    // refresh that would otherwise tear the pressed element out mid-click. All
    // three use the capture phase so a child's stopPropagation can't leave the
    // flag stuck. Release is on window (the pointer may lift outside content).
    this.contentHost.addEventListener('pointerdown', () => { this.contentPressed = true; }, true);
    const releasePress = (): void => {
      if (!this.contentPressed) return;
      this.contentPressed = false;
      if (!this.pendingContentRender) return;
      this.pendingContentRender = false;
      // A macrotask runs after the native click that follows pointerup, so this
      // never removes the element the click still needs. renderContent re-reads
      // current state — a navigation click that already re-rendered dedupes it.
      setTimeout(() => this.renderContent(store.get()), 0);
    };
    window.addEventListener('pointerup', releasePress, true);
    window.addEventListener('pointercancel', releasePress, true);
    // Flushes a render deferred purely for a lingering SELECTION (K2) — a
    // press's own release already flushes above; this covers the case where
    // nothing is currently pressed (the selection outlived its own mouseup,
    // e.g. the user alt-tabbed away and back) and only clears once the
    // selection itself collapses or moves outside the content host.
    document.addEventListener('selectionchange', () => {
      if (!this.pendingContentRender || this.contentPressed || this.hasSelectionInContent()) return;
      this.pendingContentRender = false;
      this.renderContent(store.get());
    });
    // Thumb buttons: MouseEvent.button 3 = Back, 4 = Forward. Only Back is bound
    // — there is no forward stack. BOTH are preventDefault()ed so the embedding
    // Chromium can't start its own history navigation underneath: a no-op in the
    // packaged app (one page load, empty history), but `npm run preview` runs in
    // a real browser where it would navigate away from the harness entirely. We
    // ACT on mouseup so a press that ends elsewhere doesn't navigate.
    const thumb = (e: MouseEvent): boolean => e.button === 3 || e.button === 4;
    window.addEventListener('mousedown', (e) => { if (thumb(e)) e.preventDefault(); }, true);
    window.addEventListener('auxclick', (e) => { if (thumb(e)) e.preventDefault(); }, true);
    window.addEventListener('mouseup', (e) => {
      if (e.button !== 3) return;
      e.preventDefault();
      // An open modal/drawer/popover/palette owns dismissal. No isTyping guard:
      // a click is not typing. preventDefault on mousedown does not cancel the
      // paired pointer events, so contentPressed still clears above.
      if (overlayCapturing()) return;
      store.goBack();
    }, true);
    // Safety net: if the window loses focus mid-press (app switch, focus theft),
    // a pointerup might never reach us. Clearing the flag on blur guarantees a
    // same-route refresh can never be held back indefinitely — and the focus
    // handler above refetches on return anyway.
    window.addEventListener('blur', releasePress);
  }
}

function routeKey(view: ViewId, { matchId, playerName, targetId, account }: ViewParams): string {
  if (matchId) return `${view}:${matchId}`;
  if (playerName) return `${view}:@${playerName}`;
  if (targetId) return `${view}:#${targetId}`;
  if (account) return `${view}:~${account}`;
  return view;
}

/** Keys whose cheatsheet label needs more than first-letter capitalization. */
const KEY_LABELS: Record<string, string> = { pageup: 'PageUp', pagedown: 'PageDown' };

function comboLabel(combo: string): string {
  return combo.split('+').map((part) =>
    part === 'ctrl' ? 'Ctrl'
      : KEY_LABELS[part] ?? (part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)),
  ).join(' ');
}

/**
 * Palette actions for the frequently-flipped Settings/Logs toggles (M5) —
 * "turn the MCP endpoint off" used to mean navigating to Settings and
 * scrolling to the App behavior card. Each reuses the exact bridge setter its
 * own Settings/Logs card calls (so the two can never drift), applies against
 * the state `App`'s own `openPalette` already fetched (the hint below), and
 * toasts the result the same way flipping the chip on its own card would.
 */
function settingsActions(
  appSettings: AppUiSettings,
  logLevel: LogLevel,
  breakReminder: BreakReminderSettings,
): Array<{ label: string; hint?: string; run: () => void }> {
  const onOff = (on: boolean): string => (on ? 'currently on' : 'currently off');
  return [
    {
      label: 'Settings: MCP endpoint', hint: onOff(appSettings.mcpEnabled),
      run: () => {
        void bridge.setAppSettings({ mcpEnabled: !appSettings.mcpEnabled })
          .then((s) => toast(`MCP endpoint: ${s.mcpEnabled ? 'on' : 'off'}`));
      },
    },
    {
      label: 'Settings: Live kill feed', hint: onOff(appSettings.liveKillFeed),
      run: () => {
        void bridge.setAppSettings({ liveKillFeed: !appSettings.liveKillFeed })
          .then((s) => toast(`Live kill feed: ${s.liveKillFeed ? 'on' : 'off'}`));
      },
    },
    {
      label: 'Settings: Open Live on match start', hint: onOff(appSettings.autoSwitchToLive),
      run: () => {
        void bridge.setAppSettings({ autoSwitchToLive: !appSettings.autoSwitchToLive })
          .then((s) => toast(`Open Live on match start: ${s.autoSwitchToLive ? 'on' : 'off'}`));
      },
    },
    {
      label: 'Settings: Open Review on match end', hint: onOff(appSettings.autoSwitchToReview),
      run: () => {
        void bridge.setAppSettings({ autoSwitchToReview: !appSettings.autoSwitchToReview })
          .then((s) => toast(`Open Review on match end: ${s.autoSwitchToReview ? 'on' : 'off'}`));
      },
    },
    {
      label: 'Settings: Break reminder', hint: onOff(breakReminder.enabled),
      run: () => {
        void bridge.setBreakReminder({ ...breakReminder, enabled: !breakReminder.enabled })
          .then((s) => toast(`Break reminder: ${s.enabled ? 'on' : 'off'}`));
      },
    },
    {
      label: 'Settings: Demo data', hint: onOff(appSettings.demoPreference === 'on'),
      run: () => {
        const next = appSettings.demoPreference === 'on' ? 'off' : 'on';
        // demoPreference changes the dashboard payload itself (badge, targets,
        // KPIs) — same refetch appBehavior.ts's own toggle triggers.
        void bridge.setAppSettings({ demoPreference: next }).then((s) => {
          toast(`Demo data: ${s.demoPreference === 'on' ? 'on' : 'off'}`);
          void store.refresh();
        });
      },
    },
    {
      label: 'Logs: Debug detail', hint: onOff(logLevel === 'debug'),
      run: () => {
        const next: LogLevel = logLevel === 'debug' ? 'info' : 'debug';
        void bridge.setLogLevel(next).then((l) => toast(`Debug detail: ${l === 'debug' ? 'on' : 'off'}`));
      },
    },
  ];
}

/** The short, never-lying label next to the status dot. */
function gepLabelText(s: GepStatusPayload | null): string {
  if (!s) return 'Feed status unknown';
  if (s.sensor !== 'gep') return 'No live feed';
  switch (s.state) {
    case 'no-game': return 'No game';
    case 'connected': return 'Connected — waiting for events';
    case 'silent': return '⚠ No game data';
    case 'live': return 'Receiving data';
    case 'stale': {
      const secs = s.lastEventAt ? Math.round((Date.now() - s.lastEventAt) / 1000) : 0;
      return `⚠ No data for ${secs}s`;
    }
  }
}
