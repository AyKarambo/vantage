/**
 * The `window.owstats` API surface and its channel maps, kept in one file so
 * the `satisfies` invariant below stays visually adjacent to the interface it
 * enforces. Electron-free so main, preload and the renderer bundle can all
 * share it.
 */
import type { BreakReminderSettings } from '../../core/breakReminder';
import type { CheckInInput, SessionCheckIn } from '../../core/checkIn';
import type { StalenessSettings } from '../../core/staleness';
import type { ReadinessSettings } from '../../core/readiness';
import type { SessionSettings } from '../../core/sessionSettings';
import type { CoachingSettings } from '../../core/coachingSettings';
import type { SessionMode, SessionModeState } from '../../core/practice/sessionMode';
import type { GradingSettings } from '../../core/gradingSettings';
import type { Queue } from '../../core/resolvers/role';
import type { ThresholdSuggestion } from '../../core/targets';
import type { DashboardFilters, DashboardData, HeroDetail, MatchRow, PendingChangedPayload } from './dashboard';
import type { MatchesTextFilter } from '../../core/dashboardData';
import type { MatchDetail, PlayerMatchHistory, PlayerRecord } from './matchDetail';
import type { PlayerList, PlayerListQuery, FriendEntry, FriendInput } from './players';
import type { LiveMatchPayload } from './liveMatch';
import type {
  ExportResult, ImportResult, NotionStatus, NotionDatabaseSummary, NotionPageSummary, SyncProgress,
  CleanupDuplicatesResult,
} from './notion';
import type {
  ManualMatchInput, MatchEditInput, AuthoredTargetInput, TargetEditInput, ReviewInput,
  IgnorePendingReviewsInput, ThresholdSuggestionInput,
} from './inputs';
import type {
  AccountSummary, AccountInput, GameLoggedPayload, RankAnchorInput, RankSummary,
  RankEntryPreviewInput, RankEntryPreview, RankAdjustmentInput, RankAdjustmentResult,
} from './accounts';
import type { RankAdjustment } from '../../core/rank/types';
import type {
  PlacementRunSummary, PlacementStartInput, PlacementPredictionInput, PlacementCompleteInput,
  PlacementTrackInput, PlacementOffer, PlacementDeclineInput,
} from './placements';
import type { ExportBackupResult, ImportFileResult } from './importFile';
import type { Role, Result } from '../../core/model';
import type { LogEntry, LogLevel, LogExportResult, RendererErrorInput } from './logging';
import type { GepStatusPayload } from './gepStatus';
import type { DevModeAuthStatusPayload } from './devModeAuth';
import type { AppInfo, AppUiSettings, DataLocation, DataLocationResult } from './appSettings';
import type { ProAction, ProActionResult, DevToolsState } from './pro';
import type { ProAccess, ProTier } from '../../core/entitlement';
import type { MasterData, HeroEntry, MapEntry, SeasonEntry, UpdatePreview, AcceptedUpdate, MasterDataCheckInfo } from './masterData';

