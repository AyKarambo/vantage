/**
 * "Your targets" — the tracked list. Rows are deliberately plain: name, grading
 * mode, hit-rate, winrate effect and the Active switch, on shared columns. All
 * analytics (rule, win splits, Focus Trend) and the Edit/Archive/Delete actions
 * live on the target detail page a row click opens. Archived rows keep their
 * compact Restore/Delete form — they have no detail worth opening.
 */
import { h } from '../../dom';
import type { TargetSummary } from '../../../../src/shared/contract';
import { targetStatusSentence } from '../../../../src/core/targets';
import { pct, points } from '../../format';
import { button, card, toggleSwitch } from '../../components/primitives';
import { clickableRow } from '../../components/clickableRow';
import { bridge } from '../../bridge';
import { targetsReadOnly } from '../../proAccess';
import type { ViewContext } from '../view';
import { deleteTargetWithUndo, scopeBadge } from './shared';

export function libraryCard(ctx: ViewContext): HTMLElement {
  const live = ctx.data.targets.filter((t) => !t.archivedAt);
  const archived = ctx.data.targets.filter((t) => t.archivedAt);
  return card({ variant: 'raised', title: 'Your targets', sub: 'does it move your winrate?' },
    live.length
      ? h('div', { class: 'target-grid target-grid-head' },
          h('span', null, 'Target'),
          h('span', { class: 'target-grid-num' }, 'Hit'),
          h('span', { class: 'target-grid-num' }, 'Winrate effect'),
          h('span', { class: 'target-grid-active' }, targetsReadOnly(ctx.data.pro) ? '' : 'Active'),
          h('span'))
      : null,
    ...live.map((t) => targetRow(t, ctx)),
    // Read-only (lapsed / demo): no Restore/Delete, so the archive stays hidden.
    archived.length && !targetsReadOnly(ctx.data.pro) ? archivedSection(archived, ctx) : null,
  );
}

/** One plain row on the shared columns (`.target-grid`). The whole row opens the
 *  detail page; the Active switch is the only in-row mutation and is guarded so
 *  it never triggers the navigation. */
function targetRow(t: TargetSummary, ctx: ViewContext): HTMLElement {
  return h('div', {
    class: 'target-grid target-grid-row',
    title: `${targetStatusSentence(t)} Open the full breakdown.`,
    ...clickableRow(() => ctx.navigate('targetDetail', { targetId: t.id })),
  },
    h('div', { class: 'target-grid-name' },
      h('div', { class: 'target-grid-title' }, t.name),
      h('div', { class: 'row-meta' }, t.mode === 'measured' ? 'Measured ' : 'Rated by you ', scopeBadge(t)),
    ),
    h('div', { class: 'target-grid-num' },
      h('div', { class: 'target-grid-rate' }, t.attempts ? pct(t.hitRate) : 'New'),
      h('div', { class: 'row-meta' }, `${t.hits} of ${t.attempts}`),
    ),
    h('div', { class: 'target-grid-num' }, liftText(t)),
    h('div', { class: 'target-grid-active' }, targetsReadOnly(ctx.data.pro) ? null : activeToggle(t, ctx)),
    h('span', { class: 'u-dim', 'aria-hidden': 'true' }, '›'),
  );
}

/**
 * Winrate difference between games where the target was hit and missed (R6) —
 * green worth keeping, red hurts, muted in between. A dash until both sides
 * have at least one decided (Win/Loss) game: with a side at zero, the number
 * behind it is the player's baseline, not a measured read.
 */
function liftText(t: TargetSummary): HTMLElement {
  if (!t.hitDecided || !t.missDecided) {
    return h('span', { class: 'u-dim', title: 'Needs decided games with this target hit and missed' }, '–');
  }
  const lift = t.winWhenHit - t.winWhenMissed;
  return h('span', {
    class: lift >= 0.05 ? 'is-win' : lift <= -0.05 ? 'is-loss' : 'u-muted',
    title: `${pct(t.winWhenHit)} winrate when hit · ${pct(t.winWhenMissed)} when missed`,
  }, points(Math.round(lift * 100)));
}

/** The Active switch (graded on Review), stopPropagation-wrapped so toggling it
 *  never bubbles into the row's open-detail click. */
function activeToggle(t: TargetSummary, ctx: ViewContext): HTMLElement {
  return h('span', {
    title: t.isActive ? 'Active — you grade it on Review' : 'Inactive — not asked on Review',
    on: {
      click: (e) => e.stopPropagation(),
      // Stop only the keys the row itself acts on — everything else (Ctrl+K,
      // PageDown…) must keep bubbling to the global shortcut dispatcher.
      keydown: (e) => {
        const key = (e as KeyboardEvent).key;
        if (key === 'Enter' || key === ' ') e.stopPropagation();
      },
    },
  },
    toggleSwitch({
      on: t.isActive,
      ariaLabel: `${t.name}: active on Review`,
      onChange: (next) => void bridge.setTargetActive(t.id, next).then(() => ctx.refresh()),
    }),
  );
}

function archivedSection(list: TargetSummary[], ctx: ViewContext): HTMLElement {
  return h('div', { style: { marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border)' } },
    h('div', { class: 'field-label' }, `Archived (${list.length})`),
    ...list.map((t) =>
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', padding: '7px 0' } },
        h('div', { class: 'row-main', style: { minWidth: '0' } },
          h('div', { class: 'u-muted', style: { fontSize: 'var(--fs-body)' } }, t.name),
          h('div', { class: 'num u-dim', style: { fontSize: 'var(--fs-caption)', marginTop: '2px' } }, t.rule),
        ),
        button('Restore', {
          variant: 'ghost',
          onClick: () => void bridge.setTargetArchived(t.id, false).then(() => ctx.refresh()),
        }),
        button('Delete', { variant: 'ghost', onClick: () => deleteTargetWithUndo(t, ctx) }),
      ),
    ),
  );
}
