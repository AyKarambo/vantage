/**
 * Dashboard DTOs of the IPC contract: the filter set plus everything the
 * dashboard renderer draws for it. Electron-free so main, preload and the
 * renderer bundle can all share it.
 */
import type { Role, Result, MatchParty } from '../../core/model';
import type { Queue } from '../../core/resolvers/role';
import type { RankPosition } from '../../core/rank/types';
import type { RankSeriesPoint } from '../../core/rank/series';
import type { RankAdjustmentMark } from '../../core/rank/adjustments';
import type { WinLoss, Group, FocusItem, FocusEntry, HeroSummary, PerformanceStats, SessionDebrief, SessionSummary, Streak, StreakStats, TargetGrade, TrendGroup, Momentum, ScoreSplit, MapTrend, GamePoint } from '../../core/analytics';
import type { MentalSummary, MatchFlagKey } from '../../core/mental';
import type { MentalCosts, RatedSide, TiltBucket, TiltPositionBucket, TiltTrendPoint, WinrateSide } from '../../core/mentalAnalytics';
import type { PracticeSummary } from '../../core/practice';
import type { SessionCheckIn } from '../../core/checkIn';
import type { Progression } from '../../core/progression';
import type { TargetSummary } from '../../core/targets';
import type { StalenessSettings } from '../../core/staleness';
import type { BreakReminderSettings } from '../../core/breakReminder';
import type { ReadinessSummary, ReadinessSettings } from '../../core/readiness';
import type { SessionSettings } from '../../core/sessionSettings';
import type { CoachingSettings } from '../../core/coachingSettings';
import type { SessionModeState, SessionTraining } from '../../core/practice/sessionMode';
import type { GradingSettings } from '../../core/gradingSettings';
import type { DemoPreference } from '../../core/demoPreference';
import type { ProAccess } from '../../core/entitlement';
import type { MasterData } from './masterData';
import type { PlacementRunSummary } from './placements';
import type { PlayerListRow } from './players';

/** The filters every view is scoped by, chosen in the app shell. */
export interface DashboardFilters {
  account?: string; // 'all' or account name
  role?: string; // 'all' | tank | damage | support | openQ | tank6 | damage6 | support6
  /** N-day window | all time | a specific season (addressed by its stable id). */
  days?: number | 'all' | { season: string };
}

/**
 * Recap of the current (gap-based) sitting for the sidebar "Current session"
 * card — the trailing run of games with no gap longer than the configured
 * threshold, ending at the most recent one. `date` is the calendar day of the
 * most recent game in the sitting.
 */
export interface Session extends WinLoss {
  date: string;
  streak: Streak;
  topMaps: Group[];
  /**
   * Present only for a training sitting (issue #342): the card shows target
   * execution instead of W–L. Absent = the stats read, exactly as before.
   */
  training?: SessionTraining;
}

/** One cell of the activity heatmap. */
export interface CalendarDay {
  date: string;
  games: number;
  winrate: number | null;
}

// Re-exported so renderer/main keep importing match-row vocabulary from the contract.
export type { MatchFlagKey };
// Re-exported so the Mental view reads its analytics vocabulary from the contract too.
export type { MentalCosts, RatedSide, TiltBucket, TiltPositionBucket, TiltTrendPoint, WinrateSide };