/** The API surface exposed on `window.owstats` by the preload bridge. */
export interface OwStatsApi {
  getDashboard(filters: DashboardFilters): Promise<DashboardData>;
  heroDetail(hero: string, filters: DashboardFilters): Promise<HeroDetail>;
  /** Full drill-down for one match; null when the id is unknown. */
  matchDetail(matchId: string, filters: DashboardFilters): Promise<MatchDetail | null>;
  /**
   * "Show older games" (M1) — the next page of the same filtered match list
   * `getDashboard`'s own `matches` field caps at `matchesTotal`. `before` is
   * the oldest timestamp already shown, so the page never re-includes a row
   * the caller already has. `text` (M2) carries Matches' in-list result/
   * map-type/search filter, so a page fetched while one is active is already
   * narrowed server-side instead of mostly discarded client-side.
   */
  matchesPage(input: { filters?: DashboardFilters; before: number; limit: number; text?: MatchesTextFilter }): Promise<MatchRow[]>;
  /**
   * Full-text match search (M5) — map, hero, account, roster player name, or
   * date — over the ENTIRE filter-scoped history, not just what's already
   * loaded. Backs the command palette's reach past its own 30-row snapshot
   * slice once a query comes up thin there.
   */
  searchMatches(input: { filters?: DashboardFilters; q: string; limit: number }): Promise<MatchRow[]>;
  /** Every stored match shared with a player (local index); null for an empty/unknown name. */
  playerHistory(name: string): Promise<PlayerMatchHistory | null>;
  /**
   * Your record with and against each of `names`, in ONE pass over history —
   * what the live-match screen asks for a whole roster at once. Names with no
   * shared match are absent from the result.
   */
  playerRecords(names: string[]): Promise<PlayerRecord[]>;
  /**
   * The Players screen list: everyone met inside the filter bar's scope,
   * name-searched, floored by a minimum-games chip, then sorted and CAPPED on
   * main — so the renderer never re-sorts a capped page. Carries the uncapped
   * `matched`/`totalInScope` counts and an echo of what was applied.
   *
   * Filter-SCOPED, in deliberate contrast to {@link OwStatsApi.playerHistory},
   * which stays a complete all-time record for one player.
   */
  playerList(query: PlayerListQuery): Promise<PlayerList>;
  /** Every player tagged as a friend (local-only, never exported), sorted by name. */
  friends(): Promise<FriendEntry[]>;
  /** Tag or untag a player as a friend; returns the updated list. Keyed by name-before-`#`. */
  setFriend(input: FriendInput): Promise<FriendEntry[]>;
  exportNotion(filters: DashboardFilters): Promise<ExportResult>;
  /** Re-run export for exactly these match ids (W6's "Retry failed") — bypasses the filter bar entirely. */
  exportNotionMatches(matchIds: string[]): Promise<ExportResult>;
  notionStatus(): Promise<NotionStatus>;
  setNotionToken(token: string): Promise<NotionStatus>;
  clearNotionToken(): Promise<NotionStatus>;
  /** Persist a manually-logged match (appended to history). */
  logMatch(input: ManualMatchInput): Promise<{ matchId: string }>;
  /** Edit a stored match's manual layer (game facts stay locked on auto-tracked matches). */
  /** `saved: false` when the match id is unknown to real history — a demo game
   *  (F3), which is never actually persisted. */
  editMatch(input: MatchEditInput): Promise<{ saved: boolean }>;
  /**
   * IRREVERSIBLY delete one recorded match from history — the user's verdict that
   * a tracked game wasn't real (a phantom GEP match, a misread custom). Hard
   * delete with no undo: the row carries the review, grades, mental flags and
   * roster, and all of it goes. The renderer must gate this behind a confirm.
   * `deleted: false` means the id was already gone. Clears the match's local
   * Notion export ledger entry but never touches the user's Notion workspace.
   */
  deleteMatch(matchId: string): Promise<{ deleted: boolean }>;
  /**
   * Restore the most recently deleted match — the Undo behind the delete toast.
   * The main process keeps the removed record in memory (never on disk), so an
   * undo is only offered for this session and only until the buffer rolls over.
   * `restored: false` once it's genuinely gone.
   */
  undoDeleteMatch(matchId: string): Promise<{ restored: boolean }>;
  /** The tracked accounts (battleTag → label), for the picker and settings. */
  listAccounts(): Promise<AccountSummary[]>;
  /** Create or edit an account; returns the updated list. */
  saveAccount(input: AccountInput): Promise<AccountSummary[]>;
  /** Delete a CONFIGURED account by battleTag — removes the label only, history is untouched. */
  deleteAccount(battleTag: string): Promise<AccountSummary[]>;
  /**
   * IRREVERSIBLY delete a detected-but-unlabeled account (a raw BattleTag or the
   * `Unknown` bucket): drops its history rows and per-account rank anchors. The
   * renderer must gate this behind a confirm dialog. Returns the updated list.
   */
  deleteDetectedAccount(account: string): Promise<AccountSummary[]>;
  /** Computed current rank for each anchored (account, role). */
  getRanks(): Promise<RankSummary[]>;
  /** Per-account, per-role most-played hero names (desc by play count) — the Log Match shortlist. */
  mostPlayedHeroes(): Promise<Record<string, Partial<Record<Role, string[]>>>>;
  /** Set (or replace) the one-time rank anchor for an (account, role). */
  setRankAnchor(input: RankAnchorInput): Promise<RankSummary[]>;
  /**
   * Translate "I ended this match at THIS rank" into the ±% for it — read-only,
   * writes nothing. Called while the player picks a rank, so an entry surface can
   * fill the SR-% field with the result; it then submits a plain `srDelta` like
   * any other match, and nothing downstream needs to know a rank was entered.
   * Reports `anchored: false` when the track has no anchor to measure against —
   * there, entering a rank sets the anchor instead (see {@link setRankAnchor}).
   */
  rankEntryPreview(input: RankEntryPreviewInput): Promise<RankEntryPreview>;
  /** Every stored rank adjustment (cheater compensation, manual corrections), newest first. */
  listRankAdjustments(): Promise<RankAdjustment[]>;
  /**
   * Record a rank change that is not a match — cheater compensation or a manual
   * correction. It moves the computed rank of its (account, role) like a match's
   * ±% would when it lands after that track's anchor, but never counts as a game.
   * Throws on an invalid input (0, out of range, unknown role).
   */
  addRankAdjustment(input: RankAdjustmentInput): Promise<RankAdjustmentResult>;
  /** Remove one adjustment by id; `adjustment` is the removed record (for Undo), or null. */
  removeRankAdjustment(id: string): Promise<RankAdjustmentResult>;
  /** Put a removed adjustment back under its own id — the Undo behind the remove toast. */
  restoreRankAdjustment(adjustment: RankAdjustment): Promise<RankAdjustmentResult>;
  /** Open and completed placement runs across every (account, role) track. */
  getPlacements(): Promise<PlacementRunSummary[]>;
  /** Start a placement run for an (account, role); returns the refreshed full list. */
  startPlacementRun(input: PlacementStartInput): Promise<PlacementRunSummary[]>;
  /** Set (or clear, with `null`) a placement match's predicted rank; returns the refreshed full list. */
  setPlacementPrediction(input: PlacementPredictionInput): Promise<PlacementRunSummary[]>;
  /** Confirm the real rank a placement run resolved to; returns the refreshed full list. */
  completePlacementRun(input: PlacementCompleteInput): Promise<PlacementRunSummary[]>;
  /**
   * Rewind a run to its beginning (counter to 0, predictions cleared, pre-run
   * anchor restored) but KEEP it open, so it can be played again. Non-destructive
   * to match records. Contrast with {@link cancelPlacementRun}. Returns the
   * refreshed full list.
   */
  resetPlacementRun(input: PlacementTrackInput): Promise<PlacementRunSummary[]>;
  /**
   * The same restore as {@link resetPlacementRun}, then remove the run entirely:
   * its matches become ordinary competitive matches again with their recorded
   * ±% active. Non-destructive to match records. Returns the refreshed full list.
   */
  cancelPlacementRun(input: PlacementTrackInput): Promise<PlacementRunSummary[]>;
  /** Recompute a run's counted matches/prediction/completion from current history; returns the refreshed full list. */
  recountPlacementRun(input: PlacementTrackInput): Promise<PlacementRunSummary[]>;
  /**
   * Whether this track should be offered a placement run right now, or `null`.
   * Asked after a competitive match is logged — the offer is raised lazily, per
   * role, at the moment a track is actually played after a reset boundary, so
   * nothing interrupts app start and roles you don't play are never asked about.
   */
  placementOffer(input: PlacementTrackInput): Promise<PlacementOffer | null>;
  /** Record a "not now" for a track and season, so the offer is not raised again that season. */
  declinePlacementRun(input: PlacementDeclineInput): Promise<void>;
  /** Pull matches from the configured Notion Gametracker database into history. */
  importNotion(): Promise<ImportResult>;
  /** Delete every match that came from a Notion import (for a clean re-import); returns how many were removed. */
  deleteImportedMatches(): Promise<{ deleted: number }>;
  /** Pick a Vantage import file and ingest it into history (marked as file-imported); returns a summary. */
  importFromFile(): Promise<ImportFileResult>;
  /** Delete every file-imported match (independently of Notion imports); returns how many were removed. */
  deleteFileImports(): Promise<{ deleted: number }>;
  /** How many file-imported matches are currently stored (for the Settings → Data status line). */
  fileImportedCount(): Promise<number>;
  /** When the most recent file import landed (epoch ms), for the persistent "Last import" line (W3). Undefined if none. */
  lastFileImportAt(): Promise<number | undefined>;
  /** Write a full local backup (games incl. review/mental, accounts, every rank anchor, targets) to a user-chosen file (W3 phase 2). */
  exportBackup(): Promise<ExportBackupResult>;
  /**
   * Explicit action: archives redundant duplicate rows (Notion trash,
   * restorable) in the configured Gametracker database, keeping one canonical
   * row per match. Never run implicitly by import or export.
   */
  cleanupNotionDuplicates(): Promise<CleanupDuplicatesResult>;
  /** Persist a new authored improvement target. */
  saveTarget(input: AuthoredTargetInput): Promise<void>;
  /**
   * The player's own median/75th-percentile value for a measured stat, over
   * their last 30 in-scope games on one account (R7) — the Measured builder
   * pane's "Your usual: …" line and its Use-median/Use-average chips. `null`
   * when nothing qualifies yet (a brand-new account, or zero coverage for
   * that stat).
   */
  suggestThreshold(input: ThresholdSuggestionInput): Promise<ThresholdSuggestion | null>;
  /** Persist the manual review (grades + flags) onto a tracked match.
   *  `saved: false` when the match id is unknown to real history — a demo
   *  game (F3), which is never actually persisted. */
  saveReview(input: ReviewInput): Promise<{ saved: boolean }>;
  /** One-time legacy localStorage migration; skips unknown matchIds and existing reviews. */
  importReviews(inputs: ReviewInput[]): Promise<{ imported: number; skipped: number }>;
  /** Edit a target's name/mode/rule; stats keep accruing across edits. */
  updateTarget(input: TargetEditInput): Promise<void>;
  /** Toggle whether the target is graded on the Review screen. */
  setTargetActive(id: string, active: boolean): Promise<void>;
  /** Archive (soft-remove, restorable) or restore a target. */
  setTargetArchived(id: string, archived: boolean): Promise<void>;
  /** Permanently remove a target; grades stored in saved reviews stay inert. */
  deleteTarget(id: string): Promise<void>;
  /** Deactivate every active target at once — the "start a fresh focus" rotation reset. */
  deactivateAllTargets(): Promise<void>;
  /** The currently persisted target-staleness thresholds. */
  getStaleness(): Promise<StalenessSettings>;
  /** Persist new target-staleness thresholds; returns the persisted (clamped) value. */
  setStaleness(input: StalenessSettings): Promise<StalenessSettings>;
  /** The currently persisted break-reminder settings. */
  getBreakReminder(): Promise<BreakReminderSettings>;
  /** Persist new break-reminder settings; returns the persisted (clamped) value. */
  setBreakReminder(input: BreakReminderSettings): Promise<BreakReminderSettings>;
  /** Record a pre-session mood check-in (S10 phase 2) at the current instant. */
  recordCheckIn(input: CheckInInput): Promise<SessionCheckIn>;
  /** The currently persisted readiness feature settings. */
  getReadiness(): Promise<ReadinessSettings>;
  /** Persist new readiness feature settings; returns the persisted value. */
  setReadiness(input: ReadinessSettings): Promise<ReadinessSettings>;
  /** The currently persisted "Current session" gap threshold. */
  getSessionSettings(): Promise<SessionSettings>;
  /** Persist a new session-gap threshold; returns the persisted (clamped) value. */
  setSessionSettings(input: SessionSettings): Promise<SessionSettings>;
  /**
   * Switch the Stats / Training session mode (issue #342); persisted until
   * changed. Matches recorded from now on are stamped with it. Returns the
   * persisted state.
   */
  setSessionMode(mode: SessionMode): Promise<SessionModeState>;
  /**
   * Reclassify recorded matches as Training or Stats (a row's or a whole
   * sitting's "Mark as training / stats"). Returns how many stored matches
   * changed — a demo match is never in real history, so it counts 0.
   */
  setMatchSessionMode(input: { matchIds: string[]; mode: SessionMode }): Promise<{ updated: number }>;
  /** The currently persisted coaching (practice focus / check-in / break) settings. */
  getCoaching(): Promise<CoachingSettings>;
  /** Persist new coaching settings; returns the persisted (normalized) value. */
  setCoaching(input: CoachingSettings): Promise<CoachingSettings>;
  /** The currently persisted measured-grade settings (partial-credit margin). */
  getGrading(): Promise<GradingSettings>;
  /** Persist new measured-grade settings; returns the persisted (clamped) value. */
  setGrading(input: GradingSettings): Promise<GradingSettings>;
  /** Databases the Notion integration can see, for the picker. */
  listNotionDatabases(): Promise<{ databases: NotionDatabaseSummary[]; error?: string }>;
  /** Pages the Notion integration can see — candidate parents for auto-create. */
  listNotionPages(): Promise<{ pages: NotionPageSummary[]; error?: string }>;
  /** Select an existing database as the Gametracker target. */
  selectNotionDatabase(databaseId: string): Promise<NotionStatus>;
  /** Create a correctly-shaped Maps + Gametracker database pair under a parent page, then select it. */
  createNotionDatabase(parentPageId: string): Promise<NotionStatus>;
  /** Snapshot of the main process's recent log entries (the viewer's source). */
  getLogEntries(): Promise<LogEntry[]>;
  /** The current minimum log level. */
  getLogLevel(): Promise<LogLevel>;
  /** Set the minimum log level for this session; returns the applied value. */
  setLogLevel(level: LogLevel): Promise<LogLevel>;
  /** Forward an uncaught renderer error into the main-process log. */
  logRendererError(input: RendererErrorInput): Promise<void>;
  /**
   * Export the in-app log ring to a user-chosen file for "Report a bug" —
   * third-party PII (BattleTags, roster names, Windows usernames) and any
   * registered secret are stripped before it's written. Never uploads
   * anything; the file only ever goes where the user's save dialog points.
   */
  exportLogBundle(): Promise<LogExportResult>;
  /** Current connection/data-flow status snapshot (see also onGepStatus). */
  getGepStatus(): Promise<GepStatusPayload>;
  /** Current dev-mode authentication status snapshot (see also onDevModeAuthStatus). */
  getDevModeAuthStatus(): Promise<DevModeAuthStatusPayload>;
  /** App-behavior settings (Settings screen). */
  getAppSettings(): Promise<AppUiSettings>;
  /** Persist app-behavior settings; returns the applied values. */
  setAppSettings(patch: Partial<AppUiSettings>): Promise<AppUiSettings>;
  /** Version + build/runtime facts + support contact (the About screen). */
  getAppInfo(): Promise<AppInfo>;
  /** Open a maintainer-provided external URL (mailto:/https:) via the sanctioned
   *  main-process shell.openExternal — the renderer window blocks navigation. */
  openExternal(url: string): Promise<void>;
  /** Restart the app to apply a staged GEP package fix. The renderer only calls
   *  this from the explicit "restart to apply" banner action. */
  applyGepUpdate(): Promise<void>;
  /** Re-check the Vantage Pro entitlement now (Settings → Vantage Pro "Re-check"); resolves with the access the next payload will carry. */
  refreshEntitlement(): Promise<ProAccess>;
  /** Start a trial, open the checkout, or open subscription management (#337). */
  proAction(kind: ProAction): Promise<ProActionResult>;
  /**
   * A full dashboard over the demo dataset, for a Pro lock page's "View with
   * demo data" — works even with real history, where the global demo toggle
   * can't apply. Its `pro` is full but targets read-only: a preview, not a workspace.
   */
  getProPreview(filters: DashboardFilters): Promise<DashboardData>;
  /** Settings › Developer: whether dev tools are live, and the pinned Pro tier. `available` is false in a packaged build. */
  getDevTools(): Promise<DevToolsState>;
  /** Pin the Vantage Pro tier for testing (null = the real one). Refused (no-op) in a packaged build. */
  setDevProOverride(tier: ProTier | null): Promise<DevToolsState>;
  /** Where Vantage's data folder currently lives (Settings screen + first run). */
  getDataLocation(): Promise<DataLocation>;
  /** Open a folder picker (Settings "Change…") and, if chosen, migrate/adopt the data folder. */
  chooseDataFolder(): Promise<DataLocationResult>;
  /** Commit a chosen data folder — migrates (default) or adopts in place (existing Vantage data). */
  setDataFolder(input: { folder: string; adopt?: boolean }): Promise<DataLocationResult>;
  /** First-run folder picker; validates + adopts existing Vantage data automatically. */
  chooseFirstRunDataFolder(): Promise<DataLocationResult>;
  /** Open the current data folder in the OS file manager (Settings "Show in Explorer…", W3). Local-only, no new outbound path. */
  revealDataFolder(): Promise<void>;
  /** Remove a game's review — the undo of a first-time review save. */
  clearReview(matchId: string): Promise<void>;
  /**
   * Complete a held "needs result" match by setting its win/loss/draw (and,
   * when picked, its queue): it moves out of the pending store and into history
   * through the normal pipeline.
   */
  resolvePendingMatch(matchId: string, result: Result, queue?: Queue): Promise<void>;
  /**
   * Remember the queue the player is playing for the rest of this session (null
   * forgets it): matches whose queue GEP can't settle are tracked with it until
   * the session ends.
   */
  setQueueSession(queue: Queue | null): Promise<void>;
  /**
   * Dismiss a held "needs result" match without logging it — the user's verdict
   * that it wasn't a real/trackable game. Removes it from the pending store;
   * it never enters history.
   */
  dismissPendingMatch(matchId: string): Promise<void>;
  /** Read-only: how many pending matches "Ignore all" would affect right now (beyond the capped inbox rows). */
  previewPendingReviewIgnore(input: IgnorePendingReviewsInput): Promise<{ count: number }>;
  /** Bulk-saves an empty review for every matching pending match; returns their ids for Undo. */
  ignorePendingReviews(input: IgnorePendingReviewsInput): Promise<{ matchIds: string[] }>;
  /** Undo of ignorePendingReviews: clears reviews on exactly these matchIds. */
  clearReviews(matchIds: string[]): Promise<void>;
  /** The effective master data (defaults ⊕ overrides), for the Master Data editor. */
  masterDataGet(): Promise<MasterData>;
  /** Add or edit a hero; returns the new effective master data. */
  masterDataUpsertHero(entry: HeroEntry): Promise<MasterData>;
  /** Remove a hero (tombstone a built-in, or drop a user addition). */
  masterDataRemoveHero(name: string): Promise<MasterData>;
  /** Add or edit a map (name/mode/isActive); returns the new effective master data. */
  masterDataUpsertMap(entry: MapEntry): Promise<MasterData>;
  /** Remove a map (history on it is unaffected; suggestions/generator exclude it). */
  masterDataRemoveMap(name: string): Promise<MasterData>;
  /** Add or edit a season (start + label). */
  masterDataUpsertSeason(entry: SeasonEntry): Promise<MasterData>;
  /** Remove a season by its `S:<iso>` id. */
  masterDataRemoveSeason(id: string): Promise<MasterData>;
  /** Fetch heroes+maps from the online source and diff vs current — the Update preview (no persist). */
  masterDataFetchUpdate(): Promise<UpdatePreview>;
  /** Persist the accepted subset of an Update preview; returns the new effective master data. */
  masterDataApplyUpdate(accepted: AcceptedUpdate): Promise<MasterData>;
  /** When "Update from online source" last successfully checked (W1). */
  getMasterDataCheck(): Promise<MasterDataCheckInfo>;
  /** Subscribe to new log entries; returns an unsubscribe function. */
  onLogEntry(cb: (e: LogEntry) => void): () => void;
  /** Subscribe to connection/data-flow state changes; returns an unsubscribe function. */
  onGepStatus(cb: (s: GepStatusPayload) => void): () => void;
  /** Subscribe to dev-mode authentication status changes; returns an unsubscribe function. */
  onDevModeAuthStatus(cb: (s: DevModeAuthStatusPayload) => void): () => void;
  /** Subscribe to live sync progress (fires per exported game); returns an unsubscribe function. */
  onSyncProgress(cb: (p: SyncProgress) => void): () => void;
  /** Subscribe to newly recorded competitive matches (live or hand-logged) — drives the
   *  live dashboard refresh + account auto-switch; returns an unsubscribe function. */
  onGameLogged(cb: (p: GameLoggedPayload) => void): () => void;
  /** Subscribe to "the pending (needs-result) set changed" (a match was held, resolved or dismissed — `held` is set only for a match just held); returns an unsubscribe function. */
  onPendingChanged(cb: (p: PendingChangedPayload) => void): () => void;
  /**
   * Subscribe to the in-progress match — roster, per-team totals and kill
   * feed, pushed while a match runs and cleared when it ends (or when GEP
   * detaches, since a crash or alt-F4 emits no match-end). Returns an
   * unsubscribe function.
   */
  onLiveMatch(cb: (p: LiveMatchPayload) => void): () => void;
  /**
   * Subscribe to "a write changed what the dashboard would return" — a review,
   * ±SR edit, rank anchor, placement-run change, account relabel or import.
   * Fires regardless of WHO wrote (a renderer view, or the MCP server writing on
   * the user's behalf), so an open window can never keep showing a pre-write
   * rank. Returns an unsubscribe function.
   */
  onDataChanged(cb: () => void): () => void;
  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    /** Hide the in-game quick-log overlay (its ✕ / Esc) — never touches the dashboard window. */
    hideOverlay(): void;
  };
}

