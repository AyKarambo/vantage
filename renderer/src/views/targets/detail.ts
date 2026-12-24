/**
 * Target detail — the parameterized drill-down behind a "Your targets" row.
 * Everything the old expanded row packed into the list lives here at full
 * width: rule, hit-rate, win splits, and the always-open Focus Trend panel
 * (chart + table toggle, guide link, honesty footnote). The list keeps only
 * the plain-language status line. Lifecycle actions live here too — Edit hops
 * back to Targets with the builder pre-filled via `editTargetId`.
 */
import { h } from '../../dom';
import type { OrderedAttempt, TargetSummary } from '../../../../src/shared/contract';
import { parseMeasuredRule } from '../../../../src/core/targets';
import { pct, relTime } from '../../format';
import { PALETTE } from '../../theme';
import { sparkline } from '../../charts/plots';
import { badge, button, card, chip, resultPill } from '../../components/primitives';
import { phaseChip, targetTrend } from '../../components/targetTrend';
import { GRADES } from '../../components/reviewControls';
import { toast } from '../../components/toast';
import { bridge } from '../../bridge';
import { targetsReadOnly } from '../../proAccess';
import { backControl, type ViewContext } from '../view';
import { winSplit, deleteTargetWithUndo, scopeBadge } from './shared';

export function targetDetail(ctx: ViewContext): HTMLElement {
  const t = ctx.data.targets.find((x) => x.id === ctx.params.targetId);
  if (!t) {
    return h('div', { class: 'view view--narrow' },
      backRow(),
      card({}, h('div', { class: 'empty' }, 'This target is no longer in your library.')),
    );
  }
  return h('div', { class: 'view view--narrow' },
    backRow(),
    headerCard(t, ctx),
    recentAttemptsCard(t, ctx),
    t.learning
      ? targetTrend(t.learning)
      : h('div', { class: 'hint', style: { marginTop: '12px' } }, trendFallback(t, ctx)),
  );
}

/**
 * The "no focus trend" line, mode-aware (R8, a fold-in) — it used to read
 * the same "not live and tracking yet" copy for a demo target, an archived
 * one, and a genuinely fresh live one, even though only the last of those is
 * actually waiting on anything.
 */
function trendFallback(t: TargetSummary, ctx: ViewContext): string {
  if (ctx.data.isSample) return "Demo targets don't carry a focus trend — build your own to see it.";
  if (t.archivedAt) return 'Archived targets stop tracking their trend; restore it to resume.';
  return 'No focus trend yet — it appears once this target is live and tracking your games.';
}

function backRow(): HTMLElement {
  // The shared ← — see `backControl`. Null (nothing behind) renders an empty row,
  // which keeps the header's spacing stable either way.
  return h('div', null, backControl());
}

/** Name, rule, grading mode, phase, hit-rate, grade history, and win splits. */
function headerCard(t: TargetSummary, ctx: ViewContext): HTMLElement {
  const accent = t.mode === 'measured' ? PALETTE.win : PALETTE.accent;
  return card({ variant: 'raised', title: t.name, sub: t.rule },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginTop: '4px' } },
      badge(t.mode === 'measured' ? 'Measured' : 'Self-rated', t.mode === 'measured' ? 'auto' : 'manual'),
      scopeBadge(t),
      t.learning ? phaseChip(t.learning) : null,
      h('span', { style: { flex: '1' } }),
      sparkline(t.spark, { width: 150, height: 34, color: accent, fill: true }),
      h('div', { style: { textAlign: 'right', width: '56px', flex: '0 0 auto' } },
        h('div', { class: 'num', style: { fontSize: 'var(--fs-heading)', fontWeight: '600' } }, t.attempts ? pct(t.hitRate) : 'New'),
        h('div', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, `${t.hits} / ${t.attempts}`),
      ),
    ),
    winSplit('win when hit', t.winWhenHit, t.hitDecided, PALETTE.win, PALETTE.winText),
    winSplit('when missed', t.winWhenMissed, t.missDecided, 'rgba(255,255,255,0.16)', PALETTE.muted),
    h('div', { class: 'hint', style: { marginTop: '6px' } },
      'Your winrate in games where you hit this target vs games where you didn’t.'),
    targetsReadOnly(ctx.data.pro) ? null : actionsRow(t, ctx),
  );
}

