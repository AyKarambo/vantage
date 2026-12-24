/**
 * Readiness / training-load coach screen. Leads with one read — a score ring,
 * the band and a rest recommendation (UX board 07) — with the contributing
 * signals behind a "Why …?" side panel, then the training-load numbers, a
 * trend chart and settings further down. All explanation now lives in the
 * on-demand help wiki, opened from a single global Help button; the view stays
 * data-first, keeping only the single honest "wellness heuristic, not a
 * diagnosis" line in its subtitle.
 */
import { h } from '../dom';
import type { ReadinessBand, ReadinessRegime, ReadinessSignal, ReadinessSubscore, ReadinessSummary } from '../../../src/shared/contract';
import { READINESS_TUNING } from '../../../src/core/readiness';
import type { WikiArticleId } from '../app/readinessWiki/types';
import { PALETTE } from '../theme';
import { badge, button, card, statBox, unlockHint } from '../components/primitives';
import { openDrawer } from '../components/overlay';
import { inlineLink } from '../components/inlineLink';
import { readinessChart } from '../charts/plots';
import { readinessSettingsEditor } from '../components/readinessSettingsEditor';
import { openReadinessWiki } from '../app/readinessWiki';
import { viewHead, type ViewContext } from './view';

const BAND: Record<ReadinessBand, { label: string; color: string }> = {
  fresh: { label: 'Fresh', color: PALETTE.win },
  steady: { label: 'Steady', color: PALETTE.win },
  loaded: { label: 'Loaded', color: PALETTE.mid },
  'in-the-hole': { label: 'In the hole', color: PALETTE.loss },
  recovering: { label: 'Recovering', color: PALETTE.accentBright },
  rusty: { label: 'Rusty', color: PALETTE.info },
  'insufficient-data': { label: 'Not enough data', color: PALETTE.muted },
};

/**
 * A signal's dot colour (C8) — a function of (severity, band), not severity
 * alone: 'high' only renders true red under an actually-alarming band
 * (loaded/in-the-hole). Under a green band (e.g. a genuinely fired load
 * streak the other families offset) it renders amber instead — a signal
 * that crossed its own 'high' threshold isn't the same claim as "your
 * overall state is bad" once the composite score has already said otherwise.
 */
function sevColor(severity: ReadinessSignal['severity'], band: ReadinessBand): string {
  if (severity === 'ok') return PALETTE.muted;
  if (severity === 'watch') return PALETTE.mid;
  return band === 'loaded' || band === 'in-the-hole' ? PALETTE.loss : PALETTE.mid;
}

/** Which evidence the verdict rests on — the badge on the Verdict card. The full
 *  explanation now lives in the wiki, so only the terse label + kind remain. */
const REGIME_META: Record<ReadinessRegime, { label: string; kind: 'auto' | 'hybrid' | 'manual' }> = {
  stats: { label: '⚡ based on live match stats', kind: 'auto' },
  hybrid: { label: '⚡◎ blending live stats + manual logs', kind: 'hybrid' },
  manual: { label: '◎ based on your manual logs', kind: 'manual' },
};

/** Bands whose acute window is empty/absent, so a regime badge would misleadingly claim 'manual'. */
function showRegime(band: ReadinessBand): boolean {
  return band !== 'insufficient-data' && band !== 'rusty';
}

export function readiness(ctx: ViewContext): HTMLElement {
  if (!ctx.data.readinessSettings.enabled) return disabledView(ctx);

  const r = ctx.data.readiness;
  // Fewer than 2 scored trend points make a "trend" line meaningless — hide
  // the chart rather than draw a flat/single-dot line that implies more
  // history than actually exists (F1).
  const scoredPoints = r.trend.filter((p) => p.score !== null).length;
  return h('div', { class: 'view' },
    viewHead('Readiness', 'Training load & recovery — a wellness heuristic, not a diagnosis', globalHelp(ctx)),
    scoreCard(ctx),
    r.unlock ? unlockingCard(r.unlock) : loadCard(ctx),
    scoredPoints >= 2 ? chartCard(ctx) : null,
    card({ title: 'Settings' }, readinessSettingsEditor(ctx)),
  );
}

/**
 * Replaces the Training load card while the readiness gate itself hasn't
 * been met (F1) — the old behavior rendered `loadCard` anyway, with every
 * number at its zeroed placeholder (`emptyLoad()`), which read as a
 * measured "0 games/day · 1.00× vs baseline" rather than the true "nothing
 * computed yet" it actually was. Both dimensions are an AND, not an either:
 * the gate needs the game count AND the day span together.
 */
