/**
 * Focus — the "work on these" hub: net-losing maps, heroes AND roles (H1) in
 * one list (UX board 08), ranked by a sample-aware deficit so a real,
 * well-evidenced weakness outranks a same-sized but noisy small sample; the
 * top three as cards with a next step each.
 * Every row carries a trend verdict and, when an improvement target is
 * linked, the since-flagged progress. Overview teases → Focus prioritizes →
 * Maps/Trends stay the raw reference tables → Targets is the commitment.
 */
import { h } from '../dom';
import type { DashboardData, FocusEntry, FocusProgress } from '../../../src/shared/contract';
import { MAP_MIN_GAMES, rankFocusAcross } from '../../../src/core/analytics';
import { games, net, pct, roleLabel, signed, points, shortDate } from '../format';
import { wrColor } from '../theme';
import { button, card, emptyState, unlockHint } from '../components/primitives';
import { TREND_META } from '../components/trendArrow';
import { inlineLink } from '../components/inlineLink';
import { practiceTargetButton } from '../components/practiceTargetButton';
import { openHeroDrawer } from './heroes';
import { viewHead, type ViewContext } from './view';

export function focus(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  // UX board 08: one ranking across roles, heroes and maps — the three that
  // cost the most as cards with a next step each, the rest as a quiet list.
  // Twelve equally loud rows read as "nothing here is more important".
  const ranked = rankFocusAcross(d.focusItems);
  const top = ranked.slice(0, 3);
  const rest = ranked.slice(3);

  return h('div', { class: 'view' },
    viewHead('Focus', 'What costs you the most right now — start at the top'),
    top.length ? h('div', { class: 'focus-top' }, ...top.map((e, i) => focusCard(ctx, e, i + 1))) : null,
    rest.length
      ? card({ title: 'Also costing you', sub: 'roles, heroes and maps, most costly first' },
          h('div', { class: 'stack', style: { gap: '12px' } }, ...rest.map((e) => focusRow(ctx, e))))
      : null,
    ranked.length ? null : focusEmptyCard(ctx, d),
    card({ variant: 'glow', title: 'Build a focus routine' },
      h('p', { class: 'hint', style: { lineHeight: '1.6', margin: '0 0 12px' } },
        'Practice your bottom three before ranked and review one replay each. Small, repeatable — that is how the deficit closes.'),
      // Targets are Vantage Pro (#337): the advice stays free, the jump into the builder doesn't.
      d.pro.full ? button('Start a routine →', { variant: 'primary', onClick: () => ctx.navigate('targets') }) : null,
    ),
  );
}

const DIMENSION_LABEL: Record<FocusEntry['dimension'], string> = { role: 'Role', hero: 'Hero', map: 'Map' };

/** What to actually do about it — one concrete next step per kind of weakness. */
const NEXT_STEP: Record<FocusEntry['dimension'], string> = {
  role: 'Look at which heroes and maps drag it down before you queue it again.',
  hero: 'Warm up on it unranked and watch one replay of a loss.',
  map: 'Run it in a custom game and check which hero struggles there.',
};

/** One of the top three: rank, what it costs, the trend, and a next step. */
function focusCard(ctx: ViewContext, e: FocusEntry, place: number): HTMLElement {
  const track = e.progress || e.inPool === false ? null : practiceTargetButton(ctx, e.dimension, e.key);
  track?.classList.remove('btn--xs');
  return card({ class: 'focus-card' },
    h('div', { class: 'focus-card-kicker' },
      h('span', { class: 'focus-card-place' }, String(place)),
      DIMENSION_LABEL[e.dimension],
      e.dimension === 'map' && e.mode ? ` · ${e.mode}` : '',
      e.inPool === false ? ' · out of pool' : '',
    ),
    h('div', { class: 'focus-card-name' }, entryLink(ctx, e, true)),
    h('div', { class: 'focus-card-cost' },
      h('span', { class: 'is-loss' }, net(-e.net)),
      h('span', { class: 'u-dim' }, ` · ${pct(e.winrate)} in ${games(e.games)}`)),
    trendPill(e),
    e.dimension === 'map' ? heroRecordLine(ctx, e) : null,
    e.progress ? progressLine(e.progress) : h('div', { class: 'hint focus-card-step' }, NEXT_STEP[e.dimension]),
    track,
  );
}

