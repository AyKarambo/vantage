/**
 * Session-gap threshold for the sidebar's "Current session" card — how long a
 * pause has to be before the current sitting is considered over. Independent
 * of readiness's own internal session-gap tuning
 * (`READINESS_TUNING.sessionGapMinutes`); this one is a user-facing setting.
 */

export interface SessionSettings {
  /** Pause after which the current session is considered over; minutes. */
  gapMinutes: number;
}

export const DEFAULT_SESSION_SETTINGS: SessionSettings = { gapMinutes: 180 };

const clampGapMinutes = (n: number): number => Math.max(15, Math.min(720, Math.round(n)));

/**
 * Whether the sitting that was going on at `since` still is at `now`: no pause
 * longer than `gapMinutes` anywhere between `since`, each later match end in
 * `matchTimes`, and `now`. The one place a "lasts until this session ends"
 * choice (Training mode, a remembered queue) decides it has lapsed.
 */
export function sittingStillOpen(
  since: number,
  opts: { gapMinutes: number; now: number; matchTimes?: readonly number[] },
): boolean {
  const gapMs = opts.gapMinutes * 60_000;
  const times = (opts.matchTimes ?? []).filter((t) => t > since && t <= opts.now).sort((a, b) => a - b);
  let prev = since;
  for (const t of [...times, opts.now]) {
    if (t - prev > gapMs) return false;
    prev = t;
  }
  return true;
}

/** Coerce a partial/untrusted settings object into a valid, clamped one. */
export function normalizeSessionSettings(s: Partial<SessionSettings> | undefined): SessionSettings {
  return {
    gapMinutes: clampGapMinutes(s?.gapMinutes ?? DEFAULT_SESSION_SETTINGS.gapMinutes),
  };
}
