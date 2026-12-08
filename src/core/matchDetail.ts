import type { GameRecord } from './analytics';
import { heroRoleOfTrack, type RosterPlayer, type Role } from './model';
import type { MatchDetail, MatchDetailHeroStat, ScoreboardEntry, UsualPer10 } from '../shared/contract';
import { DEFAULT_MASTER_DATA, makeMapMode, type MapModeResolver } from './masterData';
import { progression } from './progression';
import { classifyGameType } from './matchFilter';
import { sourceOf } from './source';
import { rankAfterMatch, rankKey, type RankAnchorMap } from './rank';
import { resolveRole } from './resolvers/role';
import { roleOfHero } from './heroes';
import { playerHistory } from './playerIndex';
import { mergeHeroStats } from './perHero';
import { heroCredits, heroPlayedMinutes, playedTimeOf } from './playedTime';
import { heroStats } from './analytics';
import { effectiveGroupSize, ownTeammates } from './party';
import { measuredGradesForMatch, type AuthoredTarget } from './targets';

/**
 * "Usual" baseline window (H8) — the trailing games on a hero (same account)
 * the match-detail per-hero card compares this match against. Capped so a
 * long-tenured main doesn't drag in years-old play; floored so a fresh or
 * rarely-played hero never gets a fabricated comparison.
 */
const USUAL_WINDOW_GAMES = 30;
const USUAL_MIN_GAMES = 5;

/**
 * The player's own per-10 usual on `hero`: the trailing {@link USUAL_WINDOW_GAMES}
 * games on it (same account), STRICTLY BEFORE `beforeTs` so a match never
 * leaks into its own comparison — `null` under {@link USUAL_MIN_GAMES}.
 * Reuses `heroStats`' own per-10/played-time machinery over that windowed set,
 * the same numbers the Heroes table and readiness's baselines are built from.
 */
function usualForHero(
  all: GameRecord[],
  account: string,
  hero: string,
  beforeTs: number,
  mapModeOf: MapModeResolver,
): UsualPer10 | null {
  const priorOnHero = all
    .filter((g) => g.account === account && g.timestamp < beforeTs && g.heroes.includes(hero))
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, USUAL_WINDOW_GAMES);
  if (priorOnHero.length < USUAL_MIN_GAMES) return null;
  return heroStats(priorOnHero, { mapModeOf }).find((s) => s.hero === hero)?.per10 ?? null;
}

/**
 * Full drill-down payload for one match. Pure and I/O-free, mirroring the
 * `heroDetail` pipeline. Every section that depends on data GEP may not have
 * delivered is optional/empty — the page degrades section-by-section, and a
 * minimal legacy record still yields a complete header.
 *
 * `all` is the full (unfiltered) history: the lookup must succeed even when
 * the dashboard filters have moved on, and the player index spans everything.
 * `competitiveContext` is the filter-scoped set the progression estimate is
 * computed from (defaults to `all`).
 *
 * `activeMeasured` are the currently-active measured (⚡) targets; when passed,
 * the payload carries their calculated grades for this match (`measuredGrades`)
 * so the Grades card can show them mode-aware. `margin` is the user's
 * partial-credit margin (defaults to the shared constant when omitted).
 * `resetBefore`, when given, is the instant (epoch ms) of a competitive rank
 * reset — a match strictly before it gets the honest `'pre-reset'` competitive
 * note instead of a reconstructed (and possibly fabricated) rank.
 */