/**
 * Main→renderer push events. Each key is an `OwStatsApi` subscription method
 * (`onX(cb) => unsubscribe`); preload and the renderer bridge generate the
 * subscription forwarders from this map exactly like `IPC_CHANNELS` generates
 * the invokers.
 */
export const EVENT_CHANNELS = {
  onLogEntry: 'push:log-entry',
  onGepStatus: 'push:gep-status',
  onDevModeAuthStatus: 'push:dev-mode-auth',
  onSyncProgress: 'push:sync-progress',
  onGameLogged: 'push:game-logged',
  onPendingChanged: 'push:pending-changed',
  onLiveMatch: 'push:live-match',
  onDataChanged: 'push:data-changed',
} as const satisfies Partial<Record<keyof OwStatsApi, string>>;

/**
 * The IPC channel behind each `OwStatsApi` method. Preload and the renderer
 * bridge are generated from this map and the main process registers its
 * handlers by these constants, so a new API method fails to compile anywhere
 * until it has a channel here — the edges can never drift from the contract.
 */
export const IPC_CHANNELS = {
  getDashboard: 'dashboard:data',
  heroDetail: 'dashboard:hero-detail',
  matchDetail: 'dashboard:match-detail',
  matchesPage: 'dashboard:matches-page',
  searchMatches: 'dashboard:search-matches',
  playerHistory: 'dashboard:player-history',
  playerList: 'dashboard:player-list',
  playerRecords: 'dashboard:player-records',
  friends: 'players:friends',
  setFriend: 'players:set-friend',
  exportNotion: 'dashboard:export-notion',
  exportNotionMatches: 'dashboard:export-notion-matches',
  notionStatus: 'notion:status',
  setNotionToken: 'notion:set-token',
  clearNotionToken: 'notion:clear-token',
  logMatch: 'manual:log-match',
  editMatch: 'manual:edit-match',
  deleteMatch: 'manual:delete-match',
  undoDeleteMatch: 'manual:undo-delete-match',
  listAccounts: 'accounts:list',
  saveAccount: 'accounts:save',
  deleteAccount: 'accounts:delete',
  deleteDetectedAccount: 'accounts:delete-detected',
  getRanks: 'rank:list',
  mostPlayedHeroes: 'hero:most-played',
  setRankAnchor: 'rank:set-anchor',
  rankEntryPreview: 'rank:entry-preview',
  listRankAdjustments: 'rank:list-adjustments',
  addRankAdjustment: 'rank:add-adjustment',
  removeRankAdjustment: 'rank:remove-adjustment',
  restoreRankAdjustment: 'rank:restore-adjustment',
  getPlacements: 'placements:list',
  startPlacementRun: 'placements:start',
  setPlacementPrediction: 'placements:set-prediction',
  completePlacementRun: 'placements:complete',
  resetPlacementRun: 'placements:reset',
  cancelPlacementRun: 'placements:cancel',
  recountPlacementRun: 'placements:recount',
  placementOffer: 'placements:offer',
  declinePlacementRun: 'placements:decline',
  importNotion: 'notion:import',
  deleteImportedMatches: 'notion:delete-imported',
  cleanupNotionDuplicates: 'notion:cleanup-duplicates',
  importFromFile: 'import:from-file',
  deleteFileImports: 'import:delete-file',
  fileImportedCount: 'import:file-count',
  lastFileImportAt: 'import:last-file-import-at',
  exportBackup: 'import:export-backup',
  saveTarget: 'manual:save-target',
  suggestThreshold: 'manual:suggest-threshold',
  saveReview: 'manual:save-review',
  importReviews: 'manual:import-reviews',
  updateTarget: 'manual:update-target',
  setTargetActive: 'manual:set-target-active',
  setTargetArchived: 'manual:set-target-archived',
  deleteTarget: 'manual:delete-target',
  deactivateAllTargets: 'manual:deactivate-all-targets',
  getStaleness: 'settings:get-staleness',
  setStaleness: 'settings:set-staleness',
  getBreakReminder: 'settings:get-break-reminder',
  setBreakReminder: 'settings:set-break-reminder',
  recordCheckIn: 'settings:record-check-in',
  getReadiness: 'settings:get-readiness',
  setReadiness: 'settings:set-readiness',
  getSessionSettings: 'settings:get-session',
  setSessionSettings: 'settings:set-session',
  setSessionMode: 'settings:set-session-mode',
  setMatchSessionMode: 'manual:set-match-session-mode',
  getCoaching: 'settings:get-coaching',
  setCoaching: 'settings:set-coaching',
  getGrading: 'settings:get-grading',
  setGrading: 'settings:set-grading',
  listNotionDatabases: 'notion:list-databases',
  listNotionPages: 'notion:list-pages',
  selectNotionDatabase: 'notion:select-database',
  createNotionDatabase: 'notion:create-database',
  getLogEntries: 'log:entries',
  getLogLevel: 'log:get-level',
  setLogLevel: 'log:set-level',
  logRendererError: 'log:renderer-error',
  exportLogBundle: 'log:export-bundle',
  getGepStatus: 'status:gep',
  getDevModeAuthStatus: 'status:dev-mode-auth',
  getAppSettings: 'settings:get-app',
  setAppSettings: 'settings:set-app',
  getAppInfo: 'app:info',
  openExternal: 'app:open-external',
  applyGepUpdate: 'app:apply-gep-update',
  refreshEntitlement: 'pro:refresh',
  proAction: 'pro:action',
  getProPreview: 'pro:preview',
  getDevTools: 'dev:get',
  setDevProOverride: 'dev:set-pro-override',
  getDataLocation: 'settings:get-data-location',
  chooseDataFolder: 'settings:choose-data-folder',
  setDataFolder: 'settings:set-data-folder',
  chooseFirstRunDataFolder: 'settings:choose-first-run-data-folder',
  revealDataFolder: 'settings:reveal-data-folder',
  clearReview: 'manual:clear-review',
  resolvePendingMatch: 'manual:resolve-pending-match',
  setQueueSession: 'settings:set-queue-session',
  dismissPendingMatch: 'manual:dismiss-pending-match',
  previewPendingReviewIgnore: 'manual:preview-ignore-pending-reviews',
  ignorePendingReviews: 'manual:ignore-pending-reviews',
  clearReviews: 'manual:clear-reviews',
  masterDataGet: 'master:get',
  masterDataUpsertHero: 'master:upsert-hero',
  masterDataRemoveHero: 'master:remove-hero',
  masterDataUpsertMap: 'master:upsert-map',
  masterDataRemoveMap: 'master:remove-map',
  masterDataUpsertSeason: 'master:upsert-season',
  masterDataRemoveSeason: 'master:remove-season',
  masterDataFetchUpdate: 'master:fetch-update',
  masterDataApplyUpdate: 'master:apply-update',
  getMasterDataCheck: 'master:get-check',
} as const satisfies Record<Exclude<keyof OwStatsApi, 'window' | keyof typeof EVENT_CHANNELS>, string>;

/** The fire-and-forget channels behind the frameless window controls. */
export const WINDOW_CHANNELS = {
  minimize: 'window:minimize',
  toggleMaximize: 'window:toggle-maximize',
  close: 'window:close',
  hideOverlay: 'window:hide-overlay',
} as const satisfies Record<keyof OwStatsApi['window'], string>;
