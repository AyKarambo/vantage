/**
 * Closed string-literal vocabularies shared across the domain layer. Kept
 * separate from the record shapes so `import type` sites that only need a
 * vocabulary don't pull in the record interfaces.
 */

/** A hero's own role — what a single hero is played as. */
export type HeroRole = 'damage' | 'tank' | 'support';

/**
 * The track a match counts toward (Notion `Role` select options): the hero role
 * for 5v5 Role Queue, or a whole queue that is tracked as its own "role" —
 * `openQ` (6v6 Open Queue) and `roleQ6` (6v6 Role Queue, the Season 6
 * mini-season), so neither ever feeds a 5v5 rank, placement or readiness track.
 */
export type Role = HeroRole | 'openQ' | 'roleQ6';

/** Whether `role` is a hero role (tank/damage/support) rather than a whole-queue track. */
export function isHeroRole(role: string | undefined): role is HeroRole {
  return role === 'tank' || role === 'damage' || role === 'support';
}

/** Notion `Result` select options. */
export type Result = 'Win' | 'Loss' | 'Draw';
