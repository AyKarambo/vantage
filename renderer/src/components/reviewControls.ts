/**
 * The manual-tracking controls shared by the Review screen and the match-detail
 * editor: a 3-way target-grade row (Hit / Partial / Missed) and the mental-flag
 * chip row. Both are pure DOM factories that mutate a caller-owned grades/flags
 * object, so the same markup/keyboard behaviour backs "grade a fresh game" and
 * "edit a previously-graded match" without any duplicate hand-rolled markup.
 */
import { h } from '../dom';
import { commsTone } from '../../../src/core/comms';
import { commsSwitch } from './commsSwitch';
import type { MatchMental, TargetGrade, TargetSummary } from '../../../src/shared/contract';

/**
 * The Hit / Partial / Missed grade palette — label plus tint (background/text)
 * per grade. Shared by the interactive 3-way control below and by read-only
 * grade pills (match-detail Grades card), so graded and displayed colors match.
 */
// Tokens, not literals (K4): the old bg values didn't even match today's own
// --win-soft/--loss-soft in the default scheme, and none of the three tracked
// the colour-blind scheme at all — Missed stayed red-on-orange-loss instead of
// following --loss to orange. Partial is a grading outcome, not a winrate
// reading, so it takes the scheme-independent --warn family rather than --mid
// (which is specifically "winrate near 50%" and changes meaning per scheme).
export const GRADES: Array<{ v: TargetGrade; label: string; bg: string; fg: string }> = [
  { v: 'hit', label: 'Hit', bg: 'var(--win-soft)', fg: 'var(--win-text)' },
  { v: 'partial', label: 'Partial', bg: 'var(--warn-soft)', fg: 'var(--warn-text)' },
  { v: 'missed', label: 'Missed', bg: 'var(--loss-soft)', fg: 'var(--loss-text)' },
];

/**
 * One target's grade row. `initial` pre-selects a grade (the match-detail editor
 * seeds it from the saved review; Review passes `undefined` so it reads as
 * "needs grading"). Returns `{ el, set }` for every branch so the keyboard hook
 * (H/P/M) can drive it. Measured targets are graded the same way as self-rated
 * ones — the app has no auto-scoring source yet, so nothing is read-only here.
 *
 * `scopeBadge` (R8) is a pre-built node (`views/targets/shared.ts`'s helper)
 * rather than something this component computes itself — a components/
 * module staying decoupled from a views/ one, not a missing feature.
 */
export function targetGradeRow(
  t: TargetSummary,
  initial: TargetGrade | undefined,
  onChange: (g: TargetGrade) => void,
  scopeBadge?: Node | null,
): { el: HTMLElement; set: (g: TargetGrade) => void } {
  const control = gradeControl(onChange);
  const el = h('div', { class: 'review-target' },
    h('div', { class: 'row-main', style: { minWidth: '0' } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
        h('span', { style: { fontSize: 'var(--fs-body)' } }, t.name),
        scopeBadge ?? null,
      ),
      h('div', { class: 'num u-dim', style: { fontSize: 'var(--fs-caption)', marginTop: '2px' } }, t.rule),
    ),
    control.el,
  );
  if (initial !== undefined) control.set(initial);
  return { el, set: control.set };
}

/**
 * A compact H/P/M control for a target, sized for a collapsed Review row
 * (R2) — single-letter labels (there's no room for the target's name on the
 * row itself, so it lives in the group's `title` instead). `stopPropagation`
 * keeps a click from also triggering the row's own click-to-expand.
 */
export function quickGradeChip(t: TargetSummary, onSet: (g: TargetGrade) => void): HTMLElement {
  const btns = GRADES.map((o) => h('button', { class: 'segmented-opt', title: `${t.name} — ${o.label}` }, o.label[0]));
  GRADES.forEach((o, i) => btns[i].addEventListener('click', (e) => {
    e.stopPropagation();
    btns.forEach((b, j) => {
      const on = i === j;
      b.classList.toggle('is-active', on);
      b.style.background = on ? GRADES[j].bg : '';
      b.style.color = on ? GRADES[j].fg : '';
    });
    onSet(o.v);
  }));
  return h('div', { class: 'segmented segmented--tiny', title: t.name }, ...btns);
}

/** A 3-way grade control that starts unselected, tinting the chosen grade. */
function gradeControl(onChange: (g: TargetGrade) => void): { el: HTMLElement; set: (g: TargetGrade) => void } {
  // The key sits on the button itself (UX board 04), not in a line of prose under the card.
  const btns = GRADES.map((o) => h('button', { class: 'grade-answer' }, o.label, h('span', { class: 'kbd kbd--inline' }, o.label[0])));
  const apply = (i: number): void => {
    btns.forEach((b, j) => {
      const on = i === j;
      b.classList.toggle('is-active', on);
      b.style.background = on ? GRADES[j].bg : '';
      b.style.color = on ? GRADES[j].fg : '';
    });
    onChange(GRADES[i].v);
  };
  GRADES.forEach((_o, i) => btns[i].addEventListener('click', () => apply(i)));
  return {
    // Three big answer buttons across the row (UX board 04), not a small toggle.
    el: h('div', { class: 'grade-answers', role: 'group', 'aria-label': 'Did you hit it?' }, ...btns),
    set: (g) => apply(GRADES.findIndex((o) => o.v === g)),
  };
}

