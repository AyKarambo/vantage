/**
 * The renderer's single source of truth. Holds the active filters, the current
 * view, and the last-loaded dashboard payload; loads data through the bridge;
 * and notifies subscribers on change. Views render from a snapshot and never
 * fetch or persist directly.
 */
import type { DashboardData, DashboardFilters, MatchFlagKey, Role } from '../../src/shared/contract';
import { migrateLegacySeasonDays } from '../../src/core/season';
import { bridge } from './bridge';
import { relTime } from './format';
import { prefs } from './prefs';
import {
  back, entryLabel, pushEntry, resolveEntry, routeParams, sameParams,
  type BackEntry, type BackStack, type ResolveContext, type Resolver,
} from './backStack';

export type ViewId =
  | 'overview'
  | 'live'
  | 'review'
  | 'matches'
  | 'matchDetail'
  | 'players'
  | 'playerHistory'
  | 'targetDetail'
  | 'accountDetail'
  | 'maps'
  | 'heroes'
  | 'focus'
  | 'mental'
  | 'trends'
  | 'readiness'
  | 'targets'
  | 'notion'
  | 'logs'
  | 'settings'
  | 'about'
  | 'faq';

/** A Settings → General card the section rail can jump to and flash (W1). */
export type SettingsSection =
  | 'accounts' | 'quickLog' | 'coaching' | 'appBehavior' | 'appearance' | 'diagnostics' | 'dataStorage' | 'import' | 'pro' | 'masterData';

/** Parameters for parameterized views (the match detail drill-down). */
export interface ViewParams {
  matchId?: string;
  /** Entry to scroll to and flash after navigating (e.g. a map on Maps). */
  highlight?: string;
  /** Scope Matches to one day (a `dayKey`, `YYYY-MM-DD` UTC — same bucketing as the heatmap). */
  day?: string;
  /** Scope Matches to games carrying this mental flag. */
  flag?: MatchFlagKey;
  /** Scope Matches to one map (H3) — the shared drill-down every "open the
   *  map" surface (Focus, the Overview scatter, the hero drawer, the palette)
   *  points at, instead of the old flash-only jump to Maps. */
  map?: string;
  /** Targets: prefill the builder with this name (self-rated) on open — the
   *  Focus screen's per-map "＋ target" quick-create. */
  prefillName?: string;
  /** Targets: prefill the builder's role scope — Focus's per-role "＋ target" (H1). */
  prefillRole?: Role;
  /** Targets: prefill the builder's hero scope — Focus's per-hero "＋ target" (H1). */
  prefillHeroes?: string[];
  /** Targets: prefill the builder's map scope — Focus's per-map "＋ target" (R9). */
  prefillMap?: string[];
  /** playerHistory: the player whose shared-match history to show (a name/battleTag). */
  playerName?: string;
  /** targetDetail: the improvement target to drill into. */
  targetId?: string;
  /** accountDetail: the account (its label) to show. */
  account?: string;
  /** Targets: open the builder pre-filled to edit this target (a detail page's Edit). */
  editTargetId?: string;
  /** Settings: scroll to and flash a General-tab card — the section rail, and
   *  About/FAQ's cross-links that used to just open Settings at the top (W1). */
  section?: SettingsSection;
  /** Players: seed the search box on open — the command palette's "Find
   *  player on Players" fallback (M5), so the search isn't retyped by hand. */
  search?: string;
}

export interface AppState {
  filters: Required<DashboardFilters>;
  view: ViewId;
  /** Params of the active view; reset on every navigation. */
  params: ViewParams;
  data: DashboardData | null;
  /** Cold start only — no snapshot yet. Background refetches set `refreshing`. */
  loading: boolean;
  /** A refetch is in flight while the previous snapshot stays on screen. */
  refreshing: boolean;
  /** The last refetch failed — the visible snapshot is older than it looks. */
  stale: boolean;
  status: string;
  error: string | null;
  /** Bumped by rerender() so the shell re-renders content without a new snapshot. */
  renderEpoch: number;
}

type Listener = (state: AppState) => void;

/** The neutral filter set — exported so the filter bar can offer "Reset". */
export const FILTER_DEFAULTS: Required<DashboardFilters> = { account: 'all', role: 'all', days: 30 };
const STORAGE_KEY = 'vantageFilters';

/**
 * Parameterized drill-downs persist their parent list for relaunch restore, and
 * this is also the single source of the sidebar's "which nav item is active"
 * mapping — expressing the parenting once rather than in two hand-written places.
 */
export const DETAIL_PARENT = {
  matchDetail: 'matches',
  playerHistory: 'players',
  targetDetail: 'targets',
  accountDetail: 'settings',
} as const satisfies Record<string, ViewId>;

/**
 * Every restorable (non-detail) view, kept in sync by the COMPILER — a new
 * top-level `ViewId` fails to build until it is listed here. The hand-written
 * array this replaces was silent if forgotten, and forgetting it cost a screen
 * its relaunch restore with no other symptom.
 */
