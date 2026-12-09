/**
 * The optional half of Log match and Review: fields the player pinned stay in
 * view, the rest sit behind one "More details" button that names what's inside.
 * A pin beside each field remembers where it should go — the same setting
 * Settings › Coaching › Quick Log edits — so whoever always enters their skill
 * rating never has to open anything for it.
 *
 * A pin click does NOT move the field on the spot: the layout is fixed for as
 * long as this card is open and the pin only takes effect the next time it
 * opens. Moving fields mid-entry made the form jump under the cursor and you
 * lost your place. The pin's own state and a short note say what will happen.
 *
 * The field elements are moved, never rebuilt, so anything typed survives
 * opening and closing "More details".
 */
import { h, render } from '../dom';
import { pinnedLogFields, setLogFieldPinned, type LogFieldKey } from '../prefs';

export interface PinnableField {
  key: LogFieldKey;
  /** Short name for the "More details" summary and the pin's tooltip. */
  label: string;
  el: HTMLElement;
}

const NS = 'http://www.w3.org/2000/svg';

function pinGlyph(): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M9 3h6l-1 6 4 4H6l4-4zM12 13v8');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('stroke-linecap', 'round');
  svg.append(path);
  return svg;
}

/**
 * Lay out `fields` (in the given order) as pinned-then-"More details".
 * `extra` always lives behind "More details" — fields too rare to pin (the
 * Log match backfill time).
 */
export function pinnableFields(fields: PinnableField[], extra: HTMLElement[] = []): HTMLElement {
  const root = h('div', { class: 'pinnable-fields' });
  let open = false;
  // Where each field sits while this card is open — read once, never re-read.
  const pinned = pinnedLogFields();

  const wrap = (f: PinnableField): HTMLElement => {
    const note = h('span', { class: 'pin-note', 'aria-live': 'polite' });
    let noteTimer = 0;
    const pin = h('button', { class: 'pin-btn', type: 'button' }, pinGlyph());
    const sync = (on: boolean): void => {
      pin.classList.toggle('is-on', on);
      pin.setAttribute('aria-pressed', on ? 'true' : 'false');
      pin.title = on ? `Always shown — click to tuck “${f.label}” into More details` : `Click to always show “${f.label}”`;
      pin.setAttribute('aria-label', on ? `Unpin ${f.label}` : `Always show ${f.label}`);
    };
    sync(pinned.has(f.key));
    pin.addEventListener('click', (e) => {
      e.stopPropagation();
      const on = !pinnedLogFields().has(f.key);
      setLogFieldPinned(f.key, on);
      sync(on);
      note.textContent = on ? 'Always shown from next time' : 'In More details from next time';
      // It sits over the end of the field's label, so it only stays long enough to read.
      clearTimeout(noteTimer);
      noteTimer = window.setTimeout(() => { note.textContent = ''; }, 3000);
    });
    return h('div', { class: 'pinnable' }, h('div', { class: 'pin-corner' }, note, pin), f.el);
  };

  const paint = (): void => {
    const shown = fields.filter((f) => pinned.has(f.key));
    const rest = fields.filter((f) => !pinned.has(f.key));
    const hiddenCount = rest.length + extra.length;
    const sub = open ? 'Pin a field to always show it' : rest.map((f) => f.label).join(' · ') || 'Backfill time';
    const toggle = hiddenCount
      ? h('button', {
          class: `more-details${open ? ' is-open' : ''}`,
          type: 'button',
          title: sub,
          'aria-expanded': open ? 'true' : 'false',
        },
        h('span', { class: 'more-details-title' }, 'More details'),
        h('span', { class: 'more-details-sub' }, sub),
        h('span', { class: 'more-details-chevron', 'aria-hidden': 'true' }, open ? '▴' : '▾'))
      : null;
    toggle?.addEventListener('click', () => { open = !open; paint(); });
    render(root,
      ...shown.map(wrap),
      toggle,
      open && hiddenCount
        ? h('div', { class: 'more-details-body' }, ...rest.map(wrap), ...extra)
        : null,
    );
  };
  paint();
  return root;
}
