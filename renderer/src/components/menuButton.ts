import { h } from '../dom';
import { openPopover } from './popover';
import { button } from './primitives';

/** A quiet ⋯ for the actions of a row or card that are needed now and then, not every time. */
export function menuButton(label: string, items: Array<{ label: string; title?: string; run: () => void }>): HTMLElement {
  const btn = h('button', { class: 'match-row-menu', title: label, 'aria-label': label }, '⋯');
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openPopover(btn, (close) => h('div', { class: 'stack', style: { gap: '6px', minWidth: '200px' } },
      ...items.map((i) => button(i.label, {
        variant: 'ghost', class: 'btn--block', title: i.title, onClick: () => { close(); i.run(); },
      }))));
  });
  return btn;
}
