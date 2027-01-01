/** Maps — by game mode, your best and worst maps, and which ones are getting better or worse. */
import { h } from '../dom';
import type { DashboardData, Group, ScoreSplit } from '../../../src/shared/contract';
import { MAP_MIN_GAMES, modeGroups, splitUnknownMap } from '../../../src/core/analytics';
import { makeMapMode, type MapModeResolver } from '../../../src/core/masterData';
import { fmt, games, int, pct, signed } from '../format';
import { wrColor } from '../theme';
import { horizontalBars } from '../charts/plots';
import { button, chip, statBar } from '../components/primitives';
import { chartCard } from '../components/chartCard';
import { mapFormCard } from '../components/mapForm';
import { clickableRow } from '../components/clickableRow';
import { prefs } from '../prefs';
import { store } from '../store';
import { scopeCaption, viewHead, type ViewContext } from './view';

/** How many maps the ranking shows at each end before "Show all". */
const ENDS = 5;
const MIN_GAMES_STEPS = [1, 3, 5] as const;

/** Set by a mode-card click (H4); checked once on the next render, then cleared. */
let scrollToRanking = false;

/** The ranking's "Show all" — kept across re-renders, not across restarts. */
let showAllMaps = false;

export function maps(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  const mapModeOf = makeMapMode(d.masterData.maps);
  const minMapGames = prefs.get('minMapGames') ?? MAP_MIN_GAMES;
  const modeFilter = prefs.get('mapModeFilter');
  // 'Unknown' (a game GEP never reported a map for) is a placeholder, not a
  // map: its games stay in every total but it is left out of the map list, the
  // map count and the mode roll-up — and the subtitle names how many.
  const { maps: mapGroups, unknownGames } = splitUnknownMap(d.byMap);
  const modes = modeGroups(mapGroups, mapModeOf);

  // Cross-links must always land (H4): a mode card, the Overview scatter, a
  // Focus row, the Heroes drawer's By-map rows and the palette's Map entries
  // all point at ONE specific map — never silently hide it because it sits
  // below the persisted floor or outside the persisted mode filter from a
  // previous visit. Scoped to the highlighted map only; every other map still
  // respects the real, persisted floor/filter.
  const highlight = ctx.params.highlight;
  const highlightMap = highlight ? mapGroups.find((m) => m.key === highlight) : undefined;
  const modeBlocksHighlight = !!(highlightMap && modeFilter && mapModeOf(highlightMap.key) !== modeFilter);
  const effectiveMode = modeBlocksHighlight ? undefined : modeFilter;
  const effectiveMinGames = highlightMap && highlightMap.games < minMapGames ? 1 : minMapGames;

  const modeScoped = effectiveMode ? mapGroups.filter((m) => mapModeOf(m.key) === effectiveMode) : mapGroups;
  // The floor filter falls back to EVERY scoped map (including 1-game ones)
  // once nothing meets it, so the subtitle would otherwise keep claiming a
  // floor that isn't actually being applied (F1).
  const meetingFloor = modeScoped.filter((m) => m.games >= effectiveMinGames);
  const belowFloor = modeScoped.filter((m) => m.games < effectiveMinGames);
  const floorActive = meetingFloor.length > 0;
  // F4: below-floor maps used to vanish outright the moment ANY map cleared
  // the floor — "my maps disappeared" the instant a first map hit 3 games.
  // They now coexist, sorted after the qualified ones and rendered dimmed
  // (below), so nothing about the ranking is a cliff at the threshold.
  const ranked = floorActive
    ? [...sortByWinrate(meetingFloor), ...sortByWinrate(belowFloor)]
    : sortByWinrate(modeScoped);

  const rankingControls = h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
    h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, 'at least'),
    ...MIN_GAMES_STEPS.map((n) => chip(n === 1 ? '1 game' : `${n} games`, minMapGames === n, () => {
      prefs.set('minMapGames', n);
      store.rerender();
    })),
  );

  // F4: an honest subtitle either way — which floor is actually being
  // applied (and how many maps sit below it, dimmed rather than hidden), or
  // the plain fact that no map has reached it yet.
  const sub = floorActive
    ? `${effectiveMode ? `${effectiveMode} only` : 'best to worst'}${belowFloor.length > 0 ? ` · ${belowFloor.length} with fewer games` : ''}`
    : `no map has ${games(effectiveMinGames)} yet — showing all ${modeScoped.length}`;

  const bars = (list: readonly Group[]): HTMLElement => horizontalBars(list.map((m) => ({
    label: m.key, winrate: m.winrate, games: m.games,
    dimmed: floorActive && m.games < effectiveMinGames,
  })));
  // The middle of the list answers nothing: lead with both ends. A cross-link
  // points at one map, which may be in the middle — then show everything.
  const solid = floorActive ? ranked.slice(0, meetingFloor.length) : ranked;
  const showAll = showAllMaps || highlightMap !== undefined;
  const split = solid.length > ENDS * 2;
  const toggle = split || solid.length < ranked.length
    ? button(showAll ? 'Show fewer' : `Show all ${ranked.length} maps`, {
        variant: 'ghost', onClick: () => { showAllMaps = !showAll; store.rerender(); },
      })
    : null;
  const ranking = showAll ? bars(ranked) : split
    ? h('div', { class: 'map-ends' },
        h('div', null, h('div', { class: 'field-label' }, 'Best'), bars(solid.slice(0, ENDS))),
        h('div', null, h('div', { class: 'field-label' }, 'Worst'), bars(solid.slice(-ENDS).reverse())))
    : bars(solid);

  const view = h('div', { class: 'view' },
    viewHead('Maps', mapsSubtitle(d, mapGroups.length, unknownGames)),
    h('div', { class: 'grid-3' }, ...modes.map((g) =>
      modeCard(g, modeFilter === g.key, modeBestWorst(mapGroups, g.key, mapModeOf, minMapGames), d.scoreSplits.byMode[g.key], () => {
        // The selected card is also the way back to every mode.
        if (modeFilter === g.key) prefs.remove('mapModeFilter');
        else { prefs.set('mapModeFilter', g.key); scrollToRanking = true; }
        store.rerender();
      }))),
    chartCard({
      title: 'Winrate by map',
      sub,
      class: 'maps-ranking-card',
      extraActions: rankingControls,
      columns: [
        { key: 'map', label: 'Map' },
        { key: 'mode', label: 'Mode' },
        { key: 'winrate', label: 'Winrate', render: (v) => pct(v as number) },
        { key: 'net', label: 'Net', render: (v) => signed(v as number) },
        // Net SR (C2) beside net wins — a 3-loss map that cost −60% is a more
        // urgent fix than one that cost −45%, and the data was already on disk.
        { key: 'sr', label: 'Rank', render: (v) => (v == null ? '—' : `${signed(Math.round(v as number))}%`) },
        { key: 'games', label: 'Games' },
        { key: 'rating', label: 'Rating', render: (v) => fmt(v as number | null) }, // matches Heroes' wording (K7)
      ],
      // Raw values, not pre-formatted strings (K1) — `render` above formats
      // them; `get` (chartCard.ts) sorts the same raw number, so WR/Net/Rtg
      // order correctly instead of comparing '100%' < '25%' as strings.
      rows: ranked.map((m) => ({
        map: m.key,
        mode: mapModeOf(m.key),
        winrate: m.winrate,
        net: m.wins - m.losses,
        sr: m.srNet ?? null,
        games: m.games,
        rating: d.performance.byMap.find((b) => b.key === m.key)?.avg ?? null,
      })),
      // Opens in the same best-to-worst order as the chart beside it, rather
      // than chartCard's generic "first column, descending" default.
      initialSort: { key: 'winrate', dir: -1 },
    }, h('div', null, ranking, toggle ? h('div', { style: { marginTop: '10px' } }, toggle) : null)),
    mapFormCard(ctx, d.mapTrends),
  );
  // Palette / cross-link entry: scroll to and flash the requested map's bar
  // (or table cell, once the Table toggle is on) — restricted to the
  // ranking's own label/cell elements, never a broad text search of the
  // whole page, which could land on the map's row further down (H4).
  if (highlight) {
    setTimeout(() => {
      const target = [...view.querySelectorAll('.hbar-label, .hbar-row [class*=label], table.data tbody tr td:first-child')]
        .find((el) => el.textContent?.trim() === highlight);
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ block: 'center' });
        target.classList.add('is-highlighted');
        setTimeout(() => target.classList.remove('is-highlighted'), 2400);
      }
    }, 0);
  }
  if (scrollToRanking) {
    scrollToRanking = false;
    setTimeout(() => {
      const target = view.querySelector('.maps-ranking-card');
      if (target instanceof HTMLElement) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 0);
  }
  return view;
}