/**
 * Focus's empty state (F1, F4) — three genuinely different situations that
 * used to collapse into two: no games in range at all (a filter problem, not
 * a coaching verdict), games in range but no map has reached the floor yet
 * (too early to tell, distinct from Overview's `qualifiedMaps` gate below),
 * and a real, well-evidenced clean season. `d.byMap` carries every map with
 * at least one game (no floor of its own, unlike `qualifiedMaps`), so its
 * best non-'Unknown' count is the honest "how close" progress read.
 */
function focusEmptyCard(ctx: ViewContext, d: DashboardData): HTMLElement {
  if (d.overall.games === 0) {
    const hasOlderGames = d.totalGamesAllTime > 0 && d.filters.days !== 'all';
    return card({ title: 'Work on these' },
      emptyState({
        body: 'No games in this range yet.',
        ...(hasOlderGames
          ? { action: { label: `Show all time (${d.totalGamesAllTime} games)`, run: () => ctx.setFilter({ days: 'all' }) } }
          : {}),
        secondaryAction: { label: 'Log a match', run: () => ctx.openLogMatch() },
      }));
  }
  if (d.qualifiedMaps === 0) {
    const bestMapGames = Math.max(0, ...d.byMap.filter((m) => m.key !== 'Unknown').map((m) => m.games));
    return card({ title: 'Work on these' },
      unlockHint(`Unlocks at ${MAP_MIN_GAMES} games on a map`, [
        { have: bestMapGames, need: MAP_MIN_GAMES, label: 'games on your most-played map' },
      ]),
      h('div', { class: 'hint', style: { marginTop: '10px' } },
        'See how close every map is on ', inlineLink('Maps', { onClick: () => ctx.navigate('maps') }), '.'),
    );
  }
  return card({ title: 'Work on these' }, h('div', { class: 'empty empty--good' }, 'Nothing is losing more than it wins right now — nice. 🎯'));
}

/** A row of the "Also costing you" list — no button: the three cards above are what to work on. */
function focusRow(ctx: ViewContext, e: FocusEntry): HTMLElement {
  return h('div', null,
    h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px' } },
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'baseline', minWidth: '0', flexWrap: 'wrap' } },
        h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', minWidth: '34px' } }, DIMENSION_LABEL[e.dimension]),
        entryLink(ctx, e),
        // H1: a map outside the current competitive pool still gets a row
        // (history stays visible) but is flagged rather than treated as a
        // live weakness — practicing it wouldn't move a real queue.
        e.inPool === false ? h('span', { class: 'tag', title: 'Not in the current competitive map pool' }, 'Out of pool') : null,
        e.dimension === 'map' && e.mode ? h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, e.mode) : null,
        trendPill(e),
      ),
      h('div', { style: { display: 'flex', gap: '12px', alignItems: 'baseline' } },
        h('span', { class: 'is-loss num', style: { fontSize: 'var(--fs-body)' } }, net(-e.net)),
        // Net SR (C2) beside net wins — display only, the ranking stays the
        // sample-aware deficit (H1).
        e.srNet !== undefined
          ? h('span', { class: `num ${e.srNet >= 0 ? 'is-win' : 'is-loss'}`, style: { fontSize: 'var(--fs-caption)' } }, `${signed(Math.round(e.srNet))}%`)
          : null,
        h('span', { class: 'num', style: { color: wrColor(e.winrate) } }, pct(e.winrate)),
        h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, games(e.games)),
      ),
    ),
    e.progress ? progressLine(e.progress) : null,
  );
}

