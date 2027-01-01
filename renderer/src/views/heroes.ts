/**
 * Heroes — cards by default (UX board 06), grouped by what a hero does for
 * you (helps, about even, costs, too few games); the exact per-hero table
 * (sticky name column, a "Columns" menu) one switch away. Both open the
 * same drill-down drawer.
 */
import { h, render } from '../dom';
import type { HeroDetail, HeroSummary } from '../../../src/shared/contract';
import { bridge } from '../bridge';
import { duration, fmt, fmt1, games, pct, roleLabel, signed, wrState, shortDate } from '../format';
import { PALETTE, wrColor } from '../theme';
import { prefs } from '../prefs';
import { store } from '../store';
import { button, card, chip, emptyState, resultPill, segmented, statBox } from '../components/primitives';
import { openPopover } from '../components/popover';
import { roleIcon } from '../components/roleIcon';
import { dataTable, type Column } from '../components/table';
import { infoTip } from '../components/infoTip';
import { inlineLink } from '../components/inlineLink';
import { openDrawer } from '../components/overlay';
import { TREND_META, trendArrow } from '../components/trendArrow';
import { scopeCaption, viewHead, type ViewContext } from './view';
import { skeletonLines } from '../components/skeleton';

const MIN_GAMES_STEPS = [1, 5, 10] as const;

/** Sort order for the Trend column (H6) — worsening first under a descending arrow, matching the WR/net convention elsewhere. */
const TREND_ORDER: Record<string, number> = { declining: -1, flat: 0, improving: 1 };

