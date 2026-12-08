export type GameTypeCategory =
  | 'competitive'
  | 'quickplay'
  | 'arcade'
  | 'stadium'
  | 'custom'
  | 'practice'
  | 'scrim'
  | 'other';

/** Classify the raw GEP game type into a coarse category. */
export function classifyGameType(gameType: string | undefined): GameTypeCategory {
  const g = (gameType ?? '').toLowerCase();
  // Vantage's own stamp for a custom game the player saved as a scrim (never a GEP value).
  if (g === 'scrim') return 'scrim';
  // Check "unranked"/quick play BEFORE "ranked" — "unranked" contains "ranked".
  if (g.includes('unranked') || g.includes('quick') || g === 'qp') return 'quickplay';
  if (g.includes('comp') || g.includes('ranked')) return 'competitive';
  if (g.includes('stadium')) return 'stadium';
  if (g.includes('custom') || g.includes('private') || g.includes('workshop')) return 'custom';
  if (g.includes('arcade') || g.includes('deathmatch')) return 'arcade';
  // GEP's solo / training game types: Practice Range, tutorial, skirmish, vs AI, hero mastery.
  if (['practice', 'tutorial', 'skirmish', 'vs_ai', 'hero_mastery'].some((k) => g.includes(k))) return 'practice';
  return 'other';
}

/**
 * GEP `game_mode` ids that are never a real match, from Overwolf's documented
 * table (leading zeros stripped, as GEP sends them): Practice Range, tutorial,
 * skirmish, hero mastery and the arcade / event modes. Lets the pipeline skip
 * these even when `game_type` never arrived.
 */
const NON_MATCH_GAME_MODES: ReadonlySet<string> = new Set([
  '3', '7', '8', '9', '15', '16', '25', '26', '29', '30', '32', '37', '41', '42', '61', '66', '67',
  '74', '89', '90', '112', '165', '186', '227', '235', '236', '237', '238',
  '253', '254', '255', '256', '257', '258',
]);

/** True when GEP's `game_mode` id names a mode that is never a real match (Practice Range, arcade …). */
export function isNonMatchGameMode(gameMode: string | undefined): boolean {
  return gameMode !== undefined && NON_MATCH_GAME_MODES.has(gameMode);
}

/** Human label for the Notion `Game Type` select. */
export function gameTypeLabel(gameType: string | undefined): string {
  switch (classifyGameType(gameType)) {
    case 'competitive':
      return 'Competitive';
    case 'quickplay':
      return 'Quick Play';
    case 'stadium':
      return 'Stadium';
    case 'custom':
      return 'Custom';
    case 'arcade':
      return 'Arcade';
    case 'practice':
      return 'Practice';
    case 'scrim':
      return 'Scrim';
    default:
      return gameType ? gameType : 'Unknown';
  }
}

/** True iff the raw GEP game type classifies as competitive. Vantage is competitive-only. */
export function isCompetitive(gameType: string | undefined): boolean {
  return classifyGameType(gameType) === 'competitive';
}

/** True for a custom game the player saved as a scrim — tracked, but never toward rank, readiness or tilt. */
export function isScrim(gameType: string | undefined): boolean {
  return classifyGameType(gameType) === 'scrim';
}