/**
 * ↑/↓ moves `.is-focused` across a list of {@link targetGradeRow}s, H/P/M
 * grades whichever one is focused (advancing focus afterward, unless it's the
 * last row) — Review's own keyboard grading model (R2), shared here so the
 * quick-log card and the match-detail editor (L5) get it too, instead of
 * click-only rows. `scope` must be focusable so the keydown actually reaches
 * it; a no-op when there are no rows (nothing active to grade). A getter
 * instead of an array tracks a row set that changes after binding (the
 * practice-mode focus chooser, #321) — focus clamps to whatever is there now.
 */
export function bindTargetGradeKeys(
  scope: HTMLElement,
  rowsOrGetter: Array<{ el: HTMLElement; set: (g: TargetGrade) => void }> | (() => Array<{ el: HTMLElement; set: (g: TargetGrade) => void }>),
): void {
  const live = typeof rowsOrGetter === 'function';
  const current = (): Array<{ el: HTMLElement; set: (g: TargetGrade) => void }> => (live ? rowsOrGetter() : rowsOrGetter);
  if (!live && !current().length) return;
  let focusIdx = 0;
  const markFocus = (): void => current().forEach((r, i) => r.el.classList.toggle('is-focused', i === focusIdx));
  markFocus();
  scope.addEventListener('keydown', (e) => {
    const rows = current();
    if (!rows.length) return;
    if (focusIdx >= rows.length) focusIdx = 0;
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      focusIdx = (focusIdx + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      markFocus();
      return;
    }
    const byKey: Record<string, TargetGrade> = { h: 'hit', p: 'partial', m: 'missed' };
    const grade = byKey[e.key.toLowerCase()];
    if (!grade) return;
    e.preventDefault();
    rows[focusIdx].set(grade);
    if (focusIdx < rows.length - 1) { focusIdx++; markFocus(); }
  });
}

/** The boolean-valued mental flags the binary chips toggle (comms is separate — see below). */
export type BoolFlagKey = 'tilt' | 'toxicMates' | 'leaver' | 'leaverMyTeam' | 'leaverEnemyTeam';

const FLAGS: Array<{ label: string; key: BoolFlagKey }> = [
  { label: 'Tilt', key: 'tilt' },
  { label: 'Toxic mates', key: 'toxicMates' },
  { label: 'Leaver — my team', key: 'leaverMyTeam' },
  { label: 'Leaver — enemy', key: 'leaverEnemyTeam' },
];

/**
 * The mental-flag chip row alone, seeded from (and toggling) the caller's
 * `flags`. The single source for the chip labels — the quick-log card, the
 * match-detail editor, and Review all render these exact chips.
 */
export function mentalFlagChips(flags: MatchMental): HTMLElement {
  return buildFlagChips(flags).el;
}

/** {@link mentalFlagChips}, but also handing back a `toggle` so a caller (Review's T/X keyboard shortcuts, R2) can flip a flag from outside a click and keep the chip's own visual state in sync. */
function buildFlagChips(flags: MatchMental): { el: HTMLElement; toggle: (key: BoolFlagKey) => void } {
  const chips = new Map<BoolFlagKey, HTMLElement>();
  const el = h('div', { class: 'review-flags' }, ...FLAGS.map((f) => {
    const btn = flagChip(f.label, flags, f.key);
    chips.set(f.key, btn);
    return btn;
  }));
  const toggle = (key: BoolFlagKey): void => {
    flags[key] = !flags[key];
    chips.get(key)?.classList.toggle('is-on', Boolean(flags[key]));
  };
  return { el, toggle };
}

/**
 * The three-state comms switch bound to `flags`: the full Positive / Banter /
 * Abusive tone, reading through `commsTone` so a legacy
 * `positiveComms`/`comms:'positive'` record shows selected, and clearing the
 * legacy boolean whenever it writes, so the tone stays the single source of
 * truth. Shared by the quick-log card, the match-detail editor, and Review.
 */
export function commsToneSwitch(flags: MatchMental): HTMLElement {
  return commsSwitch({
    get: () => commsTone(flags) ?? null,
    set: (t) => {
      if (t) flags.comms = t;
      else delete flags.comms;
      delete flags.positiveComms; // the tone is authoritative from here on
    },
  });
}

/**
 * Review's bundled "how it felt" block: the flag chips over the labelled comms
 * switch — a composition of {@link mentalFlagChips} and {@link commsToneSwitch}.
 * Also hands back `toggleFlag` so Review's T/X keyboard shortcuts (R2) can
 * flip Tilt/Toxic mates without a click.
 */
export function mentalFlagsRow(flags: MatchMental): { el: HTMLElement; toggleFlag: (key: BoolFlagKey) => void } {
  const flagChips = buildFlagChips(flags);
  const el = h('div', { class: 'stack', style: { gap: '10px' } },
    flagChips.el,
    h('div', null,
      h('div', { class: 'field-label', style: { marginBottom: '6px' } }, 'Comms'),
      commsToneSwitch(flags),
    ),
  );
  return { el, toggleFlag: flagChips.toggle };
}

function flagChip(label: string, flags: MatchMental, key: BoolFlagKey): HTMLElement {
  const btn = h('button', {
    class: 'chip',
    on: { click: () => { flags[key] = !flags[key]; btn.classList.toggle('is-on', Boolean(flags[key])); } },
  }, label);
  if (flags[key]) btn.classList.add('is-on');
  return btn;
}
