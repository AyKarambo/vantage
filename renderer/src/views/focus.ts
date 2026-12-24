/**
 * Focus — the "work on these" hub: net-losing maps, heroes AND roles (H1) in
 * one ranked list, sample-aware so a real, well-evidenced weakness outranks a
 * same-sized but noisy small sample. The list says what costs you and how much;
 * the panel beside it holds everything about the one you picked — the numbers,
 * the next step, and tracking it as a target.
 */
import { h, render } from '../dom';
import type { DashboardData, FocusEntry, FocusProgress, Role } from '../../../src/shared/contract';
import { MAP_MIN_GAMES, rankFocusAcross } from '../../../src/core/analytics';
import { games, net, pct, roleLabel, points, shortDate, signed } from '../format';
import { wrColor } from '../theme';
import { button, card, emptyState, statBox, unlockHint } from '../components/primitives';
import { TREND_META } from '../components/trendArrow';
import { inlineLink } from '../components/inlineLink';
import { roleIcon } from '../components/roleIcon';
import { practiceTargetButton } from '../components/practiceTargetButton';
import { openHeroDrawer } from './heroes';
import { viewHead, type ViewContext } from './view';

/** The picked entry survives a re-render (a filter change, a sync) as long as it is still in the list. */
let pickedId: string | null = null;
const idOf = (e: FocusEntry): string => `${e.dimension}:${e.key}`;

export function focus(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  const ranked = rankFocusAcross(d.focusItems);
  const head = viewHead('Focus', 'What costs you the most games — start at the top');
  if (!ranked.length) return h('div', { class: 'view' }, head, focusEmptyCard(ctx, d));

  const worst = Math.max(...ranked.map((e) => e.net));
  const listHost = h('div', { class: 'split-list' });
  const detailHost = h('div', { class: 'split-detail' });
  const paint = (): void => {
    const picked = ranked.find((e) => idOf(e) === pickedId) ?? ranked[0];
    render(listHost, ...ranked.map((e, i) => focusRow(e, i + 1, worst, e === picked, () => {
      pickedId = idOf(e);
      paint();
      listHost.querySelector<HTMLElement>('.is-on')?.focus();
    })));
    render(detailHost, focusDetail(ctx, picked));
  };
  paint();

  return h('div', { class: 'view' }, head,
    card({ class: 'split-card' }, h('div', { class: 'split' }, listHost, detailHost)));
}

const DIMENSION_LABEL: Record<FocusEntry['dimension'], string> = { role: 'Role', hero: 'Hero', map: 'Map' };

/** What to actually do about it — one concrete next step per kind of weakness. */
const NEXT_STEP: Record<FocusEntry['dimension'], string> = {
  role: 'Look at which heroes and maps drag it down before you queue it again.',
  hero: 'Warm up on it unranked and watch one replay of a loss.',
  map: 'Run it in a custom game and check which hero struggles there.',
};

const nameOf = (e: FocusEntry): string => (e.dimension === 'role' ? roleLabel(e.key) : e.key);

/** "Map · Escort", with a note when practising it wouldn't move a real queue. */
const kindOf = (e: FocusEntry): string =>
  [DIMENSION_LABEL[e.dimension], e.mode, e.inPool === false ? 'out of pool' : null].filter(Boolean).join(' · ');

/** A list row: place, name, and how much it costs as a bar measured against the costliest entry. */
function focusRow(e: FocusEntry, place: number, worst: number, on: boolean, pick: () => void): HTMLElement {
  return h('button', { class: `split-row focus-row${on ? ' is-on' : ''}`, 'aria-pressed': String(on), on: { click: pick } },
    h('span', { class: 'focus-row-place num' }, String(place)),
    h('span', { class: 'split-row-name' }, nameOf(e), h('span', { class: 'focus-row-kind' }, kindOf(e))),
    h('span', { class: 'focus-row-cost num' }, net(-e.net)),
    h('span', { class: 'focus-row-bar' }, h('span', { style: { width: `${Math.round((e.net / worst) * 100)}%` } })),
  );
}

/** Everything about the picked entry: the numbers, who was played, the next step, the actions. */
function focusDetail(ctx: ViewContext, e: FocusEntry): HTMLElement {
  const track = e.progress || e.inPool === false ? null : practiceTargetButton(ctx, e.dimension, e.key);
  track?.classList.remove('btn--xs', 'btn--ghost');
  track?.classList.add('btn--primary');
  const draws = e.games - e.wins - e.losses;
  return h('div', { class: 'stack', style: { gap: '18px' } },
    h('div', null,
      h('div', { class: 'focus-kicker' }, kindOf(e)),
      h('div', { class: 'split-title' }, e.dimension === 'role' ? roleIcon(e.key as Role) : null, nameOf(e))),
    h('div', { class: 'stat-grid' },
      statBox(h('span', { style: { color: wrColor(e.winrate) } }, pct(e.winrate)), 'winrate'),
      statBox(`${e.wins}–${e.losses}`, `in ${games(e.games)}${draws ? ` · ${draws} ${draws === 1 ? 'draw' : 'draws'}` : ''}`),
      trendBox(e)),
    e.srNet !== undefined
      ? h('div', { class: 'hint' }, 'Skill rating here: ', h('span', { class: e.srNet >= 0 ? 'is-win' : 'is-loss' }, `${signed(Math.round(e.srNet))}%`))
      : null,
    e.heroes?.length ? heroRecords(ctx, e.heroes) : null,
    h('div', null,
      h('div', { class: 'field-label' }, e.progress ? 'Since you track it' : 'What to do'),
      e.progress ? progressLine(e.progress) : h('div', { class: 'focus-step' }, NEXT_STEP[e.dimension])),
    h('div', { class: 'focus-actions' },
      track,
      ...openLinks(ctx, e).map(([label, run]) => button(label, { variant: 'ghost', onClick: run }))),
  );
}

/** Recent games against earlier ones. */
function trendBox(e: FocusEntry): HTMLElement {
  if (!e.trend) return statBox(h('span', { class: 'u-dim' }, '–'), 'too few games for a trend');
  const meta = TREND_META[e.trend];
  // Whole points (UX board 08): "−33.3" on a handful of games claims a precision the sample doesn't have.
  const text = e.trendPts === undefined || e.trend === 'flat' ? 'Steady' : points(Math.round(e.trendPts));
  return statBox(h('span', { style: { color: meta.color } }, text), 'lately');
}

/** Where to look closer, by kind of entry. */
function openLinks(ctx: ViewContext, e: FocusEntry): Array<[string, () => void]> {
  switch (e.dimension) {
    case 'map': return [
      ['See the games', () => ctx.navigate('matches', { map: e.key })],
      ['Compare maps', () => ctx.navigate('maps', { highlight: e.key })],
    ];
    case 'hero': return [['Open hero', () => openHeroDrawer(ctx, e.key)]];
    case 'role': return [['Open trends', () => { ctx.setFilter({ role: e.key }); ctx.navigate('trends'); }]];
  }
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

/** The heroes behind a map's record (H2's FocusEntry.heroes), each opening its drawer. */
function heroRecords(ctx: ViewContext, heroes: NonNullable<FocusEntry['heroes']>): HTMLElement {
  return h('div', null,
    h('div', { class: 'field-label' }, 'Heroes you played there'),
    h('div', { class: 'focus-heroes' }, ...heroes.map((hr) => h('div', { class: 'focus-hero' },
      inlineLink(hr.hero, { title: `Open ${hr.hero}`, onClick: () => openHeroDrawer(ctx, hr.hero) }),
      h('span', { class: 'num u-muted' }, `${hr.wins}–${hr.losses}`)))));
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