export function heroes(ctx: ViewContext): HTMLElement {
  // Self-rating averages join by hero key (a multi-hero match's single rating
  // counts toward each hero, same convention as the winrate/per-10 columns).
  const ratingByHero = new Map(ctx.data.performance.byHero.map((b) => [b.key, b.avg]));
  // For the Δ WR column's "greyed under 5 games in either window" gate (C3).
  const prevHeroGames = new Map((ctx.data.previous?.heroStats ?? []).map((h) => [h.hero, h.games]));
  const LOW_SAMPLE = 5;
  // Column order is the display order; `get` drives sort, `render` is optional display formatting.
  const columns: Array<Column<HeroSummary>> = [
    { key: 'hero', label: 'Hero', get: (r) => r.hero },
    { key: 'role', label: 'Role', get: (r) => r.role ?? '', render: (r) => h('span', { class: 'tag tag--role' }, roleIcon(r.role)) },
    // 'Games', matching the Maps table's header (K7) — 'G' alone was the odd
    // one out among 'Games' / 'Games together' / a bare letter for the same
    // quantity across the app.
    { key: 'games', label: 'Games', get: (r) => r.games },
    // W-L (H5): the games column alone can't say whether a rounded credit is
    // signal or a coin-flip sample — Focus and Matches already show W-L.
    { key: 'wl', label: 'W-L', sortable: false, get: () => null, render: (r) => h('span', { class: 'num', style: { color: wrColor(r.winrate) } }, `${r.wins}W ${r.losses}L`) },
    // Net (C3): wins − losses, like Maps — plus is good on every screen.
    { key: 'net', label: 'Net', get: (r) => r.wins - r.losses, render: (r) => signed(r.wins - r.losses) },
    { key: 'winrate', label: 'Win %', get: (r) => r.winrate, render: (r) => h('span', { style: { color: wrColor(r.winrate) } }, pct(r.winrate)) },
    // ±SR (C2): a rounded credited-games count can't say whether a hero's
    // losses cost 5% or 50% — the data was already on disk, just never shown.
    { key: 'sr', label: 'Rank', get: (r) => r.srNet ?? null, render: (r) => (r.srNet === undefined ? '–' : `${signed(Math.round(r.srNet))}%`) },
    // Δ WR (C3): vs. the same hero's line in the previous comparison window —
    // only shown when one exists ("All time" has nothing before it). Greyed
    // (not hidden) below a 5-game floor on either side so a real number never
    // silently vanishes, it just reads as "don't trust this yet".
    ...(ctx.data.previous ? [{
      key: 'deltaWr', label: 'Change',
      get: (r: HeroSummary) => r.deltaWinrate ?? null,
      render: (r: HeroSummary) => {
        if (r.deltaWinrate === undefined) return '–';
        const lowSample = r.games < LOW_SAMPLE || (prevHeroGames.get(r.hero) ?? 0) < LOW_SAMPLE;
        const arrow = r.deltaWinrate > 0 ? '▴ ' : r.deltaWinrate < 0 ? '▾ ' : '';
        // Same ±10-point neutral band the Overview Rank KPI's own movement arrow uses.
        const deltaColor = r.deltaWinrate >= 10 ? PALETTE.win : r.deltaWinrate <= -10 ? PALETTE.loss : PALETTE.mid;
        return h('span', lowSample ? { class: 'u-dim' } : { style: { color: deltaColor } }, `${arrow}${signed(r.deltaWinrate)}`);
      },
    } as Column<HeroSummary>] : []),
    // Trend (H6): recent-vs-earlier verdict, reusing Focus's dimension-agnostic
    // read — 'is my Genji getting better this season?' used to need a drawer
    // open per hero; this answers it at a glance across the whole table.
    { key: 'trend', label: 'Trend', get: (r) => (r.trend ? TREND_ORDER[r.trend] : null), render: (r) => trendArrow(r.trend) ?? '–' },
    // Time (H5): total played minutes on the hero — the sample-size signal a
    // rounded game count can't carry (a 3-game hero at 9 minutes reads very
    // differently from one at 40).
    { key: 'minutes', label: 'Time', get: (r) => r.minutes, render: (r) => duration(r.minutes) },
    { key: 'kda', label: 'KDA', get: (r) => r.kda, render: (r) => r.kda.toFixed(1) },
    // render: dataTable no longer rounds a raw numeric cell for you (K1) — a
    // per-10 rate genuinely has decimals (fmt1, H5), same convention the
    // drawer's KDA and the match detail per-hero card already follow.
    { key: 'elims', label: 'Elims', get: (r) => r.per10?.eliminations ?? null, render: (r) => fmt1(r.per10?.eliminations) },
    { key: 'deaths', label: 'Deaths', get: (r) => r.per10?.deaths ?? null, render: (r) => fmt1(r.per10?.deaths) },
    { key: 'assists', label: 'Assists', get: (r) => r.per10?.assists ?? null, render: (r) => fmt1(r.per10?.assists) },
    { key: 'damage', label: 'Damage', get: (r) => r.per10?.damage ?? null, render: (r) => fmt(r.per10?.damage) },
    { key: 'healing', label: 'Heals', get: (r) => r.per10?.healing ?? null, render: (r) => fmt(r.per10?.healing) },
    { key: 'mitigation', label: 'Blocked', get: (r) => r.per10?.mitigation ?? null, render: (r) => fmt(r.per10?.mitigation) },
    {
      key: 'rating',
      // K8: 'RTG' alone was a bare abbreviation nobody could hover to
      // explain — a native `title` on a <th> is invisible to keyboard users
      // and gets clipped by the frameless window edge anyway.
      label: h('span', null, 'Rating', infoTip(
        'Your average self-rating (the 0–100 slider on Log Match / Review) on games with this hero, in the current range.',
        { label: 'What is Rating?' },
      )),
      get: (r) => ratingByHero.get(r.hero) ?? null,
      render: (r) => fmt(ratingByHero.get(r.hero)),
    },
  ];

  const layout = prefs.get('heroesLayout') ?? 'cards';
  const hiddenCols = new Set(prefs.get('heroHiddenColumns') ?? []);

  const minGames = prefs.get('minGames') ?? 1;
  // A cross-link (the Overview Heroes card, O3) must always land, even on a
  // hero below the persisted floor — scoped to just this visit, same
  // effective-floor-only-for-the-highlight pattern Maps' own cross-link uses (H4).
  const highlight = ctx.params.highlight;
  const highlightRow = highlight ? ctx.data.heroStats.find((r) => r.hero === highlight) : undefined;
  const effectiveMinGames = highlightRow && highlightRow.games < minGames ? 1 : minGames;
  const rows = ctx.data.heroStats.filter((r) => r.games >= effectiveMinGames);
  const hidden = ctx.data.heroStats.length - rows.length;
  // The cards already say it by group; only the table needs the pointer.
  const hint = layout === 'table' ? worstHeroHint(ctx) : undefined;
  // A column no hero has a value for (Rank before the first ±%) is only dashes.
  const filled = columns.filter((c) => c.sortable === false || !rows.length || rows.some((r) => c.get(r) != null));
  const shownColumns = filled.filter((c) => c.key === 'hero' || !hiddenCols.has(c.key));

  const minGamesChips = h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
    segmented({
      options: [{ value: 'cards', label: 'Cards' }, { value: 'table', label: 'Full table' }],
      value: layout,
      onChange: (v) => { prefs.set('heroesLayout', v); store.rerender(); },
    }),
    h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, 'at least'),
    ...MIN_GAMES_STEPS.map((n) =>
      chip(n === 1 ? '1 game' : `${n} games`, minGames === n, () => {
        prefs.set('minGames', n);
        store.rerender();
      }),
    ),
    // H5: the three numbering conventions this table leans on (per-10 minutes
    // PLAYED, not the wall clock; games/wins credited by hero time-share, not
    // whole-match counts; Time as the real sample-size signal a rounded game
    // count can't carry) used to live only in the source doc comment.
    infoTip(
      'Rates are per 10 minutes PLAYED (fight time, not the wall clock). Games and wins are credited by your time-share on the hero within each match — a hero played for a quarter of a won game earns 0.25 of a win, so the counts can be fractional-looking. Time is the real minutes behind that credit: a low game count with a lot of minutes is a steadier sample than the same count on quick swaps.',
      { label: 'How are these numbers computed?' },
    ),
    // Last, so switching the layout never moves the switch under the pointer.
    layout === 'table' ? columnsButton(filled, hiddenCols) : null,
  );

  const subtitle = layout === 'cards'
    ? `Who wins you games and who costs you some${hidden > 0 ? ` · ${hidden} with fewer games hidden` : ''}`
    : `Exact stats, per 10 minutes played · click a hero for details${hidden > 0 ? ` · ${hidden} with fewer games hidden` : ''}`;
  const view = h('div', { class: layout === 'cards' ? 'view view--wide' : 'view view--fill view--wide' },
    viewHead('Heroes', subtitle, minGamesChips),
    hint ? h('div', { class: 'hint', style: { margin: '0 0 8px' } }, hint) : null,
    layout === 'cards' && rows.length ? heroCards(ctx, rows, highlight) : null,
    layout === 'cards' && rows.length ? null : card({ class: 'card--flush heroes-table', style: { padding: '4px 10px 10px' } },
      dataTable({
        columns: shownColumns,
        rows,
        initialSort: { key: 'games', dir: -1 },
        persistSortAs: 'heroSort',
        onRowClick: (row) => openHeroDrawer(ctx, row.hero),
        // K9: a header over an empty tbody with no explanation used to be the
        // whole story here — choosing 10+ on a short range, or a role filter
        // that empties the list, now says why and offers a real way back.
        empty: !rows.length
          ? emptyState(ctx.data.heroStats.length
              // Heroes exist in range; the min-games floor is hiding all of them.
              ? {
                  body: `No hero has ${minGames}+ games in this range.`,
                  action: { label: 'Show all', run: () => { prefs.set('minGames', 1); store.rerender(); } },
                }
              // No games in range at all — offer the wider window when one exists,
              // same recovery Overview/Matches/Players already give.
              : {
                  body: 'No games in this range yet.',
                  ...(ctx.data.totalGamesAllTime > 0 && ctx.data.filters.days !== 'all'
                    ? { action: { label: 'Show all time', run: () => ctx.setFilter({ days: 'all' }) } }
                    : {}),
                })
          : undefined,
      }),
    ),
  );
  if (highlight) {
    setTimeout(() => {
      const target = [...view.querySelectorAll('table.data tbody tr td:first-child, .hero-card-name')]
        .find((el) => el.textContent?.trim() === highlight);
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ block: 'center' });
        target.classList.add('is-highlighted');
        setTimeout(() => target.classList.remove('is-highlighted'), 2400);
      }
    }, 0);
  }
  return view;
}

