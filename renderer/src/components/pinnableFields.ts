/**
 * The optional half of Log match and Review: the fields the player chose to
 * always see stay in view, the rest sit behind one "More details" button that
 * names what's inside.
 *
 * Which fields are always shown is chosen in words, not with an icon: opening
 * "More details" ends with "Show without opening More details:" and one chip
 * per field (the same setting as Settings › Coaching › Quick Log). An
 * unlabelled pin icon beside every field read as decoration (user report).
 *
 * A choice applies the next time the card opens — fields never move while you
 * are filling them in, or you lose your place.
 *
 * The field elements are moved, never rebuilt, so anything typed survives
 * opening and closing "More details".
 */
import { h, render } from '../dom';
import { pinnedLogFields, setLogFieldPinned, type LogFieldKey } from '../prefs';
import { chip } from './primitives';

export interface PinnableField {
  key: LogFieldKey;
  /** Short name for the "More details" summary and the always-show chips. */
  label: string;
  el: HTMLElement;
}

/**
 * Lay out `fields` (in the given order) as always-shown, then "More details".
 * `extra` always lives behind "More details" — fields too rare to offer
 * (the Log match backfill time).
 */
export function pinnableFields(fields: PinnableField[], extra: HTMLElement[] = []): HTMLElement {
  const root = h('div', { class: 'pinnable-fields' });
  let open = false;
  // Where each field sits while this card is open — read once, never re-read.
  const pinned = pinnedLogFields();
  const shown = fields.filter((f) => pinned.has(f.key));
  const rest = fields.filter((f) => !pinned.has(f.key));

  const alwaysShowChooser = (): HTMLElement => {
    const chips = h('div', { class: 'always-show-chips' });
    const note = h('div', { class: 'hint always-show-note' });
    const paintChips = (): void => {
      const now = pinnedLogFields();
      render(chips, ...fields.map((f) => chip(f.label, now.has(f.key), () => {
        setLogFieldPinned(f.key, !now.has(f.key));
        note.textContent = 'Saved — applies the next time you open this.';
        paintChips();
      })));
    };
    paintChips();
    return h('div', { class: 'always-show' },
      h('div', { class: 'field-label' }, 'Show without opening More details'),
      chips,
      note,
    );
  };

  const paint = (): void => {
    const sub = rest.map((f) => f.label).join(' · ') || 'Backfill time · always-shown fields';
    const toggle = h('button', {
      class: `more-details${open ? ' is-open' : ''}`,
      type: 'button',
      title: sub,
      'aria-expanded': open ? 'true' : 'false',
    },
      h('span', { class: 'more-details-title' }, 'More details'),
      h('span', { class: 'more-details-sub' }, sub),
      h('span', { class: 'more-details-chevron', 'aria-hidden': 'true' }, open ? '▴' : '▾'));
    toggle.addEventListener('click', () => { open = !open; paint(); });
    render(root,
      ...shown.map((f) => f.el),
      toggle,
      open ? h('div', { class: 'more-details-body' }, ...rest.map((f) => f.el), ...extra, alwaysShowChooser()) : null,
    );
  };
  paint();
  return root;
}

export interface SteppedFields {
  el: HTMLElement;
  /** Go to the next step; false when already on the last one. */
  next: () => boolean;
  back: () => void;
  isLast: () => boolean;
  isFirst: () => boolean;
}

/**
 * Review's one-question-at-a-time flow (UX board 04): each always-shown field
 * is a step of its own, with a progress bar on top; the last step also holds
 * "More details" with everything else. Field elements are moved, never
 * rebuilt, so answers survive going back and forth. `onStep` fires after
 * every move so the caller can relabel its Next / Save button.
 */
export function steppedFields(fields: PinnableField[], onStep: () => void): SteppedFields {
  const pinned = pinnedLogFields();
  const shown = fields.filter((f) => pinned.has(f.key));
  const rest = fields.filter((f) => !pinned.has(f.key));
  const more = rest.length ? pinnableFields(rest) : null;
  // No always-shown field at all → a single step: More details.
  const steps: Array<{ label: string; el: HTMLElement }> = shown.length
    ? shown.map((f) => ({ label: f.label, el: f.el }))
    : [{ label: 'More details', el: more ?? h('div') }];
  let at = 0;
  // Every step sits in the same grid cell, the inactive ones hidden, so the box
  // is always as tall as the tallest step and the buttons below it never move
  // between steps (a Next that slides away is a Save under the next click).
  const panes = steps.map((step, i) => h('div', { class: 'review-step' },
    step.el, more && shown.length && i === steps.length - 1 ? more : null));
  const head = h('div');
  const root = h('div', { class: 'review-steps' }, head, h('div', { class: 'review-steps-stack' }, ...panes));
  const paint = (): void => {
    panes.forEach((pane, i) => {
      pane.classList.toggle('is-off', i !== at);
      pane.inert = i !== at;
    });
    render(head,
      steps.length > 1
        ? h('div', { class: 'review-steps-head' },
            h('div', { class: 'review-steps-bar', 'aria-hidden': 'true' },
              ...steps.map((_, i) => h('span', { class: i <= at ? 'is-done' : '' }))),
            h('div', { class: 'review-steps-label' },
              `Step ${at + 1} of ${steps.length}`,
              at < steps.length - 1 ? h('span', { class: 'u-dim' }, ` · next: ${steps[at + 1]!.label}`) : null))
        : null,
    );
    onStep();
  };
  paint();
  return {
    el: root,
    next: () => {
      if (at >= steps.length - 1) return false;
      at++;
      paint();
      return true;
    },
    back: () => {
      if (at === 0) return;
      at--;
      paint();
    },
    isLast: () => at === steps.length - 1,
    isFirst: () => at === 0,
  };
}