/** A single match for the Matches list. */
export interface MatchRow {
  matchId: string;
  timestamp: number;
  account: string;
  role: Role;
  map: string;
  mapType: string;
  result: Result;
  gameType: string;
  heroes: string[];
  durationMinutes?: number;
  /** Signed SR change for this match, when known. */
  srDelta?: number;
  /**
   * The rank held going INTO this match — a stored snapshot, present only when
   * the match records a ±%. See `GameRecord.rankAtStart` for why it is stored
   * rather than derived.
   */
  rankAtStart?: RankPosition;
  /** Final score as recorded (e.g. '3–1'), when known. */
  finalScore?: string;
  /** EFFECTIVE party size (1 = solo): recorded party members + 1, else the GEP-reported count. */
  groupSize?: number;
  /** Who the player queued with, when recorded (manually or auto-labelled). */
  party?: MatchParty;
  /** Match totals (summed across heroes played), when per-hero stats were recorded — the Live "Just finished" card's E/A/D line (S2). */
  eliminations?: number;
  assists?: number;
  deaths?: number;
  /**
   * Self-rated performance for this match, 0-100, when the player (or an import)
   * set one. Carried so the Review card's "How you played" slider seeds from an
   * already-rated match instead of reading "Not rated" — a rating can exist
   * without a target-grade review (file/Notion imports set only this).
   */
  performance?: number;
  /** Merged mental flags (quick-log OR review source) — only true keys are present. */
  flags?: Partial<Record<MatchFlagKey, true>>;
  /**
   * Auto-graded measured (⚡) targets for this match, shown read-only on the
   * Review screen and as an optional Matches-list field: target id → the
   * derived grade + underlying per-10/ratio value, or `'no-stat'` when the
   * match can't measure it. Only populated for the currently-active measured
   * targets, on both review-inbox and match-list rows.
   */
  measuredGrades?: Record<string, { grade: TargetGrade; value: number } | 'no-stat'>;
  /**
   * The player's own stored per-target grades for this match (the self-graded
   * review layer): target id → grade. Unlike {@link measuredGrades}, these are
   * stored on the match, so they stay put regardless of later target changes —
   * this is what the Matches-list "Target grades" field renders.
   */
  targetGrades?: Record<string, TargetGrade>;
  /**
   * Whether this match has a saved `MatchReview` record at all — true even
   * for an empty one ("Mark as no-read" deliberately saves `{ grades: {},
   * flags: {} }`), since that's still a review the player has dealt with.
   * `targetGrades`/`flags` being absent doesn't mean the same thing: an
   * ignored/no-read match has neither, but so does a genuinely never-reviewed
   * one — this is what tells the two apart (R4).
   */
  reviewed: boolean;
  /** Played as a Training match (issue #342) — Matches leads with target execution and hides the result. Absent = Stats. */
  sessionMode?: 'training';
  /**
   * Review inbox rows only (issue #321): the self-rated targets the focus
   * chooser pre-selects for this game, by the player's stickiness setting
   * (falling back to the preceding check-in's "today's focus").
   */
  suggestedFocus?: string[];
  /** The carried-over choice was a deliberate "Nothing specific" — the chooser pre-selects that chip. */
  suggestedNothing?: boolean;
  /**
   * Review inbox rows only (issue #321): automatic break detection read the
   * gap before this game as a break — the seed for the "Took a break before
   * this game" chip. Absent = no auto-detected break.
   */
  autoBreak?: boolean;
}

/**
 * A competitive match that played but arrived without a GEP outcome (win/loss),
 * held for manual completion on the Review screen. Deliberately a lean summary
 * of the raw capture — never a {@link MatchRow}/`GameRecord` — because a pending
 * match is NOT in history or analytics until the user sets its result.
 */
export interface PendingMatch {
  matchId: string;
  map: string;
  heroes: string[];
  role: Role;
  account: string;
  /** When the match ended (from the capture's `endedAt`), for relative-time display + ordering. */
  timestamp: number;
  /** How many roster players the capture carried — a "we did record this game" signal. */
  rosterCount: number;
  /** Whether GEP reported the queue; when not, `role` is Vantage's guess and Review asks for the queue. */
  queueKnown: boolean;
  /** Whether the capture was a 6v6 lobby — which Role Queue (5v5 or 6v6) a "Role Queue" pick means. */
  sixVSix: boolean;
  /** A custom game held as a possible scrim: setting a result saves it as a scrim, off the ladder. */
  scrim: boolean;
  /**
   * The win/loss/draw GEP actually reported for this match, when it had one — a
   * held match can still carry a result (it's held because the game_type was
   * unknown, not because the outcome was). Lets Review hint the reported result
   * and make confirming it one click. Absent when GEP reported no outcome.
   */
  reportedResult?: Result;
}

/**
 * Pushed (via `onPendingChanged`) when the pending ("needs result") set changes.
 * `held` names a match that was JUST held — absent when one was resolved or
 * dismissed — so a listener can tell "a match ended without a result" from "the
 * list was tidied up".
 */
export interface PendingChangedPayload {
  held?: string;
}

/**
 * The comparison window immediately before the active filter's (C3): the
 * previous season for a season filter, the `[now−2N, now−N)` block for an
 * N-day filter — same account/role scoping as the active window's `games`.
 */
export interface PreviousWindow {
  /** The prior season's name, or "the previous N days" for a day-count filter. */
  label: string;
  overall: WinLoss;
  byRole: Group[];
  byMapType: Group[];
  heroStats: HeroSummary[];
}