/**
 * "Recent attempts" (R8): the last 10 games this target actually attempted,
 * newest first, each linking straight to its match — the natural post-
 * session question ("which games did I miss it on, and did I lose those?")
 * used to have no answer even though the per-game series already existed.
 * Absent entirely when the target has nothing to show yet.
 */
function recentAttemptsCard(t: TargetSummary, ctx: ViewContext): HTMLElement | null {
  if (!t.recentAttempts.length) return null;
  const parsed = t.mode === 'measured' ? parseMeasuredRule(t.rule) : null;
  const unit = parsed ? (parsed.stat === 'KDA' ? 'KDA' : `${parsed.stat}/10`) : '';
  return card({ variant: 'raised', title: 'Recent attempts' },
    h('div', { class: 'stack', style: { gap: '2px' } },
      ...t.recentAttempts.map((a) => attemptRow(a, unit, ctx)),
    ),
  );
}

function attemptRow(a: OrderedAttempt, unit: string, ctx: ViewContext): HTMLElement {
  const open = (): void => ctx.navigate('matchDetail', { matchId: a.matchId });
  const g = a.grade ? GRADES.find((x) => x.v === a.grade) : undefined;
  return h('div', {
    class: 'target-row target-row--link',
    role: 'button',
    tabindex: '0',
    title: 'Open this match',
    style: { display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 4px' },
    on: {
      click: open,
      keydown: (e) => {
        const key = (e as KeyboardEvent).key;
        if (key === 'Enter' || key === ' ') { e.preventDefault(); open(); }
      },
    },
  },
    h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', width: '48px', flex: '0 0 auto' } }, relTime(a.timestamp)),
    h('span', { class: 'row-main', style: { fontSize: 'var(--fs-body)', minWidth: '0', flex: '1' } }, a.map),
    resultPill(a.result),
    g
      ? h('span', {
          style: {
            fontSize: 'var(--fs-caption)', fontWeight: '700', padding: '2px 8px', borderRadius: 'var(--r-sm)',
            background: g.bg, color: g.fg, flex: '0 0 auto',
          },
        }, g.label)
      : h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', flex: '0 0 auto' } }, 'ungraded'),
    a.value != null
      ? h('span', { class: 'num u-dim', style: { fontSize: 'var(--fs-caption)', width: '70px', textAlign: 'right', flex: '0 0 auto' } },
          `${a.value.toLocaleString('en-US')} ${unit}`)
      : null,
  );
}

/** Lifecycle controls. Archive and Delete land back on the list — an archived
 *  target drops its learning model and a deleted one has no page to stay on. */
function actionsRow(t: TargetSummary, ctx: ViewContext): HTMLElement {
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px' } },
    chip(t.isActive ? '◎ Active on Review' : 'Inactive', t.isActive,
      () => void bridge.setTargetActive(t.id, !t.isActive).then(() => ctx.refresh())),
    h('span', { style: { flex: '1' } }),
    button('Edit', { variant: 'ghost', onClick: () => ctx.navigate('targets', { editTargetId: t.id }) }),
    // Archive is reversible → no confirmation, immediate with Undo (delete keeps its modal).
    button('Archive', {
      variant: 'ghost',
      onClick: () => void bridge.setTargetArchived(t.id, true).then(() => {
        ctx.navigate('targets');
        ctx.refresh();
        toast(`Archived "${t.name}"`, {
          action: {
            label: 'Undo',
            run: () => void bridge.setTargetArchived(t.id, false).then(() => ctx.refresh()),
          },
        });
      }),
    }),
    button('Delete', { variant: 'ghost', onClick: () => deleteTargetWithUndo(t, ctx, () => ctx.navigate('targets')) }),
  );
}
