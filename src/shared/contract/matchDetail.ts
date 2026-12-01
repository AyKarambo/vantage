/**
 * Match drill-down DTOs of the IPC contract: scoreboard rows, prior-encounter
 * history and the full match-detail payload. Electron-free so main, preload
 * and the renderer bundle can all share it.
 */
import type { Role, Result, HeroStat, MatchParty } from '../../core/model';

/** The player's own per-10 averages on a hero — the "usual" comparison baseline for the match-detail per-hero card (H8). */
export type UsualPer10 = Pick<HeroStat, 'eliminations' | 'deaths' | 'assists' | 'damage' | 'healing' | 'mitigation'>;

/**
 * One per-hero row on the match-detail page, with the player's own baseline
 * attached (H8) — `usual` is the trailing-games average on this hero (same
 * account) before this match, or `null` under the qualifying-games floor
 * (see `core/matchDetail`'s `USUAL_MIN_GAMES`), so a fresh or rarely-played
 * hero never gets a fabricated comparison.
 */
export interface MatchDetailHeroStat extends HeroStat {
  usual: UsualPer10 | null;
}
import type { RankPosition } from '../../core/rank/types';
import type { MatchMental, MatchReview, TargetGrade } from '../../core/analytics';

/**
 * One scoreboard row of the match detail page. Only end-of-match-screen data
 * the GEP roster actually reported — every stat is optional because feed
 * coverage varies (guardrail #1: never fabricate hidden info).
 */
export interface ScoreboardEntry {
  /** BattleTag or display name, exactly as GEP reported it. */
  name: string;
  hero?: string;
  role?: Role;
  /** GEP-reported team index; absent when the feed doesn't report teams. */
  team?: number;
  /** The tracked player's row(s) — tinted in the scoreboard. */
  isLocal: boolean;
  eliminations?: number;
  deaths?: number;
  assists?: number;
  damage?: number;
  healing?: number;
  mitigation?: number;
  /** Not exposed by GEP today — the column is hidden when absent everywhere. */
  perks?: string[];
}

/** A player from this match the user has encountered before (local index). */
export interface PlayerEncounter {
  name: string;
  /** Prior shared matches, excluding this one. */
  encounters: number;
  /** ms epoch of the most recent prior encounter. */
  lastSeen: number;
  /** The tracked player's results across those shared matches. */
  results?: { wins: number; losses: number };
  /**
   * W/L over prior matches where they were on YOUR team. Only games whose feed
   * reported a team for both rows count, so this plus {@link enemyTeam} need not
   * add up to {@link encounters} — see {@link relationKnown}.
   */
  sameTeam: { wins: number; losses: number };
  /** W/L over prior matches where they were on the ENEMY team. */
  enemyTeam: { wins: number; losses: number };
  /**
   * How many prior shared matches had a KNOWN team relation. Zero means the feed
   * never reported both teams for this player, so the splits are empty because
   * nothing is known — not because the record is 0W-0L. The UI must render `—`
   * rather than zeroes in that case (guardrail 1: blanks, never inferences).
   */
  relationKnown: number;
  /**
   * The hero played most often across prior shared matches, with how many of
   * them, when any game recorded one (S7). Ties break toward whichever hero
   * `Map` iteration meets first — not itself meaningful, since a tie means
   * neither hero actually leads.
   */
  topHero?: { hero: string; games: number };
  /** The hero from the most recent prior shared game, when known (S7). */
  lastHero?: string;
  /**
   * Whether they're on the tracked player's team in THIS match — a different
   * question from {@link sameTeam}/{@link enemyTeam} above, which are the
   * aggregate historical W/L splits. `undefined` when either row's team
   * wasn't reported (S7).
   */
  withYou?: boolean;
}

/**
 * The rank you were sitting at going INTO a shared match, for the player table.
 *
 * `'stored'`  — the match's own `rankAtStart` snapshot: what you actually saw at
 *               the time, and it keeps saying that even after an older match's
 *               ±% is corrected.
 * `'derived'` — reconstructed at read time from the track's rank anchor. An
 *               ESTIMATE: a match with no logged ±% contributes 0, and a later
 *               re-anchor rewrites it. Shown flagged, never as fact. It collapses
 *               the engine's 'calculated' (forward replay) and 'reconstructed'
 *               (backward walk) — see `core/rank/entering`.
 *
 * Every remaining note carries NO tier/division/progressPct: the cell is BLANK
 * and the note is the reason. There is deliberately no winrate-estimate fallback
 * (unlike {@link MatchDetail.competitive}) — a guess in a rank column is worse
 * than a blank.
 *
 * `progressPct` is 0–100 within the division and passes through verbatim; it can
 * be NEGATIVE (a rank-protection carry), exactly as the Matches list's stored
 * "Rank at start" field already renders it. Protection itself is deliberately
 * NOT represented: the backward walk cannot recover it, so no surface built on
 * this DTO can draw the shield.
 */
