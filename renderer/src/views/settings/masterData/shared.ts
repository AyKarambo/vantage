import { h, render } from '../../../dom';
import { infoTip } from '../../../components/infoTip';

/** What was typed into each group's search — an edit rebuilds the lists, the search stays. */
const searches = new Map<string, string>();

/**
 * Rows behind a search field: fifty-odd heroes with a Remove button each are a
 * wall nobody reads, and you always know which one you came to change.
 */
export function mdSearch(title: string, rows: ReadonlyArray<{ name: string; el: HTMLElement }>): HTMLElement {
  const list = h('div', { class: 'stack', style: { gap: '6px' } });
  const input = textInput(searches.get(title) ?? '', `Search ${rows.length} ${title.toLowerCase()} to change one`);
  input.type = 'search';
  input.setAttribute('aria-label', `Search ${title.toLowerCase()}`);
  const paint = (): void => {
    const q = input.value.trim().toLowerCase();
    searches.set(title, input.value);
    const hits = q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : [];
    render(list, ...(q && !hits.length ? [h('div', { class: 'hint' }, 'Not in the list — add it below.')] : hits.map((r) => r.el)));
  };
  input.addEventListener('input', paint);
  paint();
  return h('div', { class: 'stack', style: { gap: '6px' } }, input, list);
}

/** A titled sub-group inside the master-data card; `info` is its explanation, behind an ⓘ after the title (#339). */
export function mdGroup(title: string, info: string, rows: Node[], addForm: Node): HTMLElement {
  return h('div', null,
    h('div', { style: { fontSize: 'var(--fs-body)', fontWeight: '600', marginBottom: '8px' } },
      title, infoTip(info, { label: `About ${title}` })),
    h('div', { class: 'stack', style: { gap: '6px' } }, ...rows, addForm),
  );
}

/** A one-line editor row (label/controls left, actions right). `muted` dims inactive maps. */
export function mdRow(muted: boolean, ...children: Node[]): HTMLElement {
  return h('div', {
    style: {
      display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap',
      padding: '4px 0', ...(muted ? { opacity: '0.55' } : {}),
    },
  }, ...children);
}

export function textInput(value: string, placeholder: string): HTMLInputElement {
  return h('input', { class: 'vt-input', type: 'text', value, placeholder }) as HTMLInputElement;
}