/** The row's primary click target — where "open the games behind this" points, by dimension. */
function entryLink(ctx: ViewContext, e: FocusEntry, withMapsLink = false): HTMLElement {
  if (e.dimension === 'map') {
    // The primary action opens the games behind this row (H3) — the plain
    // div this used to be was a dead end, the one thing every other
    // "open the map" surface in the app already promised. A secondary
    // "↗ Maps" keeps today's flash-jump to the aggregate ranking, for
    // "how does this map look overall" rather than "which games".
    return h('span', { style: { display: 'inline-flex', gap: '8px', alignItems: 'baseline' } },
      inlineLink(e.key, {
        class: 'row-name',
        style: { fontSize: 'var(--fs-body)' },
        title: `Open your ${e.key} matches`,
        onClick: () => ctx.navigate('matches', { map: e.key }),
      }),
      withMapsLink ? inlineLink('↗ Maps', {
        class: 'u-dim',
        style: { fontSize: 'var(--fs-caption)' },
        title: `See ${e.key} on the Maps ranking`,
        onClick: () => ctx.navigate('maps', { highlight: e.key }),
      }) : null,
    );
  }
  if (e.dimension === 'hero') {
    return inlineLink(e.key, {
      class: 'row-name',
      style: { fontSize: 'var(--fs-body)' },
      title: `Open the ${e.key} drawer`,
      onClick: () => openHeroDrawer(ctx, e.key),
    });
  }
  // role
  return inlineLink(roleLabel(e.key), {
    class: 'row-name',
    style: { fontSize: 'var(--fs-body)' },
    title: `Open Trends scoped to ${roleLabel(e.key)}`,
    onClick: () => { ctx.setFilter({ role: e.key }); ctx.navigate('trends'); },
  });
}

/** "with Genji 1-4 · Tracer 0-2 · Sombra 1-0" — the top heroes behind a map
 *  entry's record, per-game credit (H2's FocusEntry.heroes), each opening
 *  that hero's own drawer. */
function heroRecordLine(ctx: ViewContext, e: FocusEntry): HTMLElement | null {
  if (!e.heroes?.length) return null;
  return h('div', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', marginTop: '4px' } },
    'with ',
    ...e.heroes.flatMap((hr, i) => [
      i > 0 ? ' · ' : '',
      inlineLink(`${hr.hero} ${hr.wins}-${hr.losses}`, {
        style: { fontSize: 'var(--fs-caption)' },
        title: `Open the ${hr.hero} drawer`,
        onClick: () => openHeroDrawer(ctx, hr.hero),
      }),
    ]),
  );
}

/** The recent-vs-earlier verdict as a small tinted readout — the point delta
 *  alongside the arrow, same grammar {@link progressLine} already uses. */
function trendPill(e: FocusEntry): HTMLElement | null {
  if (!e.trend) return null;
  const meta = TREND_META[e.trend];
  // Whole points (UX board 08): "−33.3 pts" on a handful of games claims a precision the sample doesn't have.
  const text = e.trendPts === undefined || e.trend === 'flat' ? meta.label : `${points(Math.round(e.trendPts))} lately`;
  return h('span', { class: 'num', style: { color: meta.color, fontSize: 'var(--fs-caption)' } }, `${meta.arrow} ${text}`);
}

/**
 * The closing-the-loop read for an entry that already has a tracked target:
 * the winrate moved since it was flagged (once both sides have enough decided
 * games), or an honest "tracking since" line while the sample is still small.
 */
function progressLine(p: FocusProgress): HTMLElement {
  const since = shortDate(p.since);
  const games = `${p.gamesSince} game${p.gamesSince === 1 ? '' : 's'} since`;
  if (p.deltaPts === undefined) {
    return h('div', { class: 'hint', style: { marginTop: '5px', fontSize: 'var(--fs-caption)' } },
      `◎ tracking “${p.targetName}” since ${since} · ${games}`);
  }
  const up = p.deltaPts >= 0;
  return h('div', { class: 'hint', style: { marginTop: '5px', fontSize: 'var(--fs-caption)' } },
    h('span', { class: `num ${up ? 'is-win' : 'is-loss'}` },
      `${up ? '▴' : '▾'} ${points(p.deltaPts)}`),
    ` since you flagged it (${since}) · ${games}`,
  );
}