export function matchDetail(
  all: GameRecord[],
  matchId: string,
  competitiveContext: GameRecord[] = all,
  anchors: RankAnchorMap = {},
  mapModeOf: MapModeResolver = makeMapMode(DEFAULT_MASTER_DATA.maps),
  activeMeasured: AuthoredTarget[] = [],
  margin?: number,
  resetBefore?: number,
  suppressed?: ReadonlySet<string>,
): MatchDetail | null {
  const game = all.find((g) => g.matchId === matchId);
  if (!game) return null;

  // Played time is the per-10 divisor (see ./playedTime). The per-hero rows
  // are emitted with their minutes already on that basis — a no-op on measured
  // records, a rescale of wall-clock swap minutes on older ones — so the
  // renderer only divides and formats.
  const played = playedTimeOf(game, mapModeOf);
  const groupSize = effectiveGroupSize(game);
  const teammates = ownTeammates(game.roster);
  const perHero: MatchDetailHeroStat[] = heroCredits(game).map(({ stats, share }) => {
    const usual = usualForHero(all, game.account, stats.hero, game.timestamp, mapModeOf);
    if (stats.minutes == null) return { ...stats, usual }; // no timed swaps → the panel equal-splits the played time
    const minutes = heroPlayedMinutes(share, played);
    return { ...stats, ...(minutes != null && minutes > 0 ? { minutes } : {}), usual };
  });

  return {
    matchId: game.matchId,
    timestamp: game.timestamp,
    account: game.account,
    role: game.role,
    map: game.map,
    mapType: mapModeOf(game.map),
    result: game.result,
    gameType: game.gameType,
    source: sourceOf(game),
    factsEditedAt: game.factsEditedAt,
    srDelta: game.srDelta,
    rankAtStart: game.rankAtStart,
    durationMinutes: game.durationMinutes,
    ...(played ? { playedMinutes: played.minutes, playedSource: played.source } : {}),
    ...(game.playedMinutesOverride != null ? { playedMinutesEdited: true } : {}),
    ...(game.joinedLate ? { joinedLate: true } : {}),
    performance: game.performance,
    ...(game.sessionMode ? { sessionMode: game.sessionMode } : {}),
    finalScore: game.finalScore,
    heroes: game.heroes,
    ...(game.party ? { party: game.party } : {}),
    groupSize,
    ...(teammates.length ? { teammates } : {}),
    perHero,
    mental: game.mental,
    review: game.review,
    measuredGrades: activeMeasured.length ? measuredGradesForMatch(game, activeMeasured, margin) : undefined,
    scoreboard: scoreboardOf(game),
    ...(game.roundRosters ? { roundScoreboards: game.roundRosters.map((r) => orderScoreboard(r.map((p) => rosterEntry(p, game)))) } : {}),
    competitive: competitiveOf(game, competitiveContext, all, anchors, resetBefore, suppressed),
    playerHistory: playerHistory(all, game),
  };
}

/**
 * Scoreboard rows: the stored roster when GEP delivered one, otherwise the
 * tracked player's own per-hero lines (one tinted row per hero). Absent when
 * neither exists — the section is omitted, not faked.
 */
function scoreboardOf(game: GameRecord): ScoreboardEntry[] | undefined {
  if (game.roster?.length) return orderScoreboard(game.roster.map((p) => rosterEntry(p, game)));
  if (game.perHero?.length) {
    return mergeHeroStats(game.perHero).map((s) => ({
      name: game.account,
      hero: s.hero,
      role: s.role,
      isLocal: true,
      eliminations: s.eliminations,
      deaths: s.deaths,
      assists: s.assists,
      damage: s.damage,
      healing: s.healing,
      mitigation: s.mitigation,
    }));
  }
  return undefined;
}

function rosterEntry(p: RosterPlayer, game: GameRecord): ScoreboardEntry {
  return {
    name: p.battleTag ?? 'Unknown',
    hero: p.heroName,
    // Local row keeps its authoritative queue role (a 6v6 track reads as the hero
    // role it was played as); for others prefer GEP's heroRole, else derive from
    // the hero (never guessed for an unknown hero).
    role: p.isLocal ? (heroRoleOfTrack(game.role) ?? game.role) : (resolveRole(undefined, p.heroRole) ?? roleOfHero(p.heroName)),
    team: p.team,
    isLocal: Boolean(p.isLocal),
    eliminations: p.kills,
    deaths: p.deaths,
    assists: p.assists,
    damage: p.damage,
    healing: p.healing,
    mitigation: p.mitigation,
  };
}

