import { h } from '../../../dom';
import type { MasterData, SeasonEntry } from '../../../../../src/shared/contract';
import { bridge } from '../../../bridge';
import { button, chip } from '../../../components/primitives';
import { toDatetimeLocal } from '../../../format';
import { mdGroup, mdRow, textInput } from './shared';

/** ISO `YYYY-MM-DD` for a UTC season start instant — the season's stored key. */
function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The filter reaches back years; only the latest starts are ever corrected. */
const RECENT_SEASONS = 3;
// An edit rebuilds the list — the older ones must stay open for the next edit.
let olderOpen = false;

export function seasonSection(seasons: SeasonEntry[], apply: (d: MasterData) => void): HTMLElement {
  // Newest first, matching the season filter.
  const rows = [...seasons].sort((a, b) => b.start - a.start).map((season) => {
    const label = textInput(season.label, 'Season label');
    const commit = (): void => {
      const l = label.value.trim();
      if (l && l !== season.label) void bridge.masterDataUpsertSeason({ start: season.start, label: l, isReset: season.isReset }).then(apply);
    };
    label.addEventListener('change', commit);
    // The start in local time, down to the minute: a season goes live in the
    // evening, and every game before that still belongs to the season before.
    const startInput = dateTimeInput(season.start);
    startInput.addEventListener('change', () => {
      const start = new Date(startInput.value).getTime();
      if (Number.isNaN(start) || start === season.start) return;
      const entry = { start, label: label.value.trim() || season.label, isReset: season.isReset };
      // Seasons are keyed by their UTC date; moving to another day replaces the old entry.
      const moved = isoDate(start) !== isoDate(season.start);
      void (moved ? bridge.masterDataRemoveSeason(`S:${isoDate(season.start)}`) : Promise.resolve())
        .then(() => bridge.masterDataUpsertSeason(entry))
        .then(apply);
    });
    return mdRow(false,
      h('div', { style: { flex: '0 0 190px' } }, startInput),
      h('div', { style: { flex: '1 1 160px' } }, label),
      // Reads the LIVE input rather than `season.label`: upsert replaces the whole
      // entry, and clicking the chip straight after typing a new label would
      // otherwise write the stale one back over the edit that the blur just saved.
      chip(season.isReset ? 'Reset' : 'Regular', season.isReset ?? false, () =>
        void bridge.masterDataUpsertSeason({
          start: season.start,
          label: label.value.trim() || season.label,
          isReset: !season.isReset,
        }).then(apply)),
      button('Remove', { variant: 'ghost', onClick: () =>
        void bridge.masterDataRemoveSeason(`S:${isoDate(season.start)}`).then(apply) }),
    );
  });
  const older = h('details', {
    class: 'fold', open: olderOpen, on: { toggle: () => { olderOpen = older.open; } },
  }, h('summary', null, 'Older seasons'), h('div', { class: 'stack', style: { gap: '6px' } }, ...rows.slice(RECENT_SEASONS))) as HTMLDetailsElement;
  const date = dateTimeInput();
  const label = textInput('', 'Season label (e.g. 2026 Season 4)');
  const add = h('div', { class: 'md-add' },
    date, label,
    button('Add season', { variant: 'soft', onClick: () => {
      const start = new Date(date.value).getTime();
      const l = label.value.trim();
      if (Number.isNaN(start) || !l) return;
      void bridge.masterDataUpsertSeason({ start, label: l }).then(apply);
    } }),
  );
  return mdGroup(
    'Seasons',
    'Competitive season boundaries for the “This season” filter, in your local time — games before a season’s start time still count for the season before. The current season is auto-extrapolated; add one here to correct or get ahead of a new start. Mark a season as “Reset” if it begins a ladder reset (offering placement runs for all tracks).',
    [...rows.slice(0, RECENT_SEASONS), ...(rows.length > RECENT_SEASONS ? [older] : [])],
    add,
  );
}

/** A local date-and-time field for a season start (empty for a new season). */
function dateTimeInput(start?: number): HTMLInputElement {
  return h('input', {
    class: 'vt-input',
    type: 'datetime-local',
    style: { width: '190px' },
    value: start === undefined ? '' : toDatetimeLocal(start),
    'aria-label': 'Season start (local time)',
  }) as HTMLInputElement;
}