/** One season's win/loss (C5) — a row of `DashboardData.bySeason`. */
/** One Map form row (Trends › Maps) plus what its expanded detail draws. */
export interface MapFormEntry extends MapTrend {
  /** Every game on the map in the filtered range, oldest first, with a 5-game rolling winrate. */
  timeline: GamePoint[];
  /** The map's record per season with games, newest first — account/role-scoped, not date-scoped. */
  bySeason: SeasonBreakdown[];
}

export interface SeasonBreakdown {
  /** Addressable season id, e.g. `S:2026-06-16` — pass to `setFilter({ days: { season: id } })`. */
  id: string;
  label: string;
  games: number;
  wins: number;
  losses: number;
  winrate: number;
  /** Net SR change (C2) summed over the season's games that logged one — same convention as `WinLoss.srNet`. */
  srNet?: number;
  srLogged?: number;
}

/** Everything the dashboard needs for the current filter set. */
export interface DashboardData {
  /** Effective demo display: the sample season is shown (demo opted-in AND no real history). */
  isSample: boolean;
  /**
   * Vantage Pro access (spec #337) — what this snapshot was gated for. Pro-only
   * fields carry neutral (empty-history) values when `full` is false.
   */
  pro: ProAccess;
  /** The user's first-run demo choice; 'unset' drives the first-run prompt. */
  demoPreference: DemoPreference;
  /** Whether the user has any real tracked matches (independent of the demo season). */
  hasRealHistory: boolean;
  generatedAt: number;
  filters: { account: string; role: string; days: number | 'all' | { season: string } };
  options: {
    accounts: string[];
    roles: Role[];
    /** Season filter options, newest first; the current season is always included. */
    seasons: Array<{ id: string; label: string }>;
  };
  greetingName: string;
  overall: WinLoss;
  streak: Streak;
  /** Longest win/loss runs + best/worst single day in the FILTERED range (C7). */
  extremes: StreakStats;
  /** Winrate-derived heuristic estimate (the fallback rank). */
  progression: Progression;
  /**
   * The user's actual calculated rank for the most-recently-played account's
   * most-recently-played anchored role — the "real" rank the sidebar/KPI show.
   * Absent when no rank anchor is set for that account, in which case
   * {@link progression} (the winrate heuristic) is the fallback.
   */
  primaryRank?: {
    account: string;
    role: Role;
    tier: string;
    division: number;
    progressPct: number;
    protected: boolean;
    /**
     * Net anchor→now movement in ladder %-points (positive = climbed, negative =
     * dropped, 0 = no matches since the anchor). Measured over the FULL history
     * for this (account, role), so it is independent of the active date filter.
     * Drives the Overview Rank KPI's ▴/▾/neutral arrow (that surface only).
     */
    movement: number;
  };
  /**
   * Per-account calculated rank for surfaces that show one line per account:
   * account name → its most-recently-played anchored role's rank + protection.
   * Only accounts with a rank anchor appear; carries no movement (the arrow is
   * Overview-KPI-only).
   */
  accountRanks: Record<string, { tier: string; division: number; progressPct: number; protected: boolean }>;
  /**
   * EVERY anchored (account, role)'s calculated rank, for the account-switcher's
   * expanded per-role listing — account name → role → rank + protection. A role
   * absent here has no rank anchor on that account (never started, or still
   * mid-placement — see {@link placements} for that state instead).
   */
  accountRoleRanks: Record<string, Partial<Record<Role, { tier: string; division: number; progressPct: number; protected: boolean }>>>;
  /**
   * Most recent timestamp per account across every role, from the UNFILTERED
   * history (W2) — the account switcher's "last played" ordering, so tonight's
   * account sorts first regardless of the active Role filter. An account with
   * no games (shouldn't happen — every entry here came from real history) is
   * simply absent.
   */
  accountActivity: Record<string, number>;
  /**
   * Rank over time (C1): one {@link RankSeriesPoint} series per anchored
   * (account, role) that has a competitive match in the active FILTERED
   * range, keyed like {@link accountRoleRanks} — `rankKey(account, role)`.
   * A track with an anchor but nothing played in range is simply absent.
   * Oldest first within a series; gaps (placements, pre-reset, no-anchor)
   * are omitted rather than interpolated, exactly as the Matches "Rank at
   * start" column blanks them.
   */
  rankTrend: Record<string, RankSeriesPoint[]>;
  /**
   * Rank adjustments (cheater compensation, manual corrections) to mark on the
   * rank chart, keyed like {@link rankTrend} and only for tracks it has — from
   * that series' first point on. A marker, never a match point.
   */
  rankAdjustmentMarks: Record<string, RankAdjustmentMark[]>;
  /**
   * Open and completed placement runs across every track, so rank surfaces
   * can render `Placements N/10` instead of a rank the player does not have.
   */
  placements: PlacementRunSummary[];
  session: Session | null;
  /** Every past sitting, newest first (S4) — same account scope + gap as `session`, capped like every other list. */
  sessions: SessionSummary[];
  byRole: Group[];
  byAccount: Group[];
  byMap: Group[];
  byMapType: Group[];
  byHero: Group[];
  /** Winrate split by queued party size — Solo / Duo / Trio+ / Unknown (H9). */
  byGroupSize: Group[];
  /** Winrate per teammate in a recorded party, most games first (#355). */
  byPartyMember: Group[];
  /** Winrate split by game length, mode-relative — Short / Typical / Long / Unknown (H9). */
  byDuration: Group[];
  /** Win/loss split by score margin, round-tally modes only (H9). */
  scoreSplits: ScoreSplit & { byMode: Record<string, ScoreSplit> };
  /** Winrate over time, each bucket carrying its own trailing rolling winrate (C6). */
  trend: TrendGroup[];
  /** The winrate-chart momentum strip (C6): trailing window vs. the one before it, over the same filtered games as `trend`. Null below the sample floor. */
  momentum: Momentum | null;
  /** The comparison window immediately before this one (C3); absent for "All time" or when there's nothing addressable before it. */
  previous?: PreviousWindow;
  /** Win/loss per season (C5), newest first, account/role-scoped but not date-scoped — "how did each season go". */
  bySeason: SeasonBreakdown[];
  /** Winrate per local day-part (Morning/Afternoon/Evening/Night). */
  timeOfDay: Group[];
  /** Winrate by game number within a session ('1'..'5', '6+'). */
  sessionPosition: Group[];
  /** Trailing days behind {@link calendar} — resolved from the active filter (O5), not a fixed 35; see `activityWindowDays`. */
  calendar: CalendarDay[];
  /** Map-only ranking that annotates the Overview scatter ("Top priority" callout). */
  focusMaps: FocusItem[];
  /** Every map's recent-half vs earlier-half winrate (Trends › Maps), most-improved first; maps under the split floor are omitted. */
  mapTrends: MapFormEntry[];
  /**
   * How many distinct maps have reached `MAP_MIN_GAMES` in the filtered range
   * (F4) — the honest gate behind Focus's and Overview's empty states, so
   * "no net-losing maps" (a real, worth-celebrating result) is never
   * conflated with "no map has enough games to judge yet" (nothing to
   * celebrate, just too early to tell).
   */
  qualifiedMaps: number;
  /**
   * The Focus screen's cross-dimension "work on these" list: net-losing maps,
   * heroes and roles merged, ranked and capped, with trend + linked-target
   * progress attached. Already net>0-filtered.
   */
  focusItems: FocusEntry[];
  heroStats: HeroSummary[];
  matches: MatchRow[];
  /** The true filtered match count, uncapped — `matches` itself caps at 150 rows (M1). */
  matchesTotal: number;
  /** Saved scrims in the filtered range, newest first (capped like `matches`) — kept out of every stat above. */
  scrims: MatchRow[];
  /** A small slice (≤30) of players met in the filtered range, games desc → lastSeen desc — the command palette's 'Player' items (M5). The Players screen's own full, searchable list is a separate `playerList` read. */
  recentPlayers: PlayerListRow[];
  mental: MentalSummary;
  /** "What it costs you" splits (tilt/comms/toxic/leaver/performance) over the FILTERED range. */
  mentalCosts: MentalCosts;
  /** Per-day tilt rate over the FILTERED range, ascending (the Trends sparkline). */
  tiltTrend: TiltTrendPoint[];
  /** Tilt rate by game number within a sitting — numbered over the UNFILTERED history, aggregating only filtered games (same convention as {@link sessionPosition}). */
  tiltBySession: TiltPositionBucket[];
  /** Tilt rate by local day-part over the FILTERED range — "do I tilt at night?" (S9). */
  tiltByTimeOfDay: TiltBucket[];
  /** Tilt rate in games right after a win vs right after a loss in the same sitting — "do I tilt after a loss?" (S9). */
  tiltAfterResult: { afterWin: TiltBucket; afterLoss: TiltBucket };
  /** Tilt rate by map, top 3 by rate, 3+ games — "which maps tilt me?" (S9). */
  tiltByMap: TiltBucket[];
  /**
   * Tilt rate on a sitting's first game, split by whichever pre-session
   * check-in preceded it (S10 phase 2) — "does queuing tilted actually cost
   * me?" Bucket key is a {@link CheckInMood} or `'none'`. Numbered over the
   * UNFILTERED history, aggregating only filtered sittings (same convention
   * as {@link tiltBySession}).
   */
  tiltByCheckIn: TiltBucket[];
  /**
   * Tilt rate by the check-in's optional sleep answer (issue #321), over every
   * game of the sittings a check-in preceded — keys 'good' | 'ok' | 'poor'.
   * Empty when no check-in carried a sleep answer.
   */
  tiltBySleep: TiltBucket[];
  /** Same as {@link tiltBySleep}, by the energy answer — keys 'sharp' | 'ok' | 'foggy'. */
  tiltByEnergy: TiltBucket[];
  /**
   * The practice layer of Mental and Review (issue #321): whether practice
   * mode is on, target execution, per-sitting execution, the soft-factor
   * table, the weakest days and the newest fully reviewed sitting. On demo
   * data it reads a deterministic sample overlay, never the real check-in store.
   */
  practice: PracticeSummary;
  /**
   * Every stored pre-session check-in, oldest first — ALWAYS unfiltered (a
   * mood log, not Overwatch data). The idle Live screen and Overview head
   * read the most recent one to decide whether a fresh prompt is due.
   */
  checkIns: SessionCheckIn[];
  /** Self-rated performance rollups over the FILTERED range (issue #44 analytics). */
  performance: PerformanceStats;
  targets: TargetSummary[];
  /** Ungraded tracked games, newest first — ALWAYS unfiltered (the inbox source). */
  reviewInbox: MatchRow[];
  /** Total ungraded count (the Review subtitle) — unfiltered and uncapped. */
  pendingReviews: number;
  /** Of `pendingReviews`, how many landed in the last 7 days — the sidebar
   *  badge (R1). The lifetime total only ever grows for an active player, so
   *  it stopped meaning "things to do tonight"; this is the number that does. */
  pendingReviewsRecent: number;
  /**
   * Played competitive matches GEP delivered without a win/loss, waiting for the
   * user to set a result in Review (the "Needs result" section). Held in a
   * separate store, so these never touch history/analytics/rank/Notion until
   * resolved. Always unfiltered; empty when none are pending.
   */
  pendingMatches: PendingMatch[];
  /** The queue remembered for the current session (see `setQueueSession`); absent when none is in effect. */
  queueSession?: Queue;
  /**
   * The effective editable master data (heroes/maps/seasons) — bundled defaults
   * ⊕ the user's overrides. Rides on the dashboard payload so renderer views
   * (log-match typeahead, match-detail dropdown, overview scatter) read the
   * live catalog from `ctx.data.masterData` instead of static imports.
   */
  masterData: MasterData;
  /** The effective break-reminder settings, so views render synchronously. */
  breakReminder: BreakReminderSettings;
  /** Effective staleness thresholds for the active-target rotation cue, so the Targets view renders synchronously. */
  staleness: StalenessSettings;
  /** Readiness / training-load verdict — computed over the UNFILTERED history (fatigue is per-person). */
  readiness: ReadinessSummary;
  /** The effective readiness feature settings, so views render synchronously. */
  readinessSettings: ReadinessSettings;
  /** The effective "Current session" gap threshold, so the Settings editor renders synchronously. */
  sessionSettings: SessionSettings;
  /** Effective coaching settings (practice focus, check-in questions, break detection), so views render synchronously. */
  coachingSettings: CoachingSettings;
  /**
   * The Stats / Training session mode in effect now (issue #342) — `mode` is
   * already the effective one (Training may have lapsed by the opt-in
   * auto-reset); `since` is when the player last switched it.
   */
  sessionMode: SessionModeState;
  /** Effective measured-grade settings (partial-credit margin), so the Settings editor renders synchronously. */
  gradingSettings: GradingSettings;
  /** Unfiltered history size — lets empty states offer "Show all time". */
  totalGamesAllTime: number;
  /**
   * The trailing gap-based sitting's debrief (S3, unfiltered — same account
   * scope as {@link session}); absent when there are no games at all. The
   * Overview only renders it once `closed` is true — a still-open sitting is
   * already covered by the sidebar's live "Current session" card.
   */
  recap?: SessionDebrief;
}

/** Hero drill-down payload. */
export interface HeroDetail {
  hero: string;
  overall: WinLoss;
  byMap: Group[];
  recent: Array<{ matchId: string; map: string; role: Role; result: Result; account: string; timestamp: number }>;
  stats: HeroSummary | null;
}
