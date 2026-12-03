/**
 * The in-progress match, pushed to the renderer while one is running.
 * Electron-free so main, preload and the renderer bundle can all share it.
 *
 * Everything here is TAB-screen data the game itself displayed (guardrail #1) —
 * never memory, never hidden information.
 *
 * ## There is no live score
 *
 * Overwatch's GEP feed exposes no objective score: the documented `match_info`
 * info-updates are exactly `map`, `pseudo_match_id`, `match_outcome`,
 * `round_outcome` and `match_id`, and `round_outcome` is documented "Only works
 * for Stadium mode". So this payload carries DEATHS per team, summed off the
 * roster, named for what they are. The UI must never present them as the match
 * score.
 */
import type { ScoreboardEntry } from './matchDetail';

/** One entry from the live kill feed. */
export interface LiveKillEntry {
  /** ms epoch this was observed. */
  at: number;
  attacker?: string;
  victim?: string;
  attackerHero?: string;
  victimHero?: string;
  /** True when the attacker was on your team; absent when the feed didn't say. */
  attackerFriendly?: boolean;
  /** A revive rather than a kill — nobody died. */
  revive?: boolean;
  /**
   * The victim was a hero's DEPLOYABLE (turret, pylon, trap), not a player.
   * Overwatch reports destroying one as an ordinary kill event. Shown in the
   * feed — it did happen — but marked so it reads as a destroy, not a kill.
   */
  deployable?: { hero: string; label: string };
}

/** One round's own board — see {@link LiveMatchPayload.rounds}. */
export interface LiveRoundStats {
  /** The round's number in the match (1-based). */
  number: number;
  roster: ScoreboardEntry[];
  totals: LiveTotals;
}

/** Per-side sums off the roster — see {@link LiveMatchPayload.totals}. */
export interface LiveTotals {
  yours: { damage: number; healing: number; deaths: number };
  theirs: { damage: number; healing: number; deaths: number };
  known: boolean;
  deathsKnown: boolean;
}

export interface LiveMatchPayload {
  /** Whether a match is in progress right now. */
  live: boolean;
  /** ms epoch the current match started — or, when `joinedMidMatch`, when Vantage joined it. */
  startedAt?: number;
  /**
   * The match was already running when the feed attached (the app restarted
   * mid-match), so the real start time is unknown and `startedAt` is when
   * tracking began.
   */
  joinedMidMatch?: boolean;
  /**
   * The match clock, Overwatch-style: it runs only inside rounds — stopped
   * through hero select and each round change until the doors open. The
   * renderer adds `now - runningSince` to `bankedMs` once `now` has reached
   * `runningSince` — in a round change that is the fallback start, so it can
   * lie ahead. Present while live.
   */
  clock?: {
    phase: 'hero-select' | 'round' | 'between-rounds';
    bankedMs: number;
    runningSince?: number;
  };
  /** ms epoch the last match ended — the idle screen's "just finished" note. */
  endedAt?: number;
  /** Canonical map name, once the feed reports one. */
  map?: string;
  /** Raw GEP game type (e.g. 'competitive'), for the "not a ranked game" note. */
  gameType?: string;
  /** Scoreboard rows — the same shape the stored match detail renders. */
  roster: ScoreboardEntry[];
  /**
   * Damage, healing and deaths summed per side — "who is out-damaging whom" and
   * "who is losing more players" at a glance. NOT the objective score — Overwatch's
   * feed reports none.
   *
   * From the ROSTER, not the kill feed, so these survive the kill feed being
   * switched off: they are TAB-screen numbers the game itself is showing, and
   * `deaths` is by construction the sum of the D column. Only players have a
   * death count, so a destroyed deployable or a revive can never inflate it.
   * `known` is false when the feed didn't report enough teams to have a "your
   * side" at all, in which case the UI shows nothing rather than a pair of totals
   * with nothing to compare them to. `deathsKnown` additionally requires each side
   * to have reported at least one `deaths` value, so an unreported side is never
   * shown as a confident 0.
   */
  totals: LiveTotals;
  /**
   * The same scoreboard and totals for each round on its own, in order
   * (Overwatch's TAB numbers run for the whole match). The last is the current
   * round — between rounds still the one that just ended. Empty until a round
   * start has been seen — a match joined mid-round can't say what happened
   * earlier in it. Always sent; the renderer offers whole match or any round,
   * and the `liveRoundStats` setting picks whether it opens on the current one.
   */
  rounds: LiveRoundStats[];
  /** Recent kill-feed entries, newest first. Empty when the user turned it off. */
  feed: LiveKillEntry[];
  /**
   * Whether the feed reported team numbers. When false the roster can't be split
   * into your side and theirs, so "with"/"vs" is unknowable and the UI says so
   * instead of guessing.
   */
  teamsKnown: boolean;
}
