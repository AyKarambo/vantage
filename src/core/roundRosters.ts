import type { RosterPlayer } from './model';

/** A roster keyed by its GEP slot (`roster_N`). */
export type SlotRoster = Record<string, RosterPlayer>;

/** The cumulative scoreboard counters a per-round view resets. */
const ROUND_COUNTERS = ['kills', 'deaths', 'assists', 'damage', 'healing', 'mitigation'] as const;

/**
 * Every round's own scoreboard. Overwatch's TAB numbers run for the whole
 * match, so round `i` is its end roster (the next round's start, or `current`
 * for the last one) minus where each counter stood at its start (`starts[i]`).
 *
 * Identity and hero come from the round's end. A counter that went DOWN means
 * the slot was refilled by a backfill, whose numbers started from zero — so it
 * is taken as-is, never a negative.
 */
export function roundRosters(starts: SlotRoster[], current: SlotRoster): SlotRoster[] {
  return starts.map((start, i) => {
    const end = starts[i + 1] ?? current;
    const round: SlotRoster = {};
    for (const [slot, p] of Object.entries(end)) {
      const row: RosterPlayer = { ...p };
      for (const k of ROUND_COUNTERS) {
        const now = p[k];
        const atStart = start[slot]?.[k];
        if (now !== undefined && atStart !== undefined && now >= atStart) row[k] = now - atStart;
      }
      round[slot] = row;
    }
    return round;
  });
}
