/**
 * Settings — categories on the left, one category's card on the right (UX board
 * 09). The search box looks through every category at once and understands
 * everyday words ("zoom" finds Text size).
 */
import { h } from '../../dom';
import { store, type SettingsSection } from '../../store';
import { viewHead, type ViewContext } from '../view';
import { settingsSections } from './general';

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
  rank: ['skill rating', 'accounts'],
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
  order: ['live screen'],
  layout: ['live screen', 'density'],
  scoreboard: ['live screen'],
  season: ['master data', 'seasons'],
};

/** The query plus its synonyms, all lowercase. */
export function settingsSearchTerms(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return [q, ...(SYNONYMS[q] ?? [])];
}

// Module-level (not per-render): a toggle's `ctx.refresh()` rebuilds this view,
// and the player must stay on the category (and search) they were in.
const START: SettingsSection = 'accounts';
let current: SettingsSection = START;
let query = '';
// The deep-link section already opened for THIS visit (#339) — `ViewParams.section`
// survives every same-route re-render and must not pull the player back.
let openedLink: SettingsSection | null = null;
store.subscribe((state) => {
  if (state.view !== 'settings') {
    current = START;
    query = '';
    openedLink = null;
  }
});

export function settings(ctx: ViewContext): HTMLElement {
  const link = ctx.params.section;
  if (link && link !== openedLink) {
    openedLink = current = link;
    query = '';
  }

  const sections = settingsSections(ctx);
  const noMatch = h('div', { class: 'hint' });
  const search = h('input', {
    class: 'vt-input settings-search', type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', value: query,
    on: { input: () => { query = search.value; show(); } },
  }) as HTMLInputElement;
  const items = sections.map(({ key, label }) => h('button', {
    class: 'settings-rail-item',
    on: { click: () => { current = key; query = search.value = ''; show(); } },
  }, label));

  /** With a search, every card it hits; otherwise just the chosen category's. */
  function show(): void {
    const terms = settingsSearchTerms(query);
    let shown = 0;
    sections.forEach(({ key, label, el }, i) => {
      const text = `${label} ${el.textContent ?? ''}`.toLowerCase();
      const visible = terms.length ? terms.some((t) => text.includes(t)) : key === current;
      el.classList.toggle('hidden', !visible);
      items[i].classList.toggle('is-active', !terms.length && key === current);
      if (visible) shown += 1;
    });
    noMatch.classList.toggle('hidden', shown > 0);
    noMatch.textContent = shown ? '' : `Nothing matches “${query.trim()}”.`;
  }
  show();

  return h('div', { class: 'view' },
    viewHead('Settings', 'Changes apply right away'),
    h('div', { class: 'settings-layout' },
      h('nav', { class: 'settings-rail', 'aria-label': 'Settings categories' }, search, ...items),
      h('div', { class: 'stack', style: { minWidth: '0' } }, noMatch, ...sections.map((s) => s.el))),
  );
}