/**
 * "31 maps · 2,973 games · all roles · all time · all accounts" — the count and
 * the scope in one line, so a number here is never read as an all-time one when
 * the Role filter or the account switcher (which the filter bar has no field
 * for) is narrowing it. Games on the 'Unknown' placeholder are named, not
 * silently dropped.
 */
function mapsSubtitle(d: DashboardData, mapCount: number, unknownGames: number): string {
  const parts = [
    `${int(mapCount)} ${mapCount === 1 ? 'map' : 'maps'}`,
    `${int(d.overall.games)} ${d.overall.games === 1 ? 'game' : 'games'}`,
    scopeCaption(d.filters, d.options.seasons),
  ];
  if (unknownGames > 0) {
    parts.push(`${int(unknownGames)} ${unknownGames === 1 ? 'game' : 'games'} without a recorded map not listed`);
  }
  return parts.join(' · ');
}

const sortByWinrate =(gs: readonly Group[]): Group[] => [...gs].sort((a, b) => b.winrate - a.winrate);

/** The mode's own best/worst map by winrate, over the same floor the main ranking applies (falling back to every map in the mode when none meets it). Absent when the mode has no map data at all. */
function modeBestWorst(
  byMap: readonly Group[], mode: string, mapModeOf: MapModeResolver, minGames: number,
): { best?: string; worst?: string } {
  const scoped = byMap.filter((m) => mapModeOf(m.key) === mode);
  const meeting = scoped.filter((m) => m.games >= minGames);
  const pool = meeting.length ? meeting : scoped;
  if (!pool.length) return {};
  const sorted = [...pool].sort((a, b) => b.winrate - a.winrate);
  return { best: sorted[0].key, worst: sorted[sorted.length - 1].key };
}

