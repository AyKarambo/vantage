/**
 * Settings — a category rail on the left (UX board 09) with a search box that
 * understands everyday words ("zoom" finds Text size), General's cards on the
 * right, and Master Data (heroes/maps/seasons) as its own category.
 */
import { h, render } from '../../dom';
import { store, type SettingsSection } from '../../store';
import { viewHead, type ViewContext } from '../view';
import { generalTab } from './general';
import { masterDataTab } from './masterData';

type SettingsTab = 'general' | 'masterData';

/**
 * The section rail (W1): every card on the General tab, in reading order —
 * clicking one switches to General (if needed) and scrolls/flashes that card
 * into view, the same idiom Maps' `highlight` param already uses for a map
 * bar. Each `key` must match a `data-settings-section` the card below it
 * carries (`general.ts`).
 */
const SETTINGS_SECTIONS: ReadonlyArray<{ key: SettingsSection; label: string }> = [
  { key: 'pro', label: 'Vantage Pro' },
  { key: 'accounts', label: 'Accounts' },
  { key: 'quickLog', label: 'Quick Log' },
  { key: 'coaching', label: 'Coaching' },
  { key: 'appBehavior', label: 'App behavior' },
  { key: 'appearance', label: 'Appearance' },
  { key: 'diagnostics', label: 'Diagnostics' },
  { key: 'dataStorage', label: 'Data storage' },
  { key: 'import', label: 'Import' },
  ...(__DEV_TOOLS__ ? [{ key: 'developer' as const, label: 'Developer' }] : []),
];

/**
 * Everyday words for what the cards call something else — a search for the
 * key also looks for these. Lowercase; the cards' own text is searched too.
 */
const SYNONYMS: Record<string, string[]> = {
  zoom: ['text size', 'scale'],
  font: ['text size'],
  bigger: ['text size'],
  smaller: ['text size', 'density'],
  compact: ['density'],
  dark: ['appearance', 'theme'],
  light: ['appearance', 'theme'],
  theme: ['appearance'],
  color: ['appearance', 'winrate colours', 'colour'],
  colour: ['appearance', 'color'],
  sr: ['skill rating', 'rank'],
  rank: ['skill rating', 'manage ranks'],
  battletag: ['account'],
  alt: ['account'],
  smurf: ['account'],
  tray: ['close to tray', 'app behavior'],
  startup: ['run at login', 'login'],
  autostart: ['run at login'],
  backup: ['data storage', 'export'],
  export: ['notion', 'data storage'],
  folder: ['data storage', 'location'],
  delete: ['forget', 'remove', 'delete'],
  log: ['logs', 'diagnostics', 'quick log'],
  debug: ['diagnostics', 'logs'],
  break: ['break reminder'],
  tilt: ['mental', 'break reminder'],
  reminder: ['break reminder', 'nudge'],
  subscription: ['vantage pro'],
  premium: ['vantage pro'],
  pro: ['vantage pro'],
  csv: ['import'],
  demo: ['demo data'],
  hero: ['master data', 'heroes'],
  map: ['master data', 'maps'],
  season: ['master data', 'seasons'],
};

/** The query plus its synonyms, all lowercase. */
export function settingsSearchTerms(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return [q, ...(SYNONYMS[q] ?? [])];
}

// Module-level (not per-render) so a same-view remount — e.g. a master-data
// edit calling store.refresh(), which gives the shell a new data snapshot and
// re-invokes this view function — doesn't visibly snap the user back to
// General mid-edit. `onLeftSettings` resets it the moment the user actually
// navigates elsewhere, so re-entering Settings still always starts on General.
let activeTab: SettingsTab = 'general';
let onSettings = false;
// The deep-link section already revealed for THIS visit (#339). `ViewParams.section`
// survives every same-route re-render — a toggle's `ctx.refresh()`, a winrate-scheme
// `store.rerender()` — and re-running the reveal on each one is what yanked the
// page back up to that card after the shell had restored the scroll position.
// Reset on leaving Settings, so the next arrival with a section reveals again.
let revealedSection: SettingsSection | null = null;
store.subscribe((state) => {
  if (state.view !== 'settings') {
    onSettings = false;
    revealedSection = null;
  }
});

/** Scroll a General-tab card into view and flash it (W1) — mirrors Maps' `highlight` idiom, targeted by a stable data attribute instead of text matching. */
function revealSection(root: HTMLElement, key: SettingsSection): void {
  setTimeout(() => {
    const target = root.querySelector<HTMLElement>(`[data-settings-section="${key}"]`);
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    target.classList.add('is-highlighted');
    setTimeout(() => target.classList.remove('is-highlighted'), 2400);
  }, 0);
}

export function settings(ctx: ViewContext): HTMLElement {
  if (!onSettings) {
    activeTab = 'general';
    onSettings = true;
  }

  const body = h('div', { class: 'stack settings-body', style: { gap: '18px' } });
  const railItems: HTMLElement[] = [];
  const markActive = (el: HTMLElement | null): void => { for (const b of railItems) b.classList.toggle('is-active', b === el); };
  const draw = (tab: SettingsTab): void => {
    activeTab = tab;
    render(body, tab === 'general' ? generalTab(ctx) : masterDataTab(ctx));
  };

  const railItem = (label: string, onClick: () => void): HTMLElement => {
    const el = h('button', { class: 'settings-rail-item', on: { click: () => { search.value = ''; markActive(el); onClick(); } } }, label);
    railItems.push(el);
    return el;
  };

  // Search filters General's cards in place: a card stays when its own text,
  // or a synonym of the query, appears in it.
  const search = h('input', {
    class: 'vt-input settings-search', type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings',
  }) as HTMLInputElement;
  const noMatch = h('div', { class: 'hint', style: { display: 'none' } });
  search.addEventListener('input', () => {
    if (activeTab !== 'general') draw('general');
    markActive(null);
    const terms = settingsSearchTerms(search.value);
    let shown = 0;
    // The outermost tagged cards only — Quick Log and Developer sit inside other cards.
    const cards = [...body.querySelectorAll<HTMLElement>('[data-settings-section]')]
      .filter((el) => !el.parentElement?.closest('[data-settings-section]'));
    for (const el of cards) {
      const text = el.textContent?.toLowerCase() ?? '';
      const hit = !terms.length || terms.some((t) => text.includes(t));
      el.style.display = hit ? '' : 'none';
      if (hit) shown += 1;
    }
    noMatch.style.display = terms.length && !shown ? '' : 'none';
    noMatch.textContent = `Nothing matches “${search.value.trim()}”.`;
  });

  const rail = h('nav', { class: 'settings-rail', 'aria-label': 'Settings categories' },
    search,
    ...SETTINGS_SECTIONS.map(({ key, label }) => railItem(label, () => {
      if (activeTab !== 'general') draw('general');
      revealSection(body, key);
    })),
    railItem('Master Data', () => draw('masterData')),
  );
  draw(activeTab);
  if (activeTab === 'masterData') markActive(railItems[railItems.length - 1]);

  // A deep link (About/FAQ's cross-links) — General is already the default
  // tab, so this only needs to reveal the target card. Only on arrival (or a
  // NEW section), never on a re-render of the same route.
  if (ctx.params.section && ctx.params.section !== revealedSection) {
    revealedSection = ctx.params.section;
    revealSection(body, ctx.params.section);
  }

  return h('div', { class: 'view' },
    viewHead('Settings', 'Accounts, app behavior, coaching nudges, appearance, diagnostics'),
    h('div', { class: 'settings-layout' }, rail, h('div', { style: { minWidth: '0' } }, noMatch, body)),
  );
}
