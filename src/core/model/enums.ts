/**
 * Closed string-literal vocabularies shared across the domain layer. Kept
 * separate from the record shapes so `import type` sites that only need a
 * vocabulary don't pull in the record interfaces.
 */

/** A hero's own role — what a single hero is played as. */
export type HeroRole = 'damage' | 'tank' | 'support';

/** A 6v6 Role Queue track (the Season 6 mini-season): ranked per role, like 5v5, but apart from it. */
export type SixVSixRole = 'tank6' | 'damage6' | 'support6';

/**
 * The track a match counts toward (Notion `Role` select options): the hero role
 * for 5v5 Role Queue, its 6v6 counterpart for 6v6 Role Queue, or `openQ` — 6v6
 * Open Queue, tracked whole as its own "role". No 6v6 track ever feeds a 5v5
 * rank, placement or readiness track.
 */
export type Role = HeroRole | 'openQ' | SixVSixRole;

/** Whether `role` is a hero role (tank/damage/support) rather than a whole-queue track. */
export function isHeroRole(role: string | undefined): role is HeroRole {
  return role === 'tank' || role === 'damage' || role === 'support';
}

/** Whether `role` is a 6v6 Role Queue track. */
export function isSixVSixRole(role: string | undefined): role is SixVSixRole {
  return role === 'tank6' || role === 'damage6' || role === 'support6';
}

/** The 6v6 Role Queue track for a hero role. */
export function sixVSixRole(hero: HeroRole): SixVSixRole {
  return `${hero}6`;
}

/** The hero role a track is played as — `undefined` for Open Queue, where any hero goes. */
export function heroRoleOfTrack(role: Role): HeroRole | undefined {
  if (isSixVSixRole(role)) return role.slice(0, -1) as HeroRole;
  return isHeroRole(role) ? role : undefined;
}

/** Notion `Result` select options. */
export type Result = 'Win' | 'Loss' | 'Draw';
