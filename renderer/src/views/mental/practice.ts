/**
 * Mental's practice-mode cards (issue #321): how often you did what you set
 * out to do, per sitting and per target, and how the way you went in (sleep,
 * energy, mood, food, breaks) lines up with how you actually played. Win/loss
 * is the small print here — Trends keeps the objective side.
 */
import { h } from '../../dom';
import {
  FACTOR_LABELS, FACTOR_LEVELS, type ExecutionTally, type FactorEntry, type FactorRow,
  type TargetGrade, type WeakDay,
} from '../../../../src/shared/contract';
import { COST_MIN_SAMPLE } from '../../../../src/core/mentalAnalytics';
import { games, pct, points, prettyDay } from '../../format';
import { PALETTE } from '../../theme';
import { card, emptyState, statBar } from '../../components/primitives';
import { inlineLink } from '../../components/inlineLink';
import { GRADES } from '../../components/reviewControls';
import { factorCosts, FACTOR_COST_MIN_GAMES } from '../../../../src/core/practice';
import type { ViewContext } from '../view';

const gradeColor = (g: TargetGrade | undefined): string =>
  g === 'hit' ? 'var(--win)' : g === 'partial' ? 'var(--warn)' : g === 'missed' ? 'var(--loss)' : 'var(--surface-3)';

/** The Hit / Partial / Missed proportion bar, in the grade palette Review uses. */
function gradeBar(t: ExecutionTally): HTMLElement {
  const seg = (n: number, color: string): HTMLElement | null =>
    n ? h('div', { style: { width: `${(n / t.attempts) * 100}%`, background: color } }) : null;
  return h('div', { class: 'grade-bar', role: 'img', 'aria-label': `${t.hits} hit, ${t.partials} partial, ${t.misses} missed` },
    seg(t.hits, 'var(--win)'), seg(t.partials, 'var(--warn)'), seg(t.misses, 'var(--loss)'));
}

/** Graded games the previous range needs before the change against it is shown. */
const COMPARE_MIN_GRADES = 10;

/** Target execution — the practice "winrate", with win/loss underneath as the secondary line. */
export function executionCard(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  const t = d.practice.execution;
  const title = 'You did what you planned';
  if (t.score === null) {
    return card({ title },
      emptyState('No graded focus games in this range yet — pick what you worked on when you review a game.'));
  }
  const prev = d.practice.prevExecution;
  // A handful of earlier grades would make any change look dramatic.
  const delta = prev?.score != null && prev.attempts >= COMPARE_MIN_GRADES ? Math.round((t.score - prev.score) * 100) : null;
  return card({ title, sub: 'full hits on your targets' },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap', marginTop: '4px' } },
      h('span', { class: 'num', style: { fontSize: '44px', letterSpacing: '-0.02em' } }, pct(t.score)),
      delta !== null && d.previous
        ? h('span', { class: delta > 0 ? 'is-win' : delta < 0 ? 'is-loss' : 'u-dim', style: { fontSize: 'var(--fs-body)' } },
            `${points(delta)} vs ${d.previous.label}`)
        : null,
    ),
    gradeBar(t),
    h('div', { class: 'grade-legend' },
      ...GRADES.map((g) => h('span', null,
        h('span', { class: 'grade-dot', style: { background: gradeColor(g.v) } }),
        ` ${g.v === 'hit' ? t.hits : g.v === 'partial' ? t.partials : t.misses} ${g.label.toLowerCase()}`)),
      h('span', { class: 'num u-dim' }, `${t.attempts} graded`),
    ),
    h('div', { class: 'practice-secondary' }, inlineLink('Your targets ›', { onClick: () => ctx.navigate('targets') })),
  );
}

/** Execution per sitting — the bars are the practice, W–L the small print. */
export function sessionQualityCard(ctx: ViewContext): HTMLElement {
  const rows = ctx.data.practice.sittings;
  const sub = 'execution per sitting · the result is the small print';
  if (!rows.length) return card({ title: 'Session quality', sub }, emptyState('Sittings with graded focus games appear here.'));
  const best = [...rows].sort((a, b) => b.score - a.score)[0];
  const label = (ts: number): string => new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
  return card({ title: 'Session quality', sub },
    h('div', { class: 'sitting-bars' },
      ...rows.map((r) => h('div', { class: 'sitting-bar', title: `${label(r.startedAt)} · ${pct(r.score)} executed over ${r.attempts} grade${r.attempts === 1 ? '' : 's'} · ${r.wins}–${r.losses}` },
        h('span', { class: 'num', style: { fontSize: 'var(--fs-caption)' } }, pct(r.score)),
        h('div', { class: 'sitting-bar-fill', style: { height: `${Math.max(4, Math.round(r.score * 90))}px`, opacity: r === best ? '1' : '0.6' } }),
        h('span', { style: { fontSize: 'var(--fs-caption)' } }, label(r.startedAt)),
        h('span', { class: 'num u-dim', style: { fontSize: 'var(--fs-caption)' } }, `${r.wins}–${r.losses}`),
      ))),
    rows.length > 1
      ? h('div', { class: 'hint', style: { marginTop: '8px' } },
          `Best sitting: ${label(best.startedAt)} — ${pct(best.score)} executed`,
          best.losses > best.wins ? `, while going ${best.wins}–${best.losses}. Good practice even when the result wasn’t.` : '.')
      : null,
  );
}

