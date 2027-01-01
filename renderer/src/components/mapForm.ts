import { h } from '../dom';
import type { MapFormEntry } from '../../../src/shared/contract';
import { lineChart, type WrPoint } from '../charts/plots';
import { games, pct } from '../format';
import { store } from '../store';
import { PALETTE } from '../theme';
import type { ViewContext } from '../views/view';
import { clickableRow } from './clickableRow';
import { inlineLink } from './inlineLink';
import { card } from './primitives';
import { seasonRows } from './seasonRows';

/**
 * "Which maps am I getting better or worse on?" — each map's winrate over its
 * earlier half of games vs its recent half, split into two lists. Shown as the
 * two winrates themselves ("50% → 85%"), not a bare delta — a "+35" read like
 * rank points. Flat maps are only counted, not listed. A map under
 * {@link MAP_FORM_SOLID_GAMES} renders dimmed: at 3 vs 3 games one result
 * swings a half by 33%. Clicking a row expands that map's own detail below
 * the lists (game-by-game winrate, by season); clicking it again closes it.
 */
/** Games a Map form row needs before it reads as solid rather than faded (5 vs 5). */
const MAP_FORM_SOLID_GAMES = 10;

/** The Map form row currently expanded — view-local, cleared when its map leaves the list. */
let openMapForm: string | undefined;

export function mapFormCard(ctx: ViewContext, trends: MapFormEntry[]): HTMLElement {
  const open = trends.find((t) => t.key === openMapForm);
  const better = trends.filter((t) => t.trend === 'improving');
  const worse = trends.filter((t) => t.trend === 'declining').reverse();
  const steady = trends.length - better.length - worse.length;
  const row = (t: MapFormEntry): HTMLElement => {
    const earlierGames = Math.floor(t.games / 2);
    const thin = t.games < MAP_FORM_SOLID_GAMES;
    const isOpen = t === open;
    return h('div', {
      class: `row is-clickable${isOpen ? ' is-active' : ''}`,
      style: { padding: '6px 0', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', opacity: thin ? '0.55' : '1' },
      title: `${t.key}: ${pct(t.earlier)} winrate in your first ${earlierGames} games, ${pct(t.recent)} in your last ${t.games - earlierGames}${thin ? ' — small sample' : ''}. Click for details.`,
      ...clickableRow(() => { openMapForm = isOpen ? undefined : t.key; store.rerender(); }),
    },
      h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', width: '8px' } }, isOpen ? '▾' : '▸'),
      h('span', { class: 'row-main', style: { fontSize: 'var(--fs-body)', flex: '1', fontWeight: isOpen ? '600' : '400' } }, t.key),
      h('span', { class: 'u-dim num', style: { fontSize: 'var(--fs-caption)' } }, games(t.games)),
      h('span', { class: 'num', style: { fontSize: 'var(--fs-body)', width: '96px', textAlign: 'right' } },
        h('span', { class: 'u-dim' }, `${pct(t.earlier)} → `),
        h('span', { style: { color: t.pts > 0 ? PALETTE.win : PALETTE.loss } }, pct(t.recent)),
      ),
    );
  };
  const column = (title: string, list: MapFormEntry[], empty: string): HTMLElement => h('div', null,
    h('div', { class: 'field-label' }, title),
    list.length
      ? h('div', { class: 'stack', style: { gap: '2px' } }, ...list.map(row))
      : h('div', { class: 'hint' }, empty),
  );
  return card({ title: 'Getting better or worse?', sub: 'your earlier winrate on a map → your recent one · from 6 games, faded under 10' },
    trends.length
      ? h('div', null,
          h('div', { class: 'grid-2' },
            column('Getting better', better, 'No map is trending up yet.'),
            column('Getting worse', worse, 'No map is trending down.'),
          ),
          steady > 0
            ? h('div', { class: 'hint', style: { marginTop: '10px' } }, `${steady} ${steady === 1 ? 'map is' : 'maps are'} holding steady (moved less than 5 points).`)
            : null,
          open ? mapFormDetail(ctx, open) : null,
        )
      : h('div', { class: 'hint' }, 'Needs a map with 6+ games in this range to compare its recent games with earlier ones.'),
  );
}

/** One map's expanded Map form detail: its game-by-game winrate line over the range, then its record per season. */
function mapFormDetail(ctx: ViewContext, t: MapFormEntry): HTMLElement {
  const resultOf = (wr: number): string => (wr === 1 ? 'Win' : wr === 0 ? 'Loss' : 'Draw');
  const points: WrPoint[] = t.timeline.map((p) => ({
    label: p.date, winrate: p.result === 'Win' ? 1 : p.result === 'Loss' ? 0 : 0.5, games: 1, rolling: p.rolling,
  }));
  return h('div', { style: { marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border)' } },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' } },
      h('div', { style: { fontWeight: '600', fontSize: 'var(--fs-body)' } }, t.key),
      inlineLink('Open matches ›', { onClick: () => ctx.navigate('matches', { map: t.key }) }),
    ),
    h('div', { class: 'field-label', style: { marginTop: '10px' } }, 'Winrate over time · a dot per game, line = your last 5 games'),
    lineChart(points, undefined, ctx.data.masterData.seasons, (p) => `${p.label} · ${resultOf(p.winrate)} · last 5: ${pct(p.rolling ?? 0)}`),
    t.bySeason.length
      ? h('div', { style: { marginTop: '12px' } },
          h('div', { class: 'field-label' }, 'By season · all your history on this map'),
          seasonRows(ctx, t.bySeason))
      : null,
  );
}