function unlockingCard(unlock: NonNullable<ReadinessSummary['unlock']>): HTMLElement {
  return card({ title: 'Unlocking readiness', sub: 'across all your accounts' },
    unlockHint(`Readiness needs ${unlock.minGames} games over ${unlock.minSpanDays} days of history`, [
      { have: unlock.games, need: unlock.minGames, label: 'games' },
      { have: unlock.days, need: unlock.minSpanDays, label: 'days' },
    ]),
    h('div', { class: 'hint', style: { marginTop: '10px' } },
      'Logging your mental state (tilt, comms) alongside matches sharpens the read once it unlocks.'),
  );
}

/** Global "Help" — opens the readiness guide at its Overview. */
function globalHelp(ctx: ViewContext): HTMLElement {
  return button('Help', { variant: 'ghost', onClick: () => openReadinessWiki(ctx) });
}

/** Deep-links a card of the "Why …?" panel to its own wiki article (C8); the screen itself has the one Help button. */
function wikiButton(ctx: ViewContext, id: WikiArticleId): HTMLElement {
  return button('?', {
    variant: 'ghost',
    title: 'How this is calculated',
    onClick: () => openReadinessWiki(ctx, { view: 'article', id, tier: 'plain' }),
  });
}

const fmtBound = (n: number): string => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

/**
 * One family's pull on the composite: signed delta + a DIVERGING bar (C8)
 * centred at 0 rather than a magnitude-only fill from the left edge — each
 * family's bounds are asymmetric (load can cost up to 40 but only earn up to
 * 25), so a plain 0..max fill made a −4 and a +4 look like the same distance
 * from neutral when they aren't. `bounds` mirrors `READINESS_TUNING`'s
 * `{load,perf,subj}DeltaMin/Max` (display-only — not threaded through the
 * contract, same as the score card's hardcoded "75").
 * A bare track (not statBar) — statBar reserves fixed label/value gutters that
 * would leave ~35% of the tile blank here (review finding).
 */
function subscoreTile(label: string, sub: ReadinessSubscore, bounds: { min: number; max: number }, note?: string): HTMLElement {
  const delta = sub.delta;
  const { min, max } = bounds;
  const span = max - min;
  const value = !sub.available ? '—' : `${delta > 0 ? '+' : ''}${Math.round(delta * 10) / 10}`;
  const color = !sub.available || Math.abs(delta) < 1 ? PALETTE.muted : delta < 0 ? (delta <= min / 2 ? PALETTE.loss : PALETTE.mid) : PALETTE.win;
  const zeroPct = (-min / span) * 100;
  const deltaPct = sub.available ? ((delta - min) / span) * 100 : zeroPct;
  const left = Math.min(zeroPct, deltaPct);
  const width = Math.abs(deltaPct - zeroPct);
  return h('div', null,
    statBox(value, label),
    h('div', { class: 'track', style: { marginTop: '6px', position: 'relative' } },
      h('div', { style: { position: 'absolute', left: `${zeroPct}%`, top: '0', bottom: '0', width: '1px', background: 'var(--border)' } }),
      h('div', { class: 'track-fill', style: { position: 'absolute', left: `${left}%`, width: `${width}%`, top: '0', bottom: '0', background: color } }),
    ),
    h('div', { class: 'hint', style: { marginTop: '4px', fontSize: 'var(--fs-caption)' } },
      !sub.available ? (note ?? 'no usable data yet') : note ?? ''),
    h('div', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', marginTop: '2px' } }, `${fmtBound(min)} … ${fmtBound(max)}`),
  );
}

/** The three signal families behind the score — research says exposing the WHY
 *  is what makes a composite score trustworthy. */
/**
 * The live arithmetic behind the score (C8) — "75 − 4 − 3.3 = 68" — instead
 * of leaving the reader to eyeball three magnitude bars and do the sum
 * themselves. Gated the same way the Verdict card hides the crisp score at
 * low confidence, so the equation never states a false precision either.
 */
function scoreEquation(r: ReadinessSummary): string {
  const { load, performance, subjective } = r.subscores;
  const term = (n: number): string => `${n >= 0 ? '+' : '−'} ${Math.abs(Math.round(n * 10) / 10)}`;
  return `75 ${term(load.delta)} ${term(performance.delta)} ${term(subjective.delta)} = ${r.score}`;
}

function subscoresCard(ctx: ViewContext): HTMLElement {
  const r = ctx.data.readiness;
  const s = r.subscores;
  const statNote = s.performance.available
    ? `stat coverage ${Math.round((s.performance.coverage ?? 0) * 100)}%`
    : 'needs tracked games with stats';
  const subjNote = s.subjective.available ? '' : 'log mental state or rate your games';
  const sub = r.score !== null && r.confidence !== 'low' ? scoreEquation(r) : 'from a neutral 75';
  return card({ title: 'What moves the score', sub, actions: wikiButton(ctx, 'what-moves-the-score') },
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginTop: '4px' } },
      subscoreTile('Load balance', s.load, { min: -40, max: 25 }),
      subscoreTile('Performance vs your usual', s.performance, { min: -45, max: 8 }, statNote),
      subscoreTile('Self-report', s.subjective, { min: -15, max: 8 }, subjNote),
    ),
  );
}

