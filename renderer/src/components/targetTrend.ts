/**
 * Focus Trend surfaces for a target — the phase chip and the full trend panel,
 * both rendered on the target detail page (the list rows keep only a plain
 * status sentence). The panel reframes a post-flag dip as the expected cost of
 * practising something new (a learning J-curve), judged by the rebound rather
 * than the first few games. See ../charts/plots/learningCurveChart for the
 * chart and ../../src/core/targets/learningCurve for the numbers.
 */
import { h } from '../dom';
import type { LearningPhase, TargetLearningCurve } from '../../../src/shared/contract';
import { MIN_VERDICT } from '../../../src/core/targets';
import { pct } from '../format';
import { PALETTE } from '../theme';
import { statBox } from './primitives';
import { inlineLink } from './inlineLink';
import { chartCard } from './chartCard';
import { learningCurveChart, learningCurveRows, LEARNING_CURVE_COLUMNS } from '../charts/plots';
import { openFocusTrendGuide } from '../app/focusTrendGuide';

/** Header + sub, verbatim from the spec — the panel's framing. */
const HEADER = 'Since you started focusing this';
const SUB = 'Winrate often dips while a new habit clicks — judge it by the rebound, not the first few games.';
/** The load-bearing reframe — a dip is doing the new thing on purpose, not getting worse. */
const REFRAME = 'A lower winrate right after you flag something usually means you’re doing the new thing on purpose — not that you got worse.';
/** Shown in building/climbing — trough reassurance. */
const TROUGH = 'Dips here are normal — focusing something new usually costs a few games before it pays off. Keep hitting it.';
/** The always-on honesty footnote. */
const FOOTNOTE = 'Rolling winrate over your last 10 decided games since you flagged this. Shaded band = 95% uncertainty — wide when you’ve played few games. Draws excluded; compared to your form over the 20 games before you flagged it. Your form moves for many reasons — this shows the trend, not proof this target caused it.';

/** Per-phase chip colour + copy. Colour anchors to trajectory; copy is verbatim.
 *  Deliberately never red — the worst state ("building") is framed as expected. */
const PHASE_META: Record<LearningPhase, { color: string; label: (c: TargetLearningCurve) => string }> = {
  gathering: { color: PALETTE.muted, label: (c) => `Gathering · ${c.decidedSince}/${MIN_VERDICT}` },
  'no-baseline': { color: PALETTE.muted, label: () => 'New focus — no before-baseline to compare yet' },
  building: { color: PALETTE.accentBright, label: () => 'Building — the practice dip (expected)' },
  climbing: { color: PALETTE.accentBright, label: () => 'Climbing back' },
  'paying-off': { color: PALETTE.win, label: () => 'Paying off ↑ above where you started' },
  steady: { color: PALETTE.text, label: () => 'Holding steady' },
};

/** The collapsed-row phase chip — a static bordered pill tinted by trajectory. */
export function phaseChip(curve: TargetLearningCurve): HTMLElement {
  const meta = PHASE_META[curve.phase];
  return h('span', {
    class: 'badge',
    style: { color: meta.color, border: `1px solid ${meta.color}`, background: 'transparent', whiteSpace: 'nowrap' },
    title: REFRAME,
  }, meta.label(curve));
}

/** The expanded Focus Trend panel: before/after tiles, the reframe, the chart
 *  (with a free Chart⇄Table toggle), and the honesty footnote. */
export function targetTrend(curve: TargetLearningCurve): HTMLElement {
  const lastRoll = [...curve.points].reverse().find((p) => p.roll != null);
  const beforeLabel = curve.baseline != null ? `Before focus · n=${curve.baselineDecided}` : 'Before focus · not enough history yet';
  const recentLabel = lastRoll ? `Recent · CI ${pct(lastRoll.ciLow)}–${pct(lastRoll.ciHigh)}` : 'Recent';
  const showTrough = curve.phase === 'building' || curve.phase === 'climbing';

  return h('div', {
    class: 'focus-trend-panel',
    style: {
      marginTop: '12px', padding: '12px 14px',
      background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--r-md)',
    },
  },
    h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px' } },
      h('div', { style: { fontFamily: 'var(--font-head)', fontSize: 'var(--fs-body)', fontWeight: '600' } }, HEADER),
      // Local-only affordance: opening the guide drawer is modal and never notifies
      // the store, so no re-render can land mid-click (the mid-press swallow, PR #36).
      inlineLink('? How to read this', {
        title: 'How to read this chart',
        style: { fontSize: 'var(--fs-caption)', flex: '0 0 auto', whiteSpace: 'nowrap' },
        onClick: () => openFocusTrendGuide(),
      }),
    ),
    h('div', { class: 'hint', style: { marginTop: '3px', lineHeight: '1.5' } }, SUB),
    h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '10px' } },
      statBox(curve.baseline != null ? pct(curve.baseline) : '—', beforeLabel),
      statBox(lastRoll ? pct(lastRoll.roll ?? 0) : '—', recentLabel),
    ),
    // Execution is the leading signal — surface it prominently when it's climbing
    // ahead of winrate (the honest "it's working" cue during a dip).
    curve.execLeads
      ? h('div', {
          style: {
            marginTop: '10px', padding: '8px 10px', borderRadius: 'var(--r-sm)',
            background: 'var(--surface-3, rgba(255,255,255,0.04))', borderLeft: `2px solid ${PALETTE.mid}`,
            color: PALETTE.mid, fontSize: 'var(--fs-caption)', lineHeight: '1.5', fontWeight: '500',
          },
        }, `You’re hitting the target more often lately${curve.execCurrent != null ? ` (${pct(curve.execCurrent)})` : ''} — execution is climbing before winrate does. That’s the sign practice is landing; keep going.`)
      : null,
    h('div', { class: 'hint', style: { marginTop: '10px', lineHeight: '1.5', color: 'var(--muted)' } }, REFRAME),
    showTrough ? h('div', { class: 'hint', style: { marginTop: '8px', lineHeight: '1.5' } }, TROUGH) : null,
    h('div', { class: 'hint', style: { marginTop: '10px', lineHeight: '1.5' } },
      'Purple = winrate (the outcome). Amber dashed = hit-rate — how often you’re hitting the target — which usually climbs first.'),
    h('div', { style: { marginTop: '8px' } },
      chartCard(
        { title: 'Rolling winrate + hit-rate', columns: LEARNING_CURVE_COLUMNS, rows: learningCurveRows(curve) },
        learningCurveChart(curve),
      ),
    ),
    h('div', { class: 'hint', style: { marginTop: '10px', lineHeight: '1.5', fontSize: 'var(--fs-caption)' } }, FOOTNOTE),
  );
}