/** Open the hero drill-down drawer (also reachable from the command palette / cross-links). */
export function openHeroDrawer(ctx: ViewContext, hero: string): void {
  openDrawer((close) => {
    const body = h('div', null, skeletonLines('Loading hero', 6));
    bridge.heroDetail(hero, ctx.data.filters).then((d) => render(body, heroDetail(ctx, d, close)));
    return body;
  });
}

function heroDetail(ctx: ViewContext, d: HeroDetail, close: () => void): HTMLElement {
  const s = d.stats;
  const p = s?.per10;
  // Games desc (weightedGroupBy's own order) with winrate as a tiebreak — the
  // common all-1-game case used to read as random, since every map's credit
  // ties and nothing broke the tie (H7).
  const byMap = [...d.byMap].sort((a, b) => b.games - a.games || b.winrate - a.winrate);
  return h('div', null,
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', justifyContent: 'space-between' } },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px' } },
        roleIcon(s?.role),
        h('h3', { style: { fontSize: 'var(--fs-display)' } }, d.hero),
      ),
      ctx.data.pro.full ? targetButton(ctx, d.hero, close) : null,
    ),
    h('p', { class: 'u-muted', style: { fontSize: 'var(--fs-body)', margin: '2px 0 2px' } },
      `${d.overall.games} games · ${pct(d.overall.winrate)} winrate · ${d.overall.wins}W ${d.overall.losses}L`),
    // H7: states plainly that these numbers follow the filter bar, not a hero's all-time record.
    h('p', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', margin: '0 0 14px' } }, scopeCaption(ctx.data.filters, ctx.data.options.seasons)),
    formStrip(s),
    s
      ? h('div', { class: 'stat-grid' },
          statBox(s.kda.toFixed(1), 'KDA'),
          statBox(fmt1(p?.eliminations), 'Elims/10'),
          statBox(fmt1(p?.deaths), 'Deaths/10'),
          statBox(fmt(p?.damage), 'Dmg/10'),
          statBox(fmt(p?.healing), 'Heal/10'),
          statBox(fmt(p?.mitigation), 'Mit/10'),
        )
      : null,
    section('By map', byMap.length
      ? byMap.map((m) => h('div', { class: 'row', style: { padding: '6px 0' } },
          inlineLink(m.key, {
            class: 'row-main',
            style: { fontSize: 'var(--fs-body)', textAlign: 'left' },
            title: `Open your ${m.key} matches`,
            onClick: () => { close(); ctx.navigate('matches', { map: m.key }); },
          }),
          h('span', { style: { color: wrColor(m.winrate) } }, pct(m.winrate)),
          // W-L instead of a bare credited-games count (H7) — the number that
          // decides whether a map's winrate here is signal, in the same
          // vocabulary the overall line above already uses.
          h('span', { class: 'u-dim num', style: { fontSize: 'var(--fs-caption)', width: '56px', textAlign: 'right' } }, `${m.wins}W ${m.losses}L`),
        ))
      : [h('div', { class: 'hint' }, '—')]),
    section('Recent', d.recent.length
      ? d.recent.map((r) => h('div', {
          class: 'row is-clickable', style: { padding: '6px 0', cursor: 'pointer' },
          // Recent rows used to be inert text (H7) — every other match list in
          // the app opens the detail page on a click; this one just never did.
          on: { click: () => { close(); ctx.navigate('matchDetail', { matchId: r.matchId }); } },
        },
          resultPill(r.result),
          h('span', { class: 'row-main', style: { fontSize: 'var(--fs-body)' } }, r.map),
          h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, `${r.account} · ${shortDate(r.timestamp)}`),
        ))
      : [h('div', { class: 'hint' }, '—')]),
  );
}