/** 5v5 role order within a team; openQ/unknown/unreported roles sort last. */
const ROLE_RANK: Record<string, number> = { tank: 0, damage: 1, support: 2 };
function roleRank(role: Role | undefined): number {
  return role != null && role in ROLE_RANK ? ROLE_RANK[role] : 3;
}

/**
 * Order scoreboard rows for the TAB screen: the tracked player's team first, then
 * within each team Tank → DPS → DPS → Support → Support (unresolved roles last),
 * tie-broken local-first then original slot. Rows are never moved across teams.
 */
export function orderScoreboard(entries: ScoreboardEntry[]): ScoreboardEntry[] {
  const localTeam = entries.find((e) => e.isLocal)?.team;
  return entries
    .map((entry, slot) => ({ entry, slot }))
    .sort((a, b) => {
      const at = a.entry.team === localTeam ? 0 : 1;
      const bt = b.entry.team === localTeam ? 0 : 1;
      if (at !== bt) return at - bt;
      const ar = roleRank(a.entry.role);
      const br = roleRank(b.entry.role);
      if (ar !== br) return ar - br;
      const al = a.entry.isLocal ? 0 : 1;
      const bl = b.entry.isLocal ? 0 : 1;
      if (al !== bl) return al - bl;
      return a.slot - b.slot;
    })
    .map((x) => x.entry);
}

/**
 * Competitive progress for competitive games only. When the player has set a
 * rank anchor for this (account, role), the position is 'calculated' from that
 * anchor + logged SR deltas (including rank protection). Otherwise it falls back
 * to the winrate 'estimate' (the sanctioned feed does not report rank;
 * 'reported' is reserved for a future verified GEP upgrade).
 *
 * `resetBefore`, when given, marks a competitive ladder reset: a match strictly
 * before it can't be reconstructed at all (the backward walk subtracts ladder
 * points from the anchor, but the reset makes the ladder discontinuous, so
 * crossing it would report a rank the player never held). That match gets
 * `'pre-reset'` — no tier/division/progressPct — and deliberately skips the
 * winrate-estimate fallback below: falling through there would still show a
 * fabricated rank, defeating the whole point of the honest note.
 */
function competitiveOf(
  game: GameRecord,
  context: GameRecord[],
  all: GameRecord[],
  anchors: RankAnchorMap,
  resetBefore?: number,
  suppressed?: ReadonlySet<string>,
): MatchDetail['competitive'] {
  if (classifyGameType(game.gameType) !== 'competitive') return undefined;

  if (resetBefore !== undefined && game.timestamp < resetBefore) {
    return { note: 'pre-reset', delta: game.srDelta };
  }

  // Preferred: the rank as of this match, from the anchor timeline. A match
  // at/after the anchor is forward-replayed ('calculated'); an older one is
  // reconstructed backward from the anchor ('reconstructed', best-effort).
  const anchor = anchors[rankKey(game.account, game.role)];
  const rank = rankAfterMatch(all, anchors, game.account, game.role, game.timestamp, resetBefore, suppressed);
  if (rank && anchor) {
    return {
      note: game.timestamp >= anchor.setAt ? 'calculated' : 'reconstructed',
      tier: rank.tier,
      division: rank.division,
      progressPct: rank.progressPct,
      protected: rank.protected,
    };
  }

  // Fallback: the winrate heuristic.
  const scoped = context.filter(
    (g) => g.account === game.account && g.timestamp <= game.timestamp && classifyGameType(g.gameType) === 'competitive',
  );
  const p = progression(scoped.length ? scoped : [game]);
  return { note: 'estimate', tier: p.tier, division: p.division, progressPct: p.progressPct, delta: p.delta };
}
