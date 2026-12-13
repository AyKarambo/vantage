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
 * are filling them in, or you lose your place. (Review is the exception, see
 * {@link steppedFields}: its steps are re-cut live and keep what you typed.)
 *
 * The field elements are moved, never rebuilt, so anything typed survives
 * opening and closing "More details".
 */
import { h, render } from '../dom';
import { pinnedLogFields, setLogFieldPinned, type LogFieldKey, type PinSurface } from '../prefs';
import { chip, toggleRow } from './primitives';
import { inlineLink } from './inlineLink';
import { openPopover } from './popover';

export interface PinnableField {
  key: LogFieldKey;
  /** Short name for the "More details" summary and the always-show chips. */
  label: string;
  el: HTMLElement;
}

/**
 * Lay out `fields` (in the given order) as always-shown, then "More details".
 * `extra` always lives behind "More details" — fields too rare to offer
 * (the Log match backfill time). Review passes `surface: 'review'`: its pins
 * are chosen live from the stepper, so "More details" skips the chooser there.
 */
export function pinnableFields(fields: PinnableField[], extra: HTMLElement[] = [], surface: PinSurface = 'log'): HTMLElement {
  const root = h('div', { class: 'pinnable-fields' });
  let open = false;
  // Where each field sits while this card is open — read once, never re-read.
  const pinned = pinnedLogFields(surface);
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
      open ? h('div', { class: 'more-details-body' }, ...rest.map((f) => f.el), ...extra, surface === 'log' ? alwaysShowChooser() : null) : null,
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
 *
 * Which fields are steps is the player's call, and changeable right here:
 * "Customize steps" flips a field in or out of the flow at once, keeping the
 * step you're on and everything typed so far.
 */
export function steppedFields(fields: PinnableField[], onStep: () => void): SteppedFields {
  let steps: Array<{ key?: LogFieldKey; label: string; el: HTMLElement }> = [];
  let at = 0;
  const head = h('div');
  // Every step sits in the same grid cell, the inactive ones hidden, so the box
  // is always as tall as the tallest step and the buttons below it never move
  // between steps (a Next that slides away is a Save under the next click).
  const stack = h('div', { class: 'review-steps-stack' });
  const root = h('div', { class: 'review-steps' }, head, stack);

  const customize = inlineLink('Customize steps', {
    title: 'Choose which questions Review asks, one step each',
    onClick: () => openPopover(customize, () => {
      const body = h('div', { class: 'stack', style: { gap: '8px', minWidth: '240px' } });
      const paintBody = (): void => render(body,
        h('div', { class: 'field-label' }, 'One step each for'),
        ...fields.map((f) => toggleRow({
          label: f.label,
          on: pinnedLogFields('review').has(f.key),
          onChange: (on) => { setLogFieldPinned(f.key, on, 'review'); layout(); paintBody(); },
        })),
        h('div', { class: 'hint' }, 'The rest wait behind “More details”. Saved for every review.'));
      paintBody();
      return body;
    }),
  });

  const paint = (): void => {
    Array.from(stack.children).forEach((pane, i) => {
      pane.classList.toggle('is-off', i !== at);
      (pane as HTMLElement).inert = i !== at;
    });
    const many = steps.length > 1;
    render(head, h('div', { class: 'review-steps-head' },
      many ? h('div', { class: 'review-steps-bar', 'aria-hidden': 'true' }, ...steps.map((_, i) => h('span', { class: i <= at ? 'is-done' : '' }))) : null,
      h('div', { class: 'review-steps-label' },
        h('span', null,
          many ? `Step ${at + 1} of ${steps.length}` : null,
          many && at < steps.length - 1 ? h('span', { class: 'u-dim' }, ` · next: ${steps[at + 1]!.label}`) : null),
        customize)));
    onStep();
  };

  /** (Re)build the steps from the current pins, staying on the step the player is on. */
  const layout = (): void => {
    const current = steps[at]?.key;
    const pinned = pinnedLogFields('review');
    const shown = fields.filter((f) => pinned.has(f.key));
    const rest = fields.filter((f) => !pinned.has(f.key));
    const more = rest.length ? pinnableFields(rest, [], 'review') : null;
    // No always-shown field at all → a single step: More details.
    steps = shown.length
      ? shown.map((f) => ({ key: f.key, label: f.label, el: f.el }))
      : [{ label: 'More details', el: more ?? h('div') }];
    render(stack, ...steps.map((step, i) => h('div', { class: 'review-step' },
      step.el, more && shown.length && i === steps.length - 1 ? more : null)));
    const kept = steps.findIndex((s) => s.key === current);
    at = kept >= 0 ? kept : Math.min(at, steps.length - 1);
    paint();
  };
  layout();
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