/** Bands where training load is the concern — worth pointing at the break reminder. */
const BREAK_REMINDER_BANDS: ReadinessBand[] = ['loaded', 'in-the-hole'];

/**
 * The one read (UX board 07): a ring with the score, the band, the headline and
 * the recommendation — nothing else competes with it. The evidence (signals,
 * what moves the score, every confidence gate) sits one click away in the
 * "Why …?" panel instead of four cards side by side. At low confidence the
 * ring shows the band, not a number, so it never reads as more certain than it is.
 */
function scoreCard(ctx: ViewContext): HTMLElement {
  const r = ctx.data.readiness;
  const meta = BAND[r.band];
  const showScore = r.score !== null && r.confidence !== 'low';
  const firstUnmet = r.confidenceGates.find((g) => !g.met);
  return card({ class: 'readiness-hero' },
    scoreRing(showScore ? r.score : null, meta),
    h('div', { class: 'readiness-hero-body' },
      h('div', { class: 'readiness-hero-band', style: { color: meta.color } }, meta.label),
      h('div', { class: 'readiness-hero-headline' }, r.headline),
      r.recommendationText ? h('div', { class: 'readiness-hero-rec' }, r.recommendationText) : null,
      BREAK_REMINDER_BANDS.includes(r.band) ? breakReminderHint(ctx) : null,
      r.confidence !== 'high' && r.band !== 'insufficient-data'
        ? h('div', { class: 'hint', style: { marginTop: '10px', lineHeight: '1.5' } },
            h('strong', null, 'Rough estimate'),
            firstUnmet ? ` — ${SHARPEN_STEP[firstUnmet.key]}` : '.')
        : null,
      h('div', { style: { marginTop: '14px' } },
        button(showScore ? `Why ${r.score}?` : 'Why?', { variant: 'soft', onClick: () => openWhyPanel(ctx) })),
    ),
  );
}

/** The one step that would firm up the read, per unmet confidence gate. */
const SHARPEN_STEP: Record<ReadinessSummary['confidenceGates'][number]['key'], string> = {
  'active-days': 'it firms up as you play on more days.',
  'comparable-games': 'it firms up as more of your games are tracked live instead of logged by hand.',
  'winrate-sample': 'it firms up with a few more decided games on one account.',
  'account-mix': 'it firms up as more of your games are on your main account.',
};

/** The score as a ring — fill = score out of 100, coloured by band. */
function scoreRing(score: number | null, meta: { label: string; color: string }): HTMLElement {
  const R = 44;
  const C = 2 * Math.PI * R;
  const filled = score === null ? 0 : Math.max(0, Math.min(100, score)) / 100;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('class', 'readiness-ring-svg');
  svg.setAttribute('aria-hidden', 'true');
  const circle = (stroke: string, dash?: string): SVGCircleElement => {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '50'); c.setAttribute('cy', '50'); c.setAttribute('r', String(R));
    c.setAttribute('fill', 'none'); c.setAttribute('stroke', stroke); c.setAttribute('stroke-width', '8');
    if (dash) { c.setAttribute('stroke-dasharray', dash); c.setAttribute('stroke-linecap', 'round'); c.setAttribute('transform', 'rotate(-90 50 50)'); }
    return c;
  };
  svg.append(circle('var(--border)'));
  if (filled > 0) svg.append(circle(meta.color, `${filled * C} ${C}`));
  return h('div', { class: 'readiness-ring', role: 'img', 'aria-label': score === null ? meta.label : `Readiness ${score} — ${meta.label}` },
    svg,
    h('span', { class: 'readiness-ring-value num', style: { color: score === null ? 'var(--muted)' : meta.color } }, score === null ? '–' : String(score)),
  );
}

/** "Why 79?" — the evidence behind the read, in a side panel. */
function openWhyPanel(ctx: ViewContext): void {
  const r = ctx.data.readiness;
  const regime = REGIME_META[r.regime];
  openDrawer(() => h('div', { class: 'stack', style: { gap: '14px' } },
    h('div', { class: 'card-title', style: { fontSize: 'var(--fs-heading)' } }, r.score !== null && r.confidence !== 'low' ? `Why ${r.score}?` : 'Why this read?'),
    showRegime(r.band) ? h('div', null, badge(regime.label, regime.kind)) : null,
    whyCard(ctx, r),
    subscoresCard(ctx),
    r.confidenceGates.length
      ? card({ title: 'How sure is this?', sub: `Confidence: ${r.confidence}` },
          h('div', { class: 'stack', style: { gap: '6px', marginTop: '4px' } },
            ...r.confidenceGates.map((g) => h('div', { class: 'hint', style: { lineHeight: '1.5' } }, `${g.met ? '✓' : '○'} ${g.label}`))),
          h('div', { class: 'hint', style: { marginTop: '8px' } },
            `Confidence reflects your last ${READINESS_TUNING.acuteMentalDays}–${READINESS_TUNING.chronicDays} days of games, not your total history.`))
      : null,
  ), { panelClass: 'drawer-panel--wide' });
}

