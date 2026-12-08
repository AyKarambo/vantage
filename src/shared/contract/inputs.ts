/**
 * Manual-entry inputs of the IPC contract: everything the player authors by
 * hand (logged matches, improvement targets, reviews) that crosses the bridge
 * inbound. Electron-free so main, preload and the renderer bundle can all
 * share it.
 */
import type { Role, Result } from '../../core/model';
import type { MatchMental, TargetGrade } from '../../core/analytics';
import type { TargetMode } from '../../core/targets';
import type { DashboardFilters } from './dashboard';

/**
 * The party the player queued with, as authored by hand (Review, Log Match, match
 * edit). `{ members }` records those players (`members: []` = explicit Solo);
 * `null` clears the recorded party so the match falls back to the raw GEP count.
 * As a field on an input, omitted/`undefined` leaves the stored party unchanged.
 * The receiver stamps `source: 'manual'` and normalizes the names.
 */
export type PartyInput = { members: string[] } | null;

/** A manually-logged match, captured in the Log Match card. */
export interface ManualMatchInput {
  result: Result;
  role: Role;
  map: string;
  /** Legacy single hero. Superseded by {@link heroes}; still accepted. */
  hero?: string;
  /** Heroes played this match (the card allows several). Takes precedence over {@link hero}. */
  heroes?: string[];
  gameType: string;
  /** Manual after-game flags (tilt / comms / leaver-team / etc.), if any. */
  mental?: MatchMental;
  /** Which account this was played on; falls back to the first configured account. */
  account?: string;
  /** Signed skill-rating % for this competitive match (e.g. +22, -19). */
  srDelta?: number;
  /** Self-rated performance for this match, 0-100, if the player rated it. */
  performance?: number;
  /** Optional target grades captured inline while logging. */
  grades?: Record<string, TargetGrade>;
  /**
   * When the match actually ended (epoch ms) — set when backfilling a game
   * logged after the fact. Omitted = "just now". Clamped to the past by the
   * receiver so a skewed clock can never produce future-stamped history.
   */
  playedAt?: number;
  /**
   * The self-rated targets the player chose to work on this game (#321). `[]`
   * = "Nothing specific" deliberately chosen; absent = not asked.
   */
  focusTargetIds?: string[];
  /**
   * The player's own break mark for the gap before this game: `true` = marked
   * a break, `false` = removed an auto-detected one; absent = follow break
   * detection.
   */
  breakBefore?: boolean;
  /** Who the player queued with; omitted/`null` records no party (GEP count, or Unknown). */
  party?: PartyInput;
}

/**
 * An edit to a stored match's manual layer, from the Matches drill-down. Only
 * provided fields change. The game-derived facts (result/role/map/hero/gameType)
 * are honoured for hand-logged matches and ignored for auto-tracked ones (their
 * facts stay locked); mental / srDelta / grades apply to any match.
 */
export interface MatchEditInput {
  matchId: string;
  result?: Result;
  role?: Role;
  map?: string;
  /** Single hero; '' clears the hero list. Hand-logged only. */
  hero?: string;
  gameType?: string;
  /** Replacement hero list. Takes precedence over {@link hero}; `[]` clears. Hand-logged only. */
  heroes?: string[];
  mental?: MatchMental;
  /**
   * New SR %, or `null` to clear it; `undefined` leaves it unchanged.
   *
   * This is the ONLY way a match records rank movement. The editor's "Set
   * current rank" mode is an input aid, not a second representation: it asks
   * `rankEntryPreview` to translate the entered rank into this number and fills
   * the field with it, so what arrives here is a plain delta either way.
   */
  srDelta?: number | null;
  /** New performance rating (0-100), or `null` to clear it; `undefined` leaves it unchanged. */
  performance?: number | null;
  grades?: Record<string, TargetGrade>;
  /**
   * Correct when this match actually ended (epoch ms) — honoured for a
   * hand-logged match only; a GEP capture's timestamp is locked like its other
   * facts stay locked on an auto-tracked match. Clamped to the past by the
   * receiver. There is no "clear" — every match keeps SOME timestamp.
   */
  playedAt?: number;
  /**
   * Corrected played time in minutes — the per-10 divisor — or `null` to drop a
   * correction and use the recorded time again; `undefined` leaves it unchanged.
   * Applies to any match.
   */
  playedMinutes?: number | null;
  /** New party, or `null` to clear it; `undefined` leaves it unchanged. Applies to any match. */
  party?: PartyInput;
  /**
   * Move this one match to another account (a label, as `listAccounts` gives it);
   * `undefined` or '' leaves it. A game fact like role — it re-keys the match's
   * rank track. Applies to any match.
   */
  account?: string;
}

/** A new improvement target authored in the Targets builder. */
export interface AuthoredTargetInput {
  name: string;
  mode: TargetMode;
  rule: string;
  /** Role/hero/map scope, shared by both modes (D, R9): restrict evaluation to a role, hero(es) and/or map(s). */
  roleScope?: Role;
  heroScope?: string[];
  mapScope?: string[];
}

/** A personal-threshold suggestion request for the Measured builder pane (R7). */
export interface ThresholdSuggestionInput {
  stat: string;
  account: string;
  /** Role/hero/map scope, shared with the target itself (D, R9) — the suggestion should reflect the same games the target will actually grade. */
  roleScope?: Role;
  heroScope?: string[];
  mapScope?: string[];
}

/** An edit to an existing target — lifecycle state and accrued grades are kept. */
export interface TargetEditInput {
  id: string;
  name: string;
  mode: TargetMode;
  rule: string;
  /** Role/hero/map scope, shared by both modes (D, R9); absent clears any previously-saved scope. */
  roleScope?: Role;
  heroScope?: string[];
  mapScope?: string[];
}

/** A Review-screen read (target grades + feel flags) for one tracked match. */
export interface ReviewInput {
  matchId: string;
  grades: Record<string, TargetGrade>;
  flags: MatchMental;
  /** Self-rated performance for this match, 0-100, if the player rated it. */
  performance?: number;
  /**
   * Signed SR % the player set for this competitive match on Review — `null`
   * clears, `undefined` leaves unchanged; GEP can't report this. Mirrors
   * {@link MatchEditInput.srDelta}.
   */
  srDelta?: number | null;
  /**
   * The self-rated targets the player chose to work on this game (#321). `[]`
   * = "Nothing specific" deliberately chosen; absent = not asked.
   */
  focusTargetIds?: string[];
  /**
   * The player's own break mark for the gap before this game: `true` = marked
   * a break, `false` = removed an auto-detected one; absent = follow break
   * detection.
   */
  breakBefore?: boolean;
  /** New party, or `null` to clear it; `undefined` leaves it unchanged. */
  party?: PartyInput;
}

/**
 * A bulk "Ignore all" request: every pending (ungraded) match matching this
 * Role/account scope (Season/day-window is ignored — same exemption
 * `pendingReviewMatches` applies) and the Review-only age cutoff gets an empty
 * review. `minAgeDays` is never part of {@link DashboardFilters} itself — it's
 * a renderer-local preference, passed explicitly wherever it's needed.
 */
export interface IgnorePendingReviewsInput {
  filters: DashboardFilters;
  /** Only ignore matches at least this many days old; 0 = no cutoff. */
  minAgeDays: number;
}