export interface SharedMatchRank {
  note: 'stored' | 'derived' | 'placements' | 'pre-reset' | 'no-anchor' | 'stale-anchor';
  tier?: string;
  division?: number;
  progressPct?: number;
}

/** One stored match the tracked player shared with a specific other player. */
export interface PlayerSharedMatch {
  matchId: string;
  timestamp: number;
  map: string;
  mapType: string;
  /** The tracked player's result that match. */
  result: Result;
  /** true = they were on your team; false = enemy; absent = teams unreported. */
  sameTeam?: boolean;
  /** The hero they played (their roster `heroName`), when reported. */
  hero?: string;
  /**
   * The role they played — GEP's own `heroRole` first, the hero table second,
   * exactly as the match-detail scoreboard derives it. Absent when the feed
   * reported neither and the hero is unknown; never guessed.
   */
  theirRole?: Role;
  /** Which of your accounts played it. */
  account: string;
  /**
   * Which role YOU queued. Rank is tracked per (account × role) — see
   * `core/rank/types` rankKey — so the account alone cannot name the ladder
   * track {@link PlayerSharedMatch.rank} belongs to.
   */
  role: Role;
  /**
   * The heroes YOU played, already spawn-only-filtered and hero-swap-merged
   * (`GameRecord.heroes`). Empty on a record with no hero data.
   *
   * Note the asymmetry with {@link PlayerSharedMatch.hero}, which is singular:
   * the aggregator banks per-hero segments only for the tracked player, and
   * overwrites the roster slot for everyone else on every tick. So your own
   * swaps are known and theirs never were — that data was never captured and
   * cannot be backfilled.
   */
  heroes: string[];
  /**
   * Your entering rank, or the reason there isn't one. ABSENT on a
   * non-competitive row, which is not the same as a blank cell.
   */
  rank?: SharedMatchRank;
}

/**
 * Every stored match the tracked player shared with one other player, plus a W/L
 * summary. Local, GEP-only, never exported (guardrail #5) — derived at query time
 * from the rosters stored on match history, keyed by normalized name.
 */
export interface PlayerMatchHistory {
  /** Best display name (prefers the #-tagged battleTag). */
  name: string;
  /** Number of shared matches. */
  encounters: number;
  /** ms epoch of the most recent shared match. */
  lastSeen: number;
  /** The tracked player's decided W/L across all shared matches. */
  results: { wins: number; losses: number };
  /** W/L split for matches where they were on your team (team relation known). */
  sameTeam: { wins: number; losses: number };
  /** W/L split for matches where they were on the enemy team (team relation known). */
  enemyTeam: { wins: number; losses: number };
  /**
   * Their top 3 heroes by game count (M6), ties broken by recency — "who they
   * are" at a glance, without scanning the whole match table. Empty when no
   * shared match ever reported their hero.
   */
  theirHeroes: Array<{ hero: string; games: number }>;
  /** Their last 10 shared-match results (decided or not), newest first (M6). */
  form: Result[];
  /**
   * Every DISTINCT full `#`-tagged BattleTag seen under this identity (M6) —
   * length > 1 means the name-before-`#` merge folded more than one real
   * person into this page (`Nova#1111` and `Nova#2222` both display as
   * "Nova"). Length 0 or 1 is the common case and carries no warning.
   */
  tags: string[];
  /** The shared matches, newest first. */
  matches: PlayerSharedMatch[];
}

/**
 * Your record with and against ONE other player, without the per-match list —
 * the lean shape the live-match screen asks for a whole roster at once.
 *
 * A live board renders "3W–1L with · 0W–2L vs" per player; shipping every shared
 * match for nine of them just to draw two counters would be most of the payload.
 * Clicking a name still opens the full {@link PlayerMatchHistory}.
 */
export interface PlayerRecord {
  /** Normalized identity (the part before `#`, lowercased) this was keyed on. */
  key: string;
  /** Best display name (prefers the #-tagged battleTag). */
  name: string;
  /** Number of shared matches, decided or not. */
  encounters: number;
  /** ms epoch of the most recent shared match. */
  lastSeen: number;
  /** W/L for matches where they were on YOUR team (team relation known). */
  sameTeam: { wins: number; losses: number };
  /** W/L for matches where they were on the ENEMY team (team relation known). */
  enemyTeam: { wins: number; losses: number };
  /** The hero played most often across shared matches, with how many of them, when any game recorded one (S7). */
  topHero?: { hero: string; games: number };
  /** The hero from the most recent shared game, when known (S7). */
  lastHero?: string;
}