/**
 * The last-10-games form strip (H6): a small W/L pill per decided game, the
 * same trend arrow the table's Trend column shows, and the window's winrate
 * delta vs the hero's full range — "is this hero getting better lately?"
 * answered without opening a second drawer.
 */
function formStrip(s: HeroSummary | null): HTMLElement | null {
  if (!s?.form?.results.length) return null;
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', margin: '0 0 14px' } },
    h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', marginRight: '2px' } }, `Last ${s.form.results.length}`),
    ...s.form.results.map((r) => resultPill(r)),
    trendArrow(s.trend),
    s.form.deltaPp !== undefined
      ? h('span', { class: 'u-dim num', style: { fontSize: 'var(--fs-caption)' } }, `${signed(s.form.deltaPp)}pp vs range`)
      : null,
  );
}

/** Under this many credited games a hero gets no verdict. */
const CARD_MIN_GAMES = 3;

/**
 * The cards in groups, so the verdict is the heading and not a sentence on
 * every card; within a group what matters most comes first. Heroes without
 * enough games wait in a fold, open only when a link points at one of them.
 */
function heroCards(ctx: ViewContext, rows: HeroSummary[], highlight: string | undefined): HTMLElement {
  const net = (r: HeroSummary): number => r.wins - r.losses;
  const solid = rows.filter((r) => r.games >= CARD_MIN_GAMES).sort((a, b) => net(b) - net(a));
  const few = rows.filter((r) => r.games < CARD_MIN_GAMES).sort((a, b) => b.games - a.games);
  const grid = (list: HeroSummary[]): HTMLElement => h('div', { class: 'hero-cards' }, ...list.map((r) => heroCard(ctx, r)));
  const group = (title: string, list: HeroSummary[]): HTMLElement | null => (list.length
    ? h('section', null, h('h3', { class: 'group-title' }, title), grid(list))
    : null);
  const inState = (state: string): HeroSummary[] => solid.filter((r) => wrState(r.winrate) === state);
  return h('div', { class: 'stack', style: { gap: '22px' } },
    group('Helps you', inState('win')),
    group('About even', inState('mid')),
    group('Costs you', inState('loss').reverse()),
    few.length
      ? h('details', { class: 'fold', open: !solid.length || few.some((r) => r.hero === highlight) },
          h('summary', null, `Too few games to tell (${few.length})`), grid(few))
      : null,
  );
}