/** Loaded / in-the-hole verdicts point at the break reminder — it's the lever
 *  that lives on Mental, so link straight there instead of leaving it implicit. */
function breakReminderHint(ctx: ViewContext): HTMLElement {
  const br = ctx.data.breakReminder;
  const status = br.enabled
    ? `Break reminder is on after ${br.afterLosses} loss${br.afterLosses === 1 ? '' : 'es'}.`
    : 'Break reminder is off.';
  return h('div', { class: 'hint', style: { marginTop: '8px', lineHeight: '1.5' } },
    `${status} `,
    inlineLink('Open Mental →', {
      title: 'Open the Mental screen',
      onClick: () => ctx.navigate('mental'),
    }),
  );
}

function whyCard(ctx: ViewContext, r: ReadinessSummary): HTMLElement {
  return card({ title: 'What stands out', actions: wikiButton(ctx, 'verdict') },
    r.signals.length
      ? h('div', { class: 'stack', style: { gap: '8px', marginTop: '4px' } },
          ...r.signals.map((s) => h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            h('span', { style: { width: '8px', height: '8px', borderRadius: '50%', background: sevColor(s.severity, r.band), flex: '0 0 auto' } }),
            h('span', { style: { fontSize: 'var(--fs-body)' } }, s.label),
          )))
      : h('div', { class: 'hint', style: { marginTop: '4px' } },
          r.band === 'insufficient-data'
            ? 'Keep logging games to unlock a readiness read.'
            : 'Nothing notable — your load and mental signals look balanced.'),
  );
}

/** Recent games per playing day against the usual, in words. */
function loadSentence(l: ReadinessSummary['load']): string {
  const change = Math.round((l.ratio - 1) * 100);
  const versus = Math.abs(change) < 10 ? 'about as much as usual' : `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than usual`;
  const days = l.consecutiveDays > 1 ? `, ${l.consecutiveDays} days in a row` : '';
  return `You play about ${Math.round(l.acutePerDay)} games a day lately — ${versus}${days}.`;
}

function loadCard(ctx: ViewContext): HTMLElement {
  const l = ctx.data.readiness.load;
  return card({ title: 'Training load', sub: 'across all your accounts' },
    h('div', null, loadSentence(l)),
    h('details', { class: 'fold' },
      h('summary', null, 'The numbers'),
      h('div', { class: 'load-numbers' },
        statBox(l.acutePerDay.toFixed(1), 'games a day, recently', 'Average over your last 3 playing days.'),
        statBox(`${l.ratio.toFixed(2)}×`, 'against your usual', 'Recent games a day divided by your 21-day average — 1.00× is right on habit.'),
        statBox(String(l.consecutiveDays), 'days in a row', 'Playing days in a row ending today, with no rest day between.'),
        statBox(String(Math.round(l.activeDaysPerWeek)), 'playing days a week', 'Averaged over your last 21 days.'),
        statBox(l.restDays === 0 ? 'today' : `${l.restDays} day${l.restDays === 1 ? '' : 's'} ago`, 'last played', 'How long since your last tracked game.'),
      ),
      l.lastSessionGames
        ? h('div', { class: 'hint', style: { marginTop: '10px' } },
            `Last session: ${l.lastSessionGames} game${l.lastSessionGames === 1 ? '' : 's'}${l.lastSessionMinutes != null ? `, about ${l.lastSessionMinutes} minutes` : ''}.`)
        : null),
  );
}

function chartCard(ctx: ViewContext): HTMLElement {
  return card({ title: 'Readiness trend', sub: 'last 3 weeks · higher = fresher' },
    readinessChart(ctx.data.readiness.trend),
  );
}

function disabledView(ctx: ViewContext): HTMLElement {
  return h('div', { class: 'view' },
    viewHead('Readiness', 'Training load & recovery', globalHelp(ctx)),
    card({ title: 'Readiness coach is off' },
      h('div', { class: 'hint', style: { marginBottom: '6px' } },
        'Turn it on to track training load and get rest recommendations from your history and mental tracking.'),
      readinessSettingsEditor(ctx),
    ),
  );
}