const levelLabel = (f: FactorEntry, key: string): string =>
  FACTOR_LEVELS[f.key].find((l) => l.key === key)?.label ?? key;

/**
 * "What costs you the most": the up-to-three ways of going in with the biggest
 * winrate gap, in plain words. The full table waits behind "Show all factors".
 */
export function factorCostsCard(ctx: ViewContext): HTMLElement {
  const { factors } = ctx.data.practice;
  const costs = factorCosts(factors);
  return card({ title: 'What costs you the most', sub: 'your winrate depending on how you went in' },
    costs.length
      ? h('div', null, ...costs.map((c) => {
          const f = factors.find((x) => x.key === c.factor)!;
          return h('div', { class: 'factor-cost' },
            h('div', { style: { minWidth: '0' } },
              h('div', { class: 'factor-cost-name' }, levelLabel(f, c.low.key)),
              h('div', { class: 'hint' }, `${pct(c.low.winrate)} winrate in ${games(c.low.games)} · ${pct(c.high.winrate)} with “${levelLabel(f, c.high.key)}”`)),
            h('span', { class: 'is-loss factor-cost-gap' }, points(-Math.round(c.gap * 100))));
        }),
        h('div', { class: 'hint', style: { marginTop: '10px' } }, 'A pattern in your games, not proof of a cause.'))
      : emptyState(`Nothing stands out yet — it takes ${FACTOR_COST_MIN_GAMES} games each way to compare.`),
    h('details', { class: 'fold' }, h('summary', null, 'Show all factors'), factorTableBlock(ctx)),
  );
}

/** Every factor and level — how you went in vs how it actually went. */
function factorTableBlock(ctx: ViewContext): HTMLElement {
  const { factors } = ctx.data.practice;
  if (!factors.length) return h('div', null, emptyState('Play a few sittings to see how they compare.'));
  const hasCheckIn = factors.some((f) => f.source === 'checkIn');
  return h('div', null,
    h('div', { class: 'table-scroll' },
      h('table', { class: 'data factor-table' },
        h('thead', null, h('tr', null,
          h('th', null, 'Going in'), h('th', { class: 'num' }, 'Games'),
          h('th', null, 'Target execution'), h('th', null, 'How you played'), h('th', { class: 'num' }, 'Winrate'))),
        ...factors.map((f) => h('tbody', null,
          h('tr', { class: 'factor-head' }, h('td', { colspan: '5' }, FACTOR_LABELS[f.key])),
          ...f.rows.map((r) => factorRow(f, r)),
        )),
      ),
    ),
    !hasCheckIn
      ? h('div', { class: 'hint', style: { marginTop: '4px' } },
          'Sleep, energy and food rows appear once your check-ins carry them — switch the questions on in Settings › Coaching.')
      : null,
  );
}

function factorRow(f: FactorEntry, r: FactorRow): HTMLElement {
  const thin = r.games < COST_MIN_SAMPLE;
  const bar = (frac: number | null, text: string, color: string): HTMLElement =>
    frac === null ? h('span', { class: 'u-dim' }, '—') : statBar({ label: '', frac, color, valueText: text, slim: true });
  return h('tr', { class: thin ? 'is-thin' : '', title: thin ? `Under ${COST_MIN_SAMPLE} games — not read` : undefined },
    h('td', null, levelLabel(f, r.key)),
    h('td', { class: 'num' }, String(r.games)),
    h('td', null, bar(r.execution, r.execution === null ? '' : pct(r.execution), PALETTE.accent)),
    h('td', null, bar(r.avgRating === null ? null : r.avgRating / 100, r.avgRating === null ? '' : String(Math.round(r.avgRating)), PALETTE.win)),
    h('td', { class: 'num' }, r.decided ? pct(r.winrate) : '—'),
  );
}

/** The weakest days in range, with the plain facts of each. */
export function weakestDaysCard(ctx: ViewContext): HTMLElement {
  const days = ctx.data.practice.weakestDays;
  const sub = 'lowest “How you played” days in range, and what was so that day';
  if (!days.length) return card({ title: 'Your weakest days', sub }, emptyState('Days with 3+ rated games appear here.'));
  return card({ title: 'Your weakest days', sub },
    h('div', { class: 'stack', style: { gap: '2px' } }, ...days.map((day) => weakDayRow(ctx, day))),
  );
}

function weakDayRow(ctx: ViewContext, day: WeakDay): HTMLElement {
  return h('div', { class: 'weak-day' },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
      inlineLink(prettyDay(day.date), { title: `Open ${day.date}'s matches`, onClick: () => ctx.navigate('matches', { day: day.date }) }),
      h('span', { class: 'num', style: { fontSize: 'var(--fs-caption)' } },
        `played ${Math.round(day.avgRating)}`,
        day.execution !== null ? ` · ${pct(day.execution)} executed` : '',
        ` · ${day.wins}–${day.losses}`),
    ),
    day.tags.length
      ? h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '5px' } },
          ...day.tags.map((t) => h('span', { class: 'tag' }, t)))
      : null,
  );
}
