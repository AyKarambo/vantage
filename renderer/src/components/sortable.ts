/**
 * Drag to reorder. Items carry `data-sort-key`; pressing anywhere on an item's
 * `data-sort-handle` and moving picks it up, and the others make room as it
 * passes them. The grip inside does the same with ↑ and ↓.
 *
 * Listens on `window` rather than capturing the pointer: the item moves in the
 * DOM while it is dragged, which would end a capture.
 */
import { h } from '../dom';

/** How far a press must travel before it is a drag and no longer a click. */
const DRAG_START_PX = 5;
/** Dragging this close to the edge of the scrolling area scrolls it. */
const EDGE_PX = 48;

/** The ⠿ a reorderable item starts with. */
export function sortGrip(label: string): HTMLElement {
  const title = `Drag to move ${label}, or press ↑ and ↓`;
  return h('button', { class: 'sort-grip', 'data-sort-grip': '', title, 'aria-label': title }, '⠿');
}

export function makeSortable(container: HTMLElement, onSort: (keys: string[]) => void): void {
  container.classList.add('sortable');
  const items = (): HTMLElement[] =>
    [...container.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.dataset.sortKey !== undefined);
  const keys = (): string[] => items().map((i) => i.dataset.sortKey!);

  container.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const grip = (e.target as HTMLElement).closest<HTMLElement>('[data-sort-grip]');
    const item = grip?.closest<HTMLElement>('[data-sort-key]');
    if (!grip || !item) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'ArrowUp') item.previousElementSibling?.before(item);
    else item.nextElementSibling?.after(item);
    grip.focus();
    onSort(keys());
  });

  container.addEventListener('pointerdown', (down) => {
    const target = down.target as HTMLElement;
    const item = target.closest('[data-sort-handle]')?.closest<HTMLElement>('[data-sort-key]');
    if (!item || down.button !== 0) return;
    const before = keys();
    const scroller = container.closest<HTMLElement>('.content');
    const grabbedAt = down.clientY - item.getBoundingClientRect().top;
    let pointerY = down.clientY;
    let dragging = false;
    let cancelled = false;

    /** Put the item under the pointer and let the others make room. */
    const place = (): void => {
      const top = container.getBoundingClientRect().top;
      // offsetTop ignores transforms, so an item still sliding aside counts where it will end up.
      const next = items().find((i) => i !== item && top + i.offsetTop + i.offsetHeight / 2 > pointerY) ?? null;
      const sibling = item.nextElementSibling;
      if (next !== sibling) slide(items().filter((i) => i !== item), () => container.insertBefore(item, next));
      item.style.transform = `translateY(${pointerY - grabbedAt - top - item.offsetTop}px)`;
    };
    const autoScroll = (): void => {
      if (!dragging || cancelled) return;
      const box = scroller?.getBoundingClientRect();
      const step = !box ? 0 : pointerY < box.top + EDGE_PX ? -8 : pointerY > box.bottom - EDGE_PX ? 8 : 0;
      if (scroller && step) { scroller.scrollTop += step; place(); }
      requestAnimationFrame(autoScroll);
    };
    const onMove = (e: PointerEvent): void => {
      pointerY = e.clientY;
      if (cancelled) return;
      if (!dragging) {
        if (Math.abs(pointerY - down.clientY) < DRAG_START_PX) return;
        dragging = true;
        item.classList.add('is-dragging');
        requestAnimationFrame(autoScroll);
      }
      place();
    };
    const drop = (): void => {
      item.classList.remove('is-dragging');
      item.style.transform = '';
    };
    /** Escape: everything back where it was; the press itself still has to end. */
    const cancel = (): void => {
      cancelled = true;
      drop();
      const all = items();
      for (const k of before) container.append(...all.filter((i) => i.dataset.sortKey === k));
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !dragging) return;
      e.stopPropagation();
      cancel();
    };
    const end = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKey, true);
      if (!dragging) return;
      dragging = false;
      drop();
      // A tall tile can land with its header above the visible part: follow it there.
      if (scroller && item.getBoundingClientRect().top < scroller.getBoundingClientRect().top) item.scrollIntoView({ block: 'start' });
      // The release also clicks what it lands on, and a tile's title folds it on a click.
      const swallow = (e: Event): void => { e.stopPropagation(); e.preventDefault(); };
      window.addEventListener('click', swallow, true);
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
      if (!cancelled && keys().join() !== before.join()) onSort(keys());
    };
    const onPointerCancel = (): void => { cancel(); end(); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKey, true);
  });
}

/** Run a DOM change and let the elements it moved glide to their new place. */
function slide(els: HTMLElement[], change: () => void): void {
  const from = els.map((el) => el.offsetTop);
  change();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  els.forEach((el, i) => {
    const moved = from[i] - el.offsetTop;
    if (moved) el.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
  });
}
