/**
 * The IPC contract between the main process and the dashboard renderer.
 *
 * This is the single source of truth for the shape of everything that crosses
 * the preload bridge — the types plus the channel map. It stays Electron-free
 * so both sides — and the renderer's esbuild bundle — can share it without
 * pulling any main-process code into the renderer.
 *
 * Import from 'shared/contract'; not from its sibling files.
 */

// Core vocabulary re-exported so the renderer never imports core directly
export type { Role, Result, HeroStat } from '../../core/model';
export type { Queue } from '../../core/resolvers/role';
export type {
  WinLoss, Group, FocusItem, FocusDimension, FocusTrend, FocusProgress, FocusEntry,
  HeroSummary, MatchMental, CommsTone, MatchReview, TargetGrade, Streak, StreakStats,
  DayGroup, SessionDebrief, SessionSummary, PerformanceStats, PerformanceBucket, PerformanceTrendPoint,
  TrendGroup, Momentum, ScoreSplit, MapTrend, GamePoint,
} from '../../core/analytics';
export type { MentalSummary } from '../../core/mental';
export type { ProAccess, ProTier, EntitlementSourceKind } from '../../core/entitlement';
export type { Progression } from '../../core/progression';
export type { TargetSummary, TargetMode, OrderedAttempt } from '../../core/targets';
export type { TargetLearningCurve, LearningCurvePoint, LearningPhase } from '../../core/targets';
export type { StalenessSettings } from '../../core/staleness';
export type { BreakReminderSettings } from '../../core/breakReminder';
export type { CheckInMood, SessionCheckIn, CheckInSleep, CheckInEnergy, CheckInInput } from '../../core/checkIn';
export {
  CHECK_IN_MOODS, CHECK_IN_LABELS, CHECK_IN_FRESH_MINUTES,
  CHECK_IN_SLEEP, CHECK_IN_ENERGY, CHECK_IN_SLEEP_LABELS, CHECK_IN_ENERGY_LABELS, normalizeCheckIn,
} from '../../core/checkIn';
export type {
  ReadinessSummary, ReadinessSettings, ReadinessBand, ReadinessRecommendation,
  ReadinessConfidence, ReadinessConfidenceGate, ReadinessSignal, ReadinessLoad, ReadinessTrendPoint,
  ReadinessDriver, ReadinessRegime, ReadinessSubscore, ReadinessSubscores,
} from '../../core/readiness';
export type { DemoPreference } from '../../core/demoPreference';
export type { RankSeriesPoint } from '../../core/rank/series';
export type { SessionSettings } from '../../core/sessionSettings';
export type {
  CoachingSettings, CheckInQuestions, PracticeFocusMode, FocusStickiness, BreakDetection,
} from '../../core/coachingSettings';
export type { GradingSettings } from '../../core/gradingSettings';

// Practice layer (issue #321)
export type {
  PracticeSummary, ExecutionTally, SittingExecution, FactorKey, FactorRow, FactorEntry, FactorHeadline, WeakDay, SittingRecap,
  SessionMode, SessionModeState, TrainingSummary, SessionTraining,
} from '../../core/practice';
export { FACTOR_LEVELS, FACTOR_LABELS } from '../../core/practice';

// Dashboard payloads
export type {
  DashboardFilters, Session, CalendarDay, MatchRow, MatchFlagKey, DashboardData, HeroDetail,
  PendingMatch, PendingChangedPayload, MentalCosts, RatedSide, TiltBucket, TiltPositionBucket, TiltTrendPoint, WinrateSide, PreviousWindow, SeasonBreakdown, MapFormEntry,
} from './dashboard';

// Editable master data (heroes/maps/seasons)
export type {
  HeroRole, HeroEntry, MapEntry, SeasonEntry, MasterData, HeroChange, MapChange, UpdatePreview,
  AcceptedUpdate, MapMode,
} from './masterData';

// Match drill-down payloads
export type { ScoreboardEntry, PlayerEncounter, PlayerSharedMatch, SharedMatchRank, PlayerMatchHistory, PlayerRecord, MatchDetail, UsualPer10, MatchDetailHeroStat } from './matchDetail';
// Players screen (the filter-scoped player directory).
export type { PlayerSortKey, PlayerListRow, PlayerListQuery, PlayerList, PlayerRelation, FriendEntry, FriendInput } from './players';
export type { LiveMatchPayload, LiveKillEntry } from './liveMatch';

// Notion export/import payloads
export type {
  ExportResult, ImportResult, NotionDatabaseSummary, NotionPageSummary, NotionStatus, SyncProgress,
  SubjectiveColumnStatus, SubjectiveColumnDiag, CleanupDuplicatesResult, SchemaProvisionStatus,
} from './notion';

// Manual-entry inputs
export type {
  ManualMatchInput, MatchEditInput, AuthoredTargetInput, TargetEditInput, ReviewInput,
  IgnorePendingReviewsInput, ThresholdSuggestionInput, PartyInput,
} from './inputs';

// Accounts + rank
export type {
  AccountSummary, AccountInput, GameLoggedPayload, RankAnchorInput, RankSummary,
  RankEntryPreviewInput, RankEntryPreview, RankAdjustmentInput, RankAdjustmentResult,
} from './accounts';
export type { RankAdjustment, RankAdjustmentReason } from '../../core/rank/types';
export type { RankAdjustmentMark } from '../../core/rank/adjustments';
export type { AccountKind } from '../../core/accountsManage';

// Placement runs
export type {
  PlacementRunSummary, PredictedRank, PlacementStartInput, PlacementPredictionInput,
  PlacementCompleteInput, PlacementTrackInput, PlacementOffer, PlacementDeclineInput,
} from './placements';

// Local file import (Settings → Data)
export type { ImportFileResult, ExportBackupResult } from './importFile';

// Logging payloads (release debug log + in-app viewer)
export type { LogEntry, LogLevel, RendererErrorInput, LogExportResult } from './logging';

// Live connection/data-flow status
export type { GepHealthState, GepStatusPayload } from './gepStatus';
export type { DevModeAuthOutcome, DevModeAuthStatusPayload } from './devModeAuth';

// App-behavior settings + metadata (Settings screen)
export type { AppInfo, AppUiSettings, DataLocation, DataLocationResult } from './appSettings';
export type { ProAction, ProActionResult, DevToolsState } from './pro';

// The API surface and its channel maps
export type { OwStatsApi } from './api';
export { IPC_CHANNELS, WINDOW_CHANNELS, EVENT_CHANNELS } from './api';