/** Full match drill-down payload. Optional sections degrade per data tier. */
export interface MatchDetail {
  matchId: string;
  timestamp: number;
  account: string;
  role: Role;
  map: string;
  mapType: string;
  result: Result;
  gameType: string;
  /** 'manual' = hand-logged; 'gep' = auto-tracked. Both are editable; a hand-edited
   *  GEP match keeps `source:'gep'` and gains {@link factsEditedAt}. */
  source: 'manual' | 'gep';
  /**
   * Epoch ms of the last hand-correction to an auto-tracked match's game facts,
   * if any — drives the subtle "edited" marker. Only ever set on `source:'gep'`.
   */
  factsEditedAt?: number;
  /** Logged skill-rating change for this competitive match, in %-points. */
  srDelta?: number;
  /**
   * The rank held going INTO this match — a stored snapshot, present only when
   * the match records a ±%. See `GameRecord.rankAtStart` for why it is stored
   * rather than derived.
   */
  rankAtStart?: RankPosition;
  /** Match-clock length in minutes (may be fractional; shown as mm:ss) — the header's "Duration", not a per-10 divisor. */
  durationMinutes?: number;
  /**
   * Minutes the player could actually fight — the per-10 divisor behind the
   * per-hero panel (see `core/playedTime`). Absent when nothing usable is
   * recorded (per-10 stats then show a dash).
   */
  playedMinutes?: number;
  /**
   * Where `playedMinutes` came from: measured from the GEP rounds, estimated
   * from the wall clock of an older capture, or a hand-logged duration taken
   * as typed. Lets the panel flag an estimate.
   */
  playedSource?: 'measured' | 'estimated' | 'reported';
  /** True when `playedMinutes` is a hand correction from the match editor. */
  playedMinutesEdited?: boolean;
  /**
   * True when Vantage only caught the match mid-way (GEP attached late): the
   * duration and played time are short. The header asks for the scoreboard time.
   */
  joinedLate?: boolean;
  /** Self-rated performance for this match, 0-100, if the player rated it. */
  performance?: number;
  /** Played as a Training match (issue #342): the performance indicator is the target execution score. Absent = Stats. */
  sessionMode?: 'training';
  /** Round score, e.g. "2–1" (v2 capture); absent on older records. */
  finalScore?: string;
  heroes: string[];
  /** The recorded party (who you queued with), when one is — absent means none recorded. `members: []` is an explicit Solo. */
  party?: MatchParty;
  /** Effective party size: recorded party + you, else the raw GEP count; absent when neither is known. */
  groupSize?: number;
  /**
   * Own-team players other than you, from the stored roster — the choices the party
   * picker offers. Absent without a roster or when you were alone on your team.
   */
  teammates?: string[];
  /**
   * Local player's per-hero lines, merged per hero; [] when GEP gave no
   * per-hero data. `minutes`, when present, are already on the played-time
   * basis of `playedMinutes` (rescaled for older wall-clock captures).
   */
  perHero: MatchDetailHeroStat[];
  mental?: MatchMental;
  /**
   * The saved Review-screen data (target grades + mental flags) for this match,
   * if it has been graded — lets the match-detail editor pre-fill and re-save.
   */
  review?: MatchReview;
  /**
   * Auto-graded measured (⚡) targets for this match — the calculated grade +
   * per-10/ratio value, or `'no-stat'` when the match can't measure it. Only the
   * currently-active measured targets; keyed by target id. Lets the Grades card
   * show calculated grades (mode-aware) next to the stored self-ratings.
   */
  measuredGrades?: Record<string, { grade: TargetGrade; value: number } | 'no-stat'>;
  /** Grouped by `team` in the renderer; absent → local-row-only fallback. */
  scoreboard?: ScoreboardEntry[];
  /** Each round's own scoreboard, in round order. Absent on matches recorded before per-round capture, or with a single round. */
  roundScoreboards?: ScoreboardEntry[][];
  /**
   * Competitive progress. 'calculated' = forward-replayed from the user's rank
   * anchor + logged SR deltas for a match at/after the anchor; 'reconstructed' =
   * the same anchor walked backward for a match older than it (best-effort);
   * 'estimate' = the winrate heuristic fallback when no anchor exists; 'reported'
   * is reserved for a future GEP upgrade; 'pre-reset' = the match predates a
   * competitive ladder reset, so no rank is computed for it — the card says so
   * rather than inventing one. `tier`/`division`/`progressPct` are absent for
   * this note (only `delta`, the match's own logged SR change, may be present).
   * `progressPct` is 0–100 within the division, except it can go negative while
   * `protected` is true — the rank-protection buffer's carry (calculated), matching the
   * live client's own negative display. `delta` is signed %-points.
   * `protected` describes the rank-protection state (calculated).
   */
  competitive?: {
    note: 'estimate' | 'reported' | 'calculated' | 'reconstructed' | 'pre-reset';
    tier?: string;
    division?: number;
    progressPct?: number;
    delta?: number;
    protected?: boolean;
  };
  /** Players seen in prior matches; [] when no roster data exists. */
  playerHistory: PlayerEncounter[];
}