const RESTORABLE: Record<Exclude<ViewId, keyof typeof DETAIL_PARENT>, true> = {
  overview: true, live: true, review: true, matches: true, players: true, maps: true,
  heroes: true, focus: true, mental: true, trends: true, readiness: true, targets: true,
  notion: true, logs: true, settings: true, about: true, faq: true,
};

/** The last visited top-level view, restored on launch (never a detail page). */
function initialView(): ViewId {
  const saved = prefs.get('view');
  return saved != null && saved in RESTORABLE ? (saved as ViewId) : 'overview';
}

class Store {
  private state: AppState = {
    filters: { ...FILTER_DEFAULTS, ...loadFilters() },
    view: initialView(),
    params: {},
    data: null,
    loading: true,
    refreshing: false,
    stale: false,
    status: 'Loading…',
    error: null,
    renderEpoch: 0,
  };
  private readonly listeners = new Set<Listener>();
  /** Monotonic id of the newest in-flight {@link refresh}; older ones can't commit. */
  private fetchSeq = 0;
  /** Session-only, never persisted: a relaunch starts at {@link initialView}
   *  (always a top-level view) with an empty stack, and therefore no ←. */
  private backStack: BackStack = [];
  /** Ids this session has POSITIVE evidence are deleted — see `resolveEntry`. */
  private readonly deletedMatchIds = new Set<string>();

  get(): AppState {
    return this.state;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setView(view: ViewId, params: ViewParams = {}): void {
    // Unchanged, and deliberately BEFORE the push: re-navigating to where you
    // already stand still records nothing.
    if (view === this.state.view && sameParams(params, this.state.params)) return;
    this.backStack = pushEntry(this.backStack, this.currentEntry());
    this.commitView(view, params);
  }

  /**
   * The ONLY legal way to change `view`/`params`. Shared by {@link setView} and
   * {@link goBack} — Back is a real navigation, so it must write the relaunch
   * preference exactly like a forward one. Keep this the sole commit point: a
   * future surface that writes `state.view` another way would silently stop the
   * back stack recording.
   */
  private commitView(view: ViewId, params: ViewParams): void {
    // Detail pages restore to their parent list on relaunch.
    prefs.set('view', DETAIL_PARENT[view as keyof typeof DETAIL_PARENT] ?? view);
    this.patch({ view, params });
  }

  private currentEntry(): BackEntry {
    return { view: this.state.view, params: routeParams(this.state.params) };
  }

  private resolver(): Resolver {
    const ctx: ResolveContext = {
      targets: this.state.data?.targets ?? null,
      deletedMatchIds: this.deletedMatchIds,
    };
    return (e) => resolveEntry(e, ctx);
  }

  /** Navigate to the previous resolvable screen; false when there is none. */
  goBack(): boolean {
    const r = back(this.backStack, this.currentEntry(), this.resolver());
    // A miss leaves the stack intact — a match's 12s Undo can revive entries.
    if (!r.entry) return false;
    this.backStack = r.stack;
    // A FRESH params object. The stored entry is owned solely by the stack and
    // never handed to a view, so nothing keyed on params identity (targets'
    // `consumedEditParams` WeakSet) can ever be shown a resurrected reference.
    this.commitView(r.entry.view, { ...r.entry.params });
    return true;
  }

  /** Where a Back press would land, or null when nowhere — one call answers
   *  both "render the ←?" and "what does its tooltip say?". */
  backLabel(): string | null {
    const { entry } = back(this.backStack, this.currentEntry(), this.resolver());
    return entry ? entryLabel(entry) : null;
  }

  /**
   * Positive evidence a match is gone. Idempotent, and capped so a mass-delete
   * session can't grow it without bound — evicting a tombstone costs at worst
   * one extra Back press onto the honest "no longer in your history" card.
   */
  noteMatchDeleted(id: string): void {
    this.deletedMatchIds.add(id);
    if (this.deletedMatchIds.size > 500) {
      const oldest = this.deletedMatchIds.values().next();
      if (!oldest.done) this.deletedMatchIds.delete(oldest.value);
    }
  }

  /** The 12-second Undo put it back. */
  noteMatchRestored(id: string): void {
    this.deletedMatchIds.delete(id);
  }

  /** Re-notify subscribers without refetching — for local (client-side) state
   *  changes like saving a review, so the current data snapshot stays stable. */
  rerender(): void {
    this.patch({ renderEpoch: this.state.renderEpoch + 1 });
  }

  setFilters(next: Partial<DashboardFilters>): void {
    this.state.filters = { ...this.state.filters, ...next };
    persistFilters(this.state.filters);
    void this.refresh();
  }

  /**
   * Fetch a fresh snapshot. Cold start (no data yet) shows the loading state;
   * afterwards the previous snapshot stays rendered while `refreshing` — a
   * failed background refresh keeps it and only marks it `stale`.
   *
   * Concurrent refreshes are real and routine — a write's own `refresh()` races
   * the `onGameLogged` push, and a filter change races either — so every fetch
   * carries a sequence number and only the NEWEST may commit. Without that, a
   * slower earlier read can resolve last and repaint the snapshot it superseded,
   * which looks exactly like the staleness this refetch exists to prevent. The
   * `seq` idiom mirrors `components/srControls.ts`.
   */
  async refresh(): Promise<void> {
    const mine = ++this.fetchSeq;
    const cold = !this.state.data;
    this.patch(cold ? { loading: true } : { refreshing: true });
    try {
      let data = await bridge.getDashboard(this.state.filters);
      if (mine !== this.fetchSeq) return;
      // First payload only: an unlistable persisted season id falls back to the
      // default window now that `options.seasons` is finally known (spec D2).
      // A background refresh never re-runs this — the user could be actively
      // sitting on a season that briefly has no visible data.
      if (cold) {
        const reconciled = reconcileSeasonFilter(this.state.filters, data);
        if (reconciled !== this.state.filters) {
          this.state.filters = reconciled;
          persistFilters(reconciled);
          // The snapshot just fetched was scoped to the stale (unlistable)
          // season filter — refetch under the reconciled filters so the
          // rendered data actually matches `state.filters`.
          data = await bridge.getDashboard(this.state.filters);
          if (mine !== this.fetchSeq) return;
        }
      }
      // Every fetch, not just cold (F2) — unlike a season id, the account list
      // can change mid-session: the demo season's accounts vanish the instant
      // a real GEP match retires it, so a filter pinned to one of them (e.g.
      // 'Climb') would otherwise keep scoping to an account that no longer
      // exists, which also makes the hidden-history banner blame the date
      // range for what is actually a stale account filter.
      const accountReconciled = reconcileAccountFilter(this.state.filters, data);
      if (accountReconciled !== this.state.filters) {
        this.state.filters = accountReconciled;
        persistFilters(accountReconciled);
        data = await bridge.getDashboard(this.state.filters);
        if (mine !== this.fetchSeq) return;
      }
      this.patch({ data, loading: false, refreshing: false, stale: false, error: null, status: statusText(data) });
    } catch (err) {
      // A superseded fetch's failure is not this snapshot's problem — the newer
      // one owns the outcome, so don't flag `stale` on its behalf.
      if (mine !== this.fetchSeq) return;
      if (this.state.data) {
        this.patch({ refreshing: false, stale: true, status: 'Refresh failed — showing last data' });
      } else {
        this.patch({ loading: false, refreshing: false, error: String(err), status: `Failed to load — ${err}` });
      }
    }
  }

  private patch(next: Partial<AppState>): void {
    this.state = { ...this.state, ...next };
    for (const fn of this.listeners) fn(this.state);
  }
}

/**
 * The status-bar line — exported so the shell can re-derive it as time
 * passes. Says nothing about demo data (F2) — the sidebar's own "Demo data"
 * badge already says that, and saying it twice was the actual complaint;
 * that badge is a real button now, so it also does something on click.
 */
export function statusText(d: DashboardData): string {
  return `${d.overall.games} games · updated ${relTime(d.generatedAt)}`;
}

/**
 * Cold-load migration (spec D1/D2): drop the retired `mode` key and translate
 * the legacy current-season sentinel (`days: 'season'`) into an addressable
 * `{ season: id }`. Reconciling an *unlistable* `{ season: id }` (a persisted
 * id no longer offered) needs `options.seasons` from the first dashboard
 * payload, so that step happens in `refresh()`, not here.
 */
function loadFilters(): Partial<DashboardFilters> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<DashboardFilters> & { mode?: unknown };
    const { mode: _mode, ...rest } = raw;
    if ((rest.days as unknown) === 'season') {
      rest.days = migrateLegacySeasonDays(Date.now());
    }
    return rest;
  } catch {
    return {};
  }
}

