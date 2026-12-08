import type { MatchRecord } from './model';
import { classifyGameType } from './matchFilter';
import { mapMode } from './maps';
import { resolveMapId } from './resolvers/mapId';

/** The game type a custom game is stored under once the player saves it as a scrim. */
export const SCRIM_GAME_TYPE = 'Scrim';

/** Shorter custom games are warm-ups or workshop resets, not a scrim map. */
export const SCRIM_MIN_MINUTES = 5;

/**
 * Whether a finished custom game looks like a scrim: a full lobby (both teams,
 * at least 5v5) on a map of the competitive pool. Scrim workshop codes still
 * report `CUSTOM_GAME`, so the code itself plays no part. An unknown length
 * doesn't rule it out; a known short one does.
 */
export function isScrimCandidate(
  record: Pick<MatchRecord, 'gameType' | 'roster' | 'mapName' | 'durationMinutes'>,
): boolean {
  return classifyGameType(record.gameType) === 'custom'
    && (record.roster?.length ?? 0) >= 10
    && mapMode(resolveMapId(record.mapName) ?? '') !== 'Unknown'
    && (record.durationMinutes ?? SCRIM_MIN_MINUTES) >= SCRIM_MIN_MINUTES;
}