/**
 * Clicking a mode card filters the ranking below to that mode (H4) — the
 * `.card--glow` accent treatment marks the currently-selected one, and
 * clicking it again shows every mode.
 */
/** "close games 6-4 · clear ones 3-9" (H9) — the card's tooltip; absent for a mode with no classifiable score yet. */
function scoreSplitLine(s: ScoreSplit | undefined): string | null {
  if (!s || s.close.games + s.decisive.games === 0) return null;
  return `close games ${s.close.wins}-${s.close.losses} · clear ones ${s.decisive.wins}-${s.decisive.losses}`;
}

function modeCard(g: Group, active: boolean, bestWorst: { best?: string; worst?: string }, scoreSplit: ScoreSplit | undefined, onSelect: () => void): HTMLElement {
  // Net SR (C2) beside net wins, when the mode logged any — "+3 net" alone
  // doesn't say whether those three losses cost 5% or 50%.
  const valueText = g.srNet !== undefined ? `${signed(g.wins - g.losses)} · ${signed(Math.round(g.srNet))}%` : signed(g.wins - g.losses);
  const scoreLine = scoreSplitLine(scoreSplit);
  return h('div', {
    class: `card${active ? ' card--glow' : ''}`,
    style: { padding: '13px 15px', cursor: 'pointer' },
    title: `${active ? 'Show every mode again' : `Show only ${g.key} maps below`}${scoreLine ? ` · ${scoreLine}` : ''}`,
    ...clickableRow(onSelect),
  },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '9px' } },
      h('div', { style: { fontWeight: '600', fontSize: 'var(--fs-body)' } }, g.key),
      h('div', { class: 'num', style: { fontSize: 'var(--fs-heading)', color: wrColor(g.winrate) } }, pct(g.winrate)),
    ),
    // The plain "net wins" value fits the default 34px column; the "wins ·
    // SR%" pair (once srNet exists) doesn't — statbar-value is a fixed-width,
    // non-wrapping column with no overflow clipping, so a summed SR%
    // over a season/all-time range (easily 3 digits) bled out past the
    // card's own edge instead of just looking cramped. 84px comfortably
    // covers a 3-digit-both-sides "-999 · -999%" worst case.
    statBar({ label: games(g.games), frac: g.winrate, color: wrColor(g.winrate), valueText, ...(g.srNet !== undefined ? { valueWidth: 84 } : {}) }),
    bestWorst.best
      ? h('div', { class: 'hint', style: { marginTop: '8px', fontSize: 'var(--fs-caption)' } },
          bestWorst.best === bestWorst.worst
            ? `Only map so far: ${bestWorst.best}`
            : `Best ${bestWorst.best} · Worst ${bestWorst.worst}`)
      : null,
  );
}