function heroCard(ctx: ViewContext, r: HeroSummary): HTMLElement {
  return h('button', {
    class: 'hero-card',
    title: `Open ${r.hero}`,
    on: { click: () => openHeroDrawer(ctx, r.hero) },
  },
    h('div', { class: 'hero-card-head' },
      h('span', { class: 'tag tag--role' }, roleIcon(r.role)),
      h('span', { class: 'hero-card-name' }, r.hero),
      // Only a change is worth a mark; every card saying "steady" is noise.
      r.trend && r.trend !== 'flat'
        ? h('span', { style: { color: TREND_META[r.trend].color, fontSize: 'var(--fs-body)' }, title: `${TREND_META[r.trend].label} — recent games against earlier ones` }, TREND_META[r.trend].arrow)
        : null,
    ),
    h('div', { class: 'hero-card-stats' },
      h('span', { class: 'hero-card-wr', style: { color: r.games >= CARD_MIN_GAMES ? wrColor(r.winrate) : 'var(--muted)' } }, pct(r.winrate)),
      h('span', { class: 'u-dim' }, games(r.games)),
    ),
  );
}

/** The full table's "Columns" menu — switch off what you never read; Hero always stays. */
function columnsButton(columns: Array<Column<HeroSummary>>, hiddenCols: Set<string>): HTMLElement {
  const btn = button('Columns', { variant: 'ghost' });
  btn.addEventListener('click', () => {
    openPopover(btn, () => h('div', { class: 'stack', style: { gap: '6px', minWidth: '180px' } },
      h('div', { class: 'field-label' }, 'Show columns'),
      ...columns.filter((c) => c.key !== 'hero').map((c) => {
        const box = h('input', { type: 'checkbox' }) as HTMLInputElement;
        box.checked = !hiddenCols.has(c.key);
        box.addEventListener('change', () => {
          if (box.checked) hiddenCols.delete(c.key); else hiddenCols.add(c.key);
          prefs.set('heroHiddenColumns', [...hiddenCols]);
        });
        return h('label', { class: 'columns-opt' }, box, typeof c.label === 'string' ? c.label : 'Rating');
      }),
    ), { onClose: () => store.rerender() });
  });
  return btn;
}

/**
 * "Sort by what costs me most" answered before you even touch a column
 * header (C3): the hero with the most net losses this range, alongside its
 * own role's overall winrate for context on how much of an outlier it is.
 * `≥3` games so a single unlucky game can't headline the whole table.
 */
function worstHeroHint(ctx: ViewContext): string | undefined {
  const worst = [...ctx.data.heroStats]
    .filter((r) => r.games >= 3 && r.losses > r.wins)
    .sort((a, b) => (b.losses - b.wins) - (a.losses - a.wins))[0];
  if (!worst) return undefined;
  const role = worst.role ? ctx.data.byRole.find((g) => g.key === worst.role) : undefined;
  const roleText = role ? ` · ${roleLabel(role.key)} overall ${pct(role.winrate)} over ${games(role.games)}` : '';
  return `Most games lost on ${worst.hero} (${pct(worst.winrate)} over ${games(worst.games)})${roleText}`;
}

/** Quick-create a practice target scoped to this hero (C3) — same pre-fill idiom as Focus's own "＋ target" (H1), reused here so the builder opens already scoped instead of just named. */
function targetButton(ctx: ViewContext, hero: string, close: () => void): HTMLElement {
  return h('button', {
    class: 'btn btn--ghost',
    style: { padding: '3px 8px', fontSize: 'var(--fs-caption)', flex: '0 0 auto' },
    title: `Create a practice target for ${hero}`,
    on: {
      click: () => {
        close();
        ctx.navigate('targets', { prefillName: `Practice ${hero}: warm up unranked + review one replay`, prefillHeroes: [hero] });
      },
    },
  }, '＋ target');
}

function section(title: string, rows: Node[]): HTMLElement {
  return h('div', null,
    h('h4', { style: { fontSize: 'var(--fs-caption)', color: 'var(--muted-2)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '16px 0 6px' } }, title),
    ...rows,
  );
}
