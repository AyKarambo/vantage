/**
 * The optional half of Log match and Review: fields the player pinned stay in
 * view, the rest sit behind one "More details" button that names what's inside.
 * A pin beside each field moves it between the two on the spot (and remembers
 * it — the same setting Settings › Coaching › Quick Log edits), so whoever
 * always enters their skill rating never has to open anything for it.
 *
 * The field elements are moved, never rebuilt, so anything typed survives a
 * pin toggle or opening and closing "More details".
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

  const wrap = (f: PinnableField, pinned: boolean): HTMLElement => {
    const pin = h('button', {
      class: `pin-btn${pinned ? ' is-on' : ''}`,
      type: 'button',
      title: pinned ? `Move “${f.label}” into More details` : `Always show “${f.label}”`,
      'aria-label': pinned ? `Unpin ${f.label}` : `Always show ${f.label}`,
      'aria-pressed': pinned ? 'true' : 'false',
    }, pinGlyph());
    pin.addEventListener('click', (e) => {
      e.stopPropagation();
      setLogFieldPinned(f.key, !pinned);
      paint();
    });
    return h('div', { class: 'pinnable' }, pin, f.el);
  };

  const paint = (): void => {
    const pinned = pinnedLogFields();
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
      ...shown.map((f) => wrap(f, true)),
      toggle,
      open && hiddenCount
        ? h('div', { class: 'more-details-body' }, ...rest.map((f) => wrap(f, false)), ...extra)
        : null,
    );
  };
  paint();
  return root;
}
