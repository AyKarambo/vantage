import { h } from '../dom';
import type { SeasonBreakdown } from '../../../src/shared/contract';
import { pct, signed } from '../format';
import { wrColor } from '../theme';
import { clickableRow } from './clickableRow';
import type { ViewContext } from '../views/view';

/** One row per season (label, ±SR, W-L, winrate); a click jumps the filter to that season. Shared by By season and the Map form detail. */
export function seasonRows(ctx: ViewContext, seasons: SeasonBreakdown[]): HTMLElement {
  return h('div', { class: 'stack', style: { gap: '2px', marginTop: '4px' } },
    ...seasons.map((s) => h('div', {
      class: 'row is-clickable', style: { padding: '6px 0', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px' },
      ...clickableRow(() => ctx.setFilter({ days: { season: s.id } })),
    },
      h('span', { class: 'row-main', style: { fontSize: 'var(--fs-body)', flex: '1' } }, s.label),
      s.srNet !== undefined
        ? h('span', { class: 'u-dim num', style: { fontSize: 'var(--fs-caption)' } }, `${signed(Math.round(s.srNet))}%`)
        : null,
      h('span', { class: 'u-dim num', style: { fontSize: 'var(--fs-caption)' } }, `${s.wins}W ${s.losses}L`),
      h('span', { class: 'num', style: { fontSize: 'var(--fs-body)', color: wrColor(s.winrate), width: '42px', textAlign: 'right' } }, pct(s.winrate)),
    )),
  );
}