/**
 * Once the first payload arrives, fall back a persisted `{ season: id }` that
 * isn't in the freshly-computed options list to the default 30-day window
 * (spec D2: "falls back to the default without crashing"). Cheap/idempotent —
 * a no-op once the filters already match an offered season (or aren't a
 * season filter at all).
 */
function reconcileSeasonFilter(filters: Required<DashboardFilters>, data: DashboardData): Required<DashboardFilters> {
  const days = filters.days;
  if (typeof days !== 'object') return filters;
  const known = data.options.seasons.some((s) => s.id === days.season);
  return known ? filters : { ...filters, days: FILTER_DEFAULTS.days };
}

/** The persisted account filter falls back to 'all' the moment it names an account `data.options.accounts` no longer offers (F2) — see the call site above for why. */
function reconcileAccountFilter(filters: Required<DashboardFilters>, data: DashboardData): Required<DashboardFilters> {
  if (filters.account === 'all') return filters;
  return data.options.accounts.includes(filters.account) ? filters : { ...filters, account: 'all' };
}

function persistFilters(filters: DashboardFilters): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
  } catch {
    /* storage unavailable — filters just won't persist */
  }
}

/**
 * Decision record: deliberately a module singleton today. `ViewContext` is the
 * seam where constructor injection would go if renderer unit tests arrive —
 * don't re-litigate this without that payoff.
 */
export const store = new Store();
