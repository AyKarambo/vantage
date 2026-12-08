import type { MatchRecord, Role } from './model';
import type { GameRecord } from './analytics';
import { resolveAccount } from './resolvers/account';
import { UNKNOWN_ACCOUNT } from './accountsManage';
import { resolveRole, type Queue } from './resolvers/role';
import { resolveResult } from './resolvers/result';
import { resolveMapId } from './resolvers/mapId';

/**
 * GEP `game_mode` ids seen on 6v6 Open Queue captures (5v5 reports the classic
 * per-mode ids, e.g. 21 Escort or 109 Flashpoint).
 */
const SIX_V_SIX_GAME_MODES: ReadonlySet<string> = new Set(['292', '293', '294', '295', '296', '297']);

/**
 * Whether the capture was a 6v6 lobby. The roster is the dependable signal —
 * GEP reports one slot per player, so 5v5 never exceeds ten — with the 6v6
 * `game_mode` ids as a second one for a capture whose roster came up short.
 */
export function isSixVSix(record: Pick<MatchRecord, 'roster' | 'gepExtras'>): boolean {
  return (record.roster?.length ?? 0) > 10 || SIX_V_SIX_GAME_MODES.has(record.gepExtras?.gameMode ?? '');
}

/** The track a capture counts toward (see {@link resolveRole}); `session` is the queue remembered for this sitting. */
export function roleOfCapture(record: MatchRecord, session?: Queue): Role {
  return resolveRole(record.queueType, record.heroRole, { sixVSix: isSixVSix(record), session }) ?? 'openQ';
}

/**
 * Convert a raw capture record into an analyzable, resolved game — the one
 * mapping between the GEP aggregation shape and the persisted history shape.
 * Pure (no Electron/config imports) so the mapping is unit-testable.
 */
export function matchToGame(
  record: MatchRecord,
  accounts: Record<string, string>,
  now: () => number = () => Date.now(),
  session?: Queue,
): GameRecord | null {
  const result = resolveResult(record.outcome);
  if (!result) return null; // no win/loss → not useful for stats
  const role = roleOfCapture(record, session);
  const heroMinutes = record.playedMinutes ?? record.durationMinutes;
  const perHero = record.perHero?.length
    ? record.perHero
    : record.heroes.length === 1 && record.eliminations != null
      ? [{
          hero: record.heroes[0], role,
          eliminations: record.eliminations ?? 0, deaths: record.deaths ?? 0, assists: record.assists ?? 0,
          damage: record.damage ?? 0, healing: record.healing ?? 0, mitigation: record.mitigation ?? 0,
          // Single hero → all of the match's played time was spent on it (the
          // wall clock only when the capture recorded no rounds).
          ...(heroMinutes != null ? { minutes: heroMinutes } : {}),
        }]
      : undefined;
  return {
    matchId: record.matchId,
    timestamp: record.endedAt ?? now(),
    account: resolveAccount(record.battleTag, accounts) ?? record.battleTag ?? UNKNOWN_ACCOUNT,
    role,
    map: resolveMapId(record.mapName) ?? 'Unknown',
    result,
    gameType: record.gameType ?? 'Unknown',
    durationMinutes: record.durationMinutes,
    // Played time (the per-10 divisor) and the rounds it was measured from —
    // absent on captures without round events, where read-time estimates it.
    ...(record.playedMinutes != null ? { playedMinutes: record.playedMinutes } : {}),
    ...(record.rounds?.length ? { rounds: record.rounds } : {}),
    ...(record.joinedLate ? { joinedLate: true } : {}),
    ...(record.gepExtras ? { gepExtras: record.gepExtras } : {}),
    heroes: record.heroes,
    perHero,
    finalScore: record.finalScore,
    roster: record.roster,
    ...(record.roundRosters ? { roundRosters: record.roundRosters } : {}),
    // Party size the player queued with, when GEP reported one (H9). Absent on
    // older captures and manual logs — read as "unknown", never assumed solo.
    ...(record.groupSize != null ? { groupSize: record.groupSize } : {}),
    // GEP reports no rank/SR, so a live-captured game carries no delta (stays
    // undefined) unless one was actually reported; the player sets it by hand on
    // Review or in the match editor. Never fabricated from the result.
    srDelta: record.srDelta,
  };
}
