/** Public surface of the analytics layer; import from 'src/core/analytics', not from its siblings. */

// Vocabulary types
export type {
  HeroStat, MatchMental, CommsTone, TargetGrade, MatchReview, GameRecord,
  WinLoss, Group, FocusItem, FocusDimension, FocusTrend, FocusProgress, FocusEntry, MapTrend,
  HeroSummary, HeroForm, Streak, TrendGroup, Momentum, GamePoint,
} from './types';

// Grouping + win/loss aggregation
export {
  decided, winrateOf, winLoss, groupBy, byMap, byRole, byAccount, byHero, byMode, byGroupSize, byPartyMember, byDuration, scoreSplits, focusBy, trend, dayKey,
  UNKNOWN_MAP, splitUnknownMap, modeGroups,
  weightedWinLoss, weightedGroupBy, heroWeightedGames, rollingWinrate, rollingByGame, windowCompare, bucketStart, srSum,
} from './grouping';
export type { WeightedGame, ScoreSplit } from './grouping';

// Cross-dimension focus ranking (the Focus screen's "work on these" hub)
export { focusEntries, rankFocusAcross, focusTrend, mapTrends, focusGamesFor, heroForm, linkFocusTargets, qualifiedMapCount, MAP_MIN_GAMES } from './focus';
export type { FocusEntriesOptions } from './focus';

// Per-hero stat rollups (per-10 over played time, time-share game credit)
export { heroStats } from './heroStats';
export type { HeroStatsOptions } from './heroStats';

// Self-rated performance rollups (0–100 slider; issue #44)
export { performanceStats } from './performanceStats';
export type { PerformanceStats, PerformanceBucket, PerformanceTrendPoint } from './performanceStats';

// Most-played-heroes ranking (Log Match hero-picker shortlist)
export { mostPlayedHeroes } from './heroSuggestions';

// Session, streak & drill-down reads
export { streak, streakStats, currentSession, calendar, heroDetail, groupByDay, groupBySitting, sessionDebrief, sessionHistory } from './session';
export type { DayGroup, SessionDebrief, SessionSummary, StreakStats } from './session';

// Temporal splits (time of day, session position, fade detection)
export { byTimeOfDay, dayPartAt, bySessionPosition, sessionPositionGroups, sessionFade } from './temporal';
export type { SessionFade, SessionPositionOpts } from './temporal';

// Collapse a match's several target grades into one (floor-of-average)
export { aggregateGrade } from './targetGrade';
