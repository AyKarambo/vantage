/** Home / Overview — priority maps at a glance, the way you locked it in. */
import { h, render } from '../dom';
import type { DashboardData, Group, LiveMatchPayload, PlacementRunSummary, SessionDebrief } from '../../../src/shared/contract';
import { dayKey, dayPartAt, MAP_MIN_GAMES, splitUnknownMap, decided } from '../../../src/core/analytics';
import { COST_MIN_SAMPLE } from '../../../src/core/mentalAnalytics';
import { READINESS_TUNING } from '../../../src/core/readiness';
import { isStale } from '../../../src/core/staleness';
import { dateLong, games, greeting, int, net, pct, relTime, roleLabel, shortMapName, signed, streakText, winrateVerdict, wrState } from '../format';
import { placementParts, rankParts } from '../../../src/core/rankDisplay';
import { PALETTE, wrColor, wrHsl } from '../theme';
import { scatterChart, sparkline, type ScatterPoint } from '../charts/plots';
import { button, calendarHeatmap, card, kpiCard, statBar, statBox, unlockHint } from '../components/primitives';
import { clickableRow } from '../components/clickableRow';
import { inlineLink } from '../components/inlineLink';
import { practiceTargetButton } from '../components/practiceTargetButton';
import { checkInPrompt } from '../components/checkInPrompt';
import { openPlacementComplete } from '../app/placementComplete';
import { openManageRanks } from './settings/accounts';
import { getLiveMatch, subscribeLiveMatch } from '../liveMatch';
import { bridge } from '../bridge';
import { prefs } from '../prefs';
import { store } from '../store';
import { viewHead, type ViewContext } from './view';
import { coachHeadline } from '../coachHeadline';

export function overview(ctx: ViewContext): HTMLElement {
  const d = ctx.data;

  // "Live · Route 66 →" pill (S5) — the header a player alt-tabs to used to
  // only offer "Log match", with no path to the one screen showing the match
  // they're actually in. Mutated in place on its own live subscription
  // (self-cleaning once it leaves the DOM, same idiom shell.ts's nav dot
  // uses) rather than re-rendering the whole view on every ~1s live tick.
  const livePillHost = h('span');
  paintLivePill(livePillHost, getLiveMatch(), ctx);
  const unsubscribeLive = subscribeLiveMatch((p) => {
    if (!livePillHost.isConnected) { unsubscribeLive(); return; }
    paintLivePill(livePillHost, p, ctx);
  });

  // "Log match" lives once, in the title bar, on every screen (UX board 02) —
  // a second copy here only raised the question of which one to press.
  const head = viewHead(`${greeting()}, ${d.greetingName}`, dateLong(), [livePillHost]);

  // `view--overview` scopes the Overview's type scale (--fs-*, see app.css).
  return h('div', { class: 'view view--overview' },
    head,
    todayCard(ctx),
    checkInStrip(ctx),
    nextUpStrip(ctx),
    hiddenHistoryBanner(ctx),
    firstWeekUnlockCard(ctx),
    recapCard(ctx),
    kpiRow(ctx),
    d.overall.games === 0 && d.totalGamesAllTime === 0 ? firstRunCard(ctx) : scatterCard(ctx),
    bottomRow(ctx),
  );
}

/**
 * The true first-run empty state (F4) — no games at all (fresh install, demo
 * declined) used to fall through to the scatter card's "Not enough data yet."
 * chart and its callout's "No net-losing maps — clean season. 🎯", both
 * false: there's no season yet, clean or otherwise, and nothing told a new
 * user that keeping Vantage open while Overwatch runs is how games arrive.
 * "Turn on demo data" is the same `demoPreference` round-trip the first-run
 * prompt and Settings → App behavior use, for anyone who declined it there
 * and wants a look around after all.
 */
function firstRunCard(ctx: ViewContext): HTMLElement {
  const turnOnDemo = (): void => {
    void bridge.setAppSettings({ demoPreference: 'on' }).then(() => store.refresh());
  };
  return card({ title: 'No games tracked yet' },
    h('div', { class: 'hint', style: { lineHeight: '1.55', marginBottom: '14px' } },
      'Vantage records ranked games automatically while Overwatch is open, or log one by hand.'),
    h('div', { style: { display: 'flex', gap: '10px' } },
      button('Log match', { variant: 'primary', onClick: ctx.openLogMatch }),
      button('Turn on demo data', { variant: 'soft', onClick: turnOnDemo }),
    ),
  );
}

/**
 * Winrate per role as comparable bars (O4) — the blended Winrate tile beside it
 * can't say which role is bleeding. A click filters the app to that role, a
 * second click back to all. Hidden with fewer than 2 roles (nothing to compare).
 */
function rolesTile(ctx: ViewContext): HTMLElement | null {
  const d = ctx.data;
  const roles = d.options.roles;
  if (roles.length < 2) return null;
  const byRole = new Map(d.byRole.map((g) => [g.key, g]));
  return h('div', { class: 'kpi kpi--roles' },
    h('div', { class: 'kpi-label' }, 'Winrate by role'),
    ...roles.map((role) => {
      const g = byRole.get(role);
      const active = d.filters.role === role;
      return h('div', {
        class: `role-bar${active ? ' is-active' : ''}`,
        title: active ? 'Show all roles again' : `Show only ${roleLabel(role)}`,
        ...clickableRow(() => ctx.setFilter({ role: active ? 'all' : role })),
      },
        statBar({
          label: roleLabel(role), frac: g?.winrate ?? 0, color: wrColor(g?.winrate ?? 0.5), slim: true, valueWidth: 100,
          valueText: g ? `${pct(g.winrate)} · ${games(g.games)}` : 'no games',
        }));
    }),
  );
}

/**
 * "What do I do next?" (O3) — the landing screen used to never say. Highest
 * urgency first: matches GEP delivered with no result (invisible everywhere
 * but Review until now), then a placement run
 * waiting on the player to confirm its outcome (reusing {@link placementKpi}'s
 * own CTA so there's only one place that wiring lives). The review backlog is
 * the sidebar badge's job, and the last session's own line offers its games. Hidden entirely with
 * nothing pending — this is an alert strip, not a permanent fixture.
 */
function nextUpStrip(ctx: ViewContext): HTMLElement | null {
  const d = ctx.data;
  const items: HTMLElement[] = [];
  if (d.pendingMatches.length > 0) {
    const n = d.pendingMatches.length;
    items.push(nextUpItem(`${n} match${n === 1 ? '' : 'es'} need${n === 1 ? 's' : ''} a result`, () => ctx.navigate('review')));
  }
  const awaiting = d.placements.find((p) => p.awaitingRank);
  if (awaiting) {
    items.push(nextUpItem('Confirm your rank', () => openPlacementComplete({
      account: awaiting.account,
      role: awaiting.role,
      suggestion: awaiting.latestPrediction,
      onDone: () => ctx.refresh(),
    })));
  }
  if (!items.length) return null;
  return h('div', { class: 'next-up' }, ...items);
}

function nextUpItem(label: string, onClick: () => void): HTMLElement {
  return h('button', { class: 'next-up-item', on: { click: onClick } }, label, h('span', { class: 'next-up-arrow' }, '→'));
}

/**
 * The pre-session check-in (S10 phase 2), also offered on the idle Live
 * screen — Overview is the OTHER place a player looks right before queuing.
 * Hidden mid-match (nothing to check in for) and once demo data is in play
 * (a mood log about sample games would just be noise).
 */
function checkInStrip(ctx: ViewContext): HTMLElement | null {
  if (getLiveMatch()?.live) return null;
  const prompt = checkInPrompt(ctx);
  return prompt ? card({ style: { marginBottom: '14px' } }, prompt) : null;
}

/** Renders (or clears) the header's live-match pill in place — see the live subscription in {@link overview}. */
function paintLivePill(host: HTMLElement, p: LiveMatchPayload | null, ctx: ViewContext): void {
  if (!p?.live) { render(host, null); return; }
  const localHero = p.roster.find((r) => r.isLocal)?.hero;
  render(host, h('button', {
    class: 'btn btn--soft live-header-pill',
    title: 'A match is in progress — open Live',
    on: { click: () => ctx.navigate('live') },
  },
    h('span', { class: 'live-header-dot' }),
    `Live · ${p.map ?? 'match in progress'}${localHero ? ` · ${localHero}` : ''} →`,
  ));
}

/**
 * The "Today" card (O1, UX board 02): the strongest computed coaching read as
 * one full sentence at the top of Home, with exactly one action — "See why →"
 * to the screen that explains it, when there is one. It used to be a line of
 * subtitle competing with eight other blocks for attention.
 */
function todayCard(ctx: ViewContext): HTMLElement {
  const headline = coachHeadline(ctx.data);
  const { source, params } = headline;
  return card({ variant: 'glow', class: 'today-card' },
    h('div', { class: 'today-card-label' }, 'Today'),
    h('div', { class: 'today-card-text' }, headline.text),
    source ? button('See why →', { variant: 'primary', onClick: () => ctx.navigate(source, params) }) : null,
  );
}

/**
 * Safety net for a just-imported (or otherwise old) history: when the active
 * date window hides *every* game — filtered games 0 but all-time games > 0 —
 * the Overview would otherwise render a fully blank dashboard that reads as
 * "the import did nothing". Surface the count and a one-click way to see it.
 */
function hiddenHistoryBanner(ctx: ViewContext): HTMLElement | null {
  const d = ctx.data;
  if (d.overall.games > 0 || d.totalGamesAllTime === 0 || d.filters.days === 'all') return null;
  const n = d.totalGamesAllTime;
  return card({ title: 'Your history is outside this date range' },
    h('div', { class: 'hint', style: { lineHeight: '1.55', marginBottom: '12px' } },
      `You have ${int(n)} game${n === 1 ? '' : 's'} in your history, but none in the selected range — imported matches often carry older dates. View your full history to see them.`),
    button(`View all time (${int(n)} games)`, { variant: 'primary', onClick: () => ctx.setFilter({ days: 'all' }) }),
  );
}

/**
 * The first-week unlock ladder (F2) — appears once the demo season has
 * actually retired (shell.ts's `announceDemoRetired` resets the dismissed
 * pref) so a returning player who used to see 149 demo games, 4 demo
 * accounts and a handful of sample targets isn't left wondering where it all
 * went with nothing said about it. States the exact floors that gate Focus,
 * Mental's cost breakdowns and Readiness — reading the real constants those
 * screens themselves gate on, so this can never drift out of sync with what
 * actually unlocks. Auto-hides once the highest floor clears even without an
 * explicit dismiss — nothing left on the ladder to announce by then.
 */
function firstWeekUnlockCard(ctx: ViewContext): HTMLElement | null {
  const d = ctx.data;
  if (d.isSample || d.totalGamesAllTime === 0 || d.totalGamesAllTime >= READINESS_TUNING.minGames) return null;
  if (prefs.get('firstRealGameBannerDismissed') ?? false) return null;
  const dismiss = (): void => { prefs.set('firstRealGameBannerDismissed', true); store.rerender(); };
  return card({ title: 'A few things unlock as you play' },
    h('ul', { class: 'hint', style: { lineHeight: '1.7', margin: '0 0 12px', paddingLeft: '18px' } },
      h('li', null, `${MAP_MIN_GAMES} games on a map — Focus starts ranking it`),
      h('li', null, `${COST_MIN_SAMPLE} flagged games — Mental shows what tilt and comms actually cost you`),
      h('li', null, `${READINESS_TUNING.minGames} games over ${READINESS_TUNING.minSpanDays} days — Readiness starts reading your form`),
    ),
    button('Got it', { variant: 'ghost', onClick: dismiss }),
  );
}

/** Below this many games a session is one line, not a card of statistics about it. */
const RECAP_CARD_GAMES = 3;

/**
 * Last session's debrief (S3) — the trailing gap-based sitting, once it has
 * closed (a still-open one is the sidebar's live "Current session" card).
 * Dismissing COLLAPSES it to a one-line sub rather than removing it outright
 * — the reopen affordance stays visible instead of vanishing until the next
 * sitting closes — keyed by `endedAt` via the `recapShown` pref, so a new
 * sitting's debrief always starts expanded.
 */
function recapCard(ctx: ViewContext): HTMLElement | null {
  const r = ctx.data.recap;
  if (!r) return null;
  const key = String(r.endedAt);
  const host = h('div');
  const openMatches = (): void => ctx.navigate('matches', { day: dayKey(r.startedAt) });
  const titleText = `Last session · ${sessionLabel(r.endedAt)} · ${r.games} game${r.games === 1 ? '' : 's'}`;

  const reviewButton = (): HTMLElement | null => r.ungradedMatchIds.length
    ? button(`Review ${games(r.ungradedMatchIds.length)} →`, { variant: 'soft', onClick: () => ctx.navigate('review') })
    : null;
  if (r.games < RECAP_CARD_GAMES) {
    return h('div', { class: 'session-line' },
      h('span', null, `${titleText} · ${r.wins}–${r.losses}`),
      reviewButton(),
      button('View games →', { variant: 'ghost', onClick: openMatches }),
    );
  }

  const drawCollapsed = (): void => {
    render(host, h('div', {
      class: 'hint', style: { margin: '-4px 0 12px', cursor: 'pointer', lineHeight: '1.5' },
      title: 'Show last session again',
      on: { click: () => { prefs.remove('recapShown'); drawExpanded(); } },
    }, `${titleText} — ${r.wins}–${r.losses}. `, h('span', { class: 'u-dim' }, 'Show again')));
  };

  const drawExpanded = (): void => {
    const dismiss = (): void => { prefs.set('recapShown', key); drawCollapsed(); };
    const boxes = [
      statBox(h('span', { class: r.net >= 0 ? 'is-win' : 'is-loss' }, `${r.wins}–${r.losses}`), net(r.net)),
      statBox(pct(r.winrate), 'winrate'),
      ...(r.srDelta !== undefined ? [statBox(`${signed(Math.round(r.srDelta))}%`, 'SR change')] : []),
      ...(r.bestMap ? [statBox(shortMapName(r.bestMap), 'best map')] : []),
      ...(r.targetHitRate !== undefined ? [statBox(pct(r.targetHitRate), 'targets hit')] : []),
    ].slice(0, 4);
    render(host, card({
      title: titleText,
      sub: recapLine(r),
      actions: button('✕', { variant: 'ghost', title: 'Collapse (shows the sitting again next time)', onClick: dismiss }),
    },
      h('div', { style: { display: 'grid', gridTemplateColumns: `repeat(${boxes.length}, 1fr)`, gap: '10px', marginTop: '4px' } }, ...boxes),
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '12px' } },
        reviewButton(),
        button('View games →', { variant: 'ghost', onClick: openMatches }),
      ),
    ));
  };

  (prefs.get('recapShown') === key ? drawCollapsed : drawExpanded)();
  return host;
}

/** "Tue evening" — the day-part bucket {@link dayPartAt} already uses elsewhere, so this never names a different window than the Trends time-of-day card would. */
function sessionLabel(endedAt: number): string {
  const d = new Date(endedAt);
  const weekday = d.toLocaleDateString(undefined, { weekday: 'short' });
  return `${weekday} ${dayPartAt(d.getHours()).toLowerCase()}`;
}

function recapLine(r: SessionDebrief): string {
  const bits = [`${r.wins}–${r.losses}`];
  if (r.worstMap) bits.push(`toughest: ${r.worstMap}`);
  if (r.flags.tilt) bits.push(`tilt flagged ×${r.flags.tilt}`);
  return bits.join(' · ');
}

/**
 * The Streak KPI's secondary line (C7). "Reset it" used to fire on ANY loss
 * streak — even one loss read as an urgent nudge. Now it only fires once the
 * streak reaches the real break-reminder threshold (or 3, when the reminder
 * itself is off — still a real "maybe pause" number, just not user-tuned).
 * Below that, or with no streak at all, the line falls back to something
 * actually informative: the current sitting's tally, or how long ago the
 * last game was.
 */
function streakDelta(d: DashboardData): { text: string; dir?: 'up' | 'down' } {
  const s = d.streak;
  if (s.type === 'W') return { text: s.count === 1 ? 'won your last game' : `${s.count} wins in a row — keep going`, dir: 'up' };
  if (s.type === 'L') {
    const threshold = d.breakReminder.enabled ? d.breakReminder.afterLosses : 3;
    if (s.count >= threshold) return { text: `${s.count} losses in a row — take a break`, dir: 'down' };
  }
  // Defensive against an empty-string role (seen from the filter bar in some
  // states) as well as the normal 'all' — either way, no suffix is the honest
  // "no role scope" read, not a dangling " · " with nothing after it.
  const roleSuffix = d.filters.role && d.filters.role !== 'all' ? ` · ${roleLabel(d.filters.role)}` : '';
  if (d.session) return { text: `${d.session.wins}–${d.session.losses} this session${roleSuffix}` };
  const last = d.matches[0]?.timestamp;
  return { text: last ? `last game ${relTime(last)}${roleSuffix}` : '—' };
}

/** Wins or losses in a row before Home calls it a streak. */
const STREAK_MIN = 3;

function kpiRow(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  const trendDelta = wrTrendDelta(d.trend, d.overall.winrate);
  // C4: `d.trend`'s own bucketing (matches dashboardData's `weekly` flag) — the
  // old "recent" label never said whether that meant days or weeks, or how many.
  const byWeek = d.filters.days === 'all' || (typeof d.filters.days === 'number' && d.filters.days > 90);
  const bucketWord = byWeek ? 'weeks' : 'days';
  // C3: a period-over-period read beside the existing smoothed delta — "is
  // this range up or down from the one before it", not just "is the last
  // few days up or down from this range's own average". Winrate needs
  // decided games on both sides to mean anything; the games count doesn't.
  const prev = d.previous;
  const prevDecided = prev ? decided(prev.overall) : 0;
  const curDecided = decided(d.overall);
  const winrateSub = prev && prevDecided && curDecided
    ? `vs ${prev.label}: ${signed(Math.round((d.overall.winrate - prev.overall.winrate) * 1000) / 10)} pts`
    : undefined;
  const gamesSub = prev ? `vs ${prev.label}: ${signed(d.overall.games - prev.overall.games)} games` : undefined;
  // O4: every KPI now drills down somewhere — the spec's old "no per-KPI
  // navigation" line predated the app-wide back-stack drill-down model the
  // scatter dot and every other cross-link already follow, and was stale
  // rather than protective.
  // UX board 02: three tiles that each lead with a verdict, not four bare
  // numbers — Winrate absorbs the old Games tile (its W-L-D is the sub-line),
  // and the period comparisons stay one hover away in the tooltip.
  const trendText = trendDelta != null
    ? `${trendDelta >= 0 ? '▴' : '▾'} ${Math.round(Math.abs(trendDelta))} pts over the last 5 ${bucketWord}`
    : undefined;
  const record = `${d.overall.wins}W · ${d.overall.losses}L${d.overall.draws > 0 ? ` · ${d.overall.draws}D` : ''} · ${games(d.overall.games)}`;
  return h('div', { class: 'kpi-row' },
    kpiCard({
      label: 'Winrate',
      value: d.overall.games ? pct(d.overall.winrate) : '–',
      delta: d.overall.games
        ? { text: winrateVerdict(d.overall.winrate), dir: ({ win: 'up', loss: 'down', mid: undefined } as const)[wrState(d.overall.winrate)] }
        : undefined,
      title: [trendText, winrateSub, gamesSub].filter(Boolean).join(' · ') || undefined,
      sub: d.overall.games ? record : undefined,
      onClick: () => ctx.navigate('trends'),
    }),
    rankKpi(ctx),
    rolesTile(ctx),
    // One win or loss isn't a streak — the tile appears once it's worth a word.
    d.streak.count >= STREAK_MIN ? kpiCard({
      label: 'Streak',
      value: streakText(d.streak),
      delta: streakDelta(d),
      // C7: the "ride it"/"reset it" cue is the actionable read; best/worst
      // in range is real context that doesn't need to fight it for space.
      title: `Best W${d.extremes.longestWin} · worst L${d.extremes.longestLoss} in range`,
      onClick: () => ctx.navigate('matches'),
    }) : null,
  );
}

/**
 * Rank KPI — the user's real anchored rank when set, else the winrate heuristic.
 * The anchored rank always wins, so setting a rank in Settings is reflected here.
 * This is the ONE surface that shows the anchor→now movement arrow (▴/▾/neutral),
 * so it's the only caller that passes `movement` to the shared rank renderer —
 * and the arrow is truthful (no more hard-coded `dir: 'up'`).
 *
 * While the anchored (account, role) track is in an OPEN placement run, none of
 * that applies — Overwatch shows no ±%, no protection and no movement during
 * placements — so this renders `Placements N/10` (+ the latest prediction, when
 * one exists) instead, via the shared {@link placementParts}. Once that run is
 * `awaitingRank`, {@link placementKpi} swaps the prediction for the "confirm
 * your rank" label and a `Confirm rank` CTA — Overview is the home screen, so
 * this is the main place the player meets it.
 */
function rankKpi(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  const r = d.primaryRank;
  if (r) {
    const openRun = d.placements.find((p) => p.account === r.account && p.role === r.role && !p.completed);
    if (openRun) return placementKpi(openRun, ctx);
    // Short: the KPI value is 22px mono in a ~153px card at the 1040px minimum
    // window, where "Grandmaster 3" wraps to a second line and unbalances the row.
    const p = rankParts({ tier: r.tier, division: r.division, progressPct: r.progressPct, protected: r.protected, movement: r.movement, short: true });
    const arrow = p.movementDir === 'up' ? '▴ ' : p.movementDir === 'down' ? '▾ ' : '';
    // The magnitude itself, not just its direction (C1) — `r.movement` was
    // already computed and threaded through for exactly this, but the tile
    // used to reduce it to a bare arrow and show the UNRELATED in-division
    // buffer % next to it, so "how much" never actually appeared anywhere.
    const moved = p.movementDir !== 'neutral' ? `${signed(Math.round(r.movement))}% since anchor · ` : '';
    const context = r.protected ? `${p.bufferPctText} · rank protected` : `${p.bufferPctText} in division`;
    return kpiCard({
      label: 'Rank',
      // Short: 22px mono in a ~153px card at the 1040px minimum window, with
      // no room for "Grandmaster 3" on one line.
      value: `${p.rankLabel}${p.shield ? ' 🛡' : ''}`,
      delta: {
        text: `${arrow}${moved}${context}`,
        // Colour the arrow only when it actually points — neutral stays unstyled.
        ...(p.movementDir === 'up' ? { dir: 'up' as const } : p.movementDir === 'down' ? { dir: 'down' as const } : {}),
      },
      // O4: this branch has no action button of its own — the anchored
      // account is already known, so the drill-down skips the "which
      // account" guess the winrate-heuristic branch below needs.
      onClick: () => openManageRanks(r.account, () => ctx.refresh()),
    });
  }
  // No anchored rank — but check for an open run before falling back to the
  // winrate heuristic. An UNANCHORED track is the likeliest place to be placing
  // at all (a fresh account, a role never queued), and showing a winrate-derived
  // rank while the player is mid-placements is precisely the fabrication this
  // feature exists to remove. `primaryRank` is absent here, so the track comes
  // from the active filter scope instead.
  const scoped = d.placements.filter((p) =>
    !p.completed
    && (d.filters.account === 'all' || p.account === d.filters.account)
    && (d.filters.role === 'all' || p.role === d.filters.role));
  if (scoped.length === 1) return placementKpi(scoped[0], ctx);
  if (scoped.length > 1) {
    // Several tracks placing and nothing to disambiguate them: say that plainly
    // rather than picking one arbitrarily or reverting to the heuristic.
    return kpiCard({
      label: 'Rank', value: 'Placements', delta: { text: `${scoped.length} tracks in progress` },
      onClick: () => ctx.navigate('settings', { section: 'accounts' }),
    });
  }
  // Goes through `rankParts` like the anchored branch above rather than
  // composing the label by hand — the inline version bypassed the shared
  // renderer entirely and so was invisible to any change made there.
  const est = rankParts({
    tier: d.progression.tier, division: d.progression.division,
    progressPct: d.progression.progressPct, protected: false,
  });
  // C4: this used to glue a fake movement arrow (from `progression.delta`,
  // an unrelated recent-trend read) onto the in-division buffer %, with
  // nothing marking the whole tile as a winrate guess rather than ground
  // truth — the movement arrow stays anchored-branch-only now.
  const targetAccount = d.filters.account !== 'all' ? d.filters.account : d.options.accounts[0];
  return kpiCard({
    label: 'Rank',
    value: est.rankLabel,
    delta: { text: 'Estimated from your winrate' },
    ...(targetAccount
      ? { action: { label: 'Set rank', run: () => openManageRanks(targetAccount, () => ctx.refresh()) } }
      : {}),
  });
}

/**
 * The Rank KPI's shape for an OPEN placement run — shared by both of
 * {@link rankKpi}'s placement branches (the anchored track's own run, and the
 * "exactly one track placing" fallback) so the CTA is only wired once. Once
 * the run has counted out and is `awaitingRank`, the stale in-run prediction
 * is replaced with the "confirm your rank" label plus a `Confirm rank` button
 * that opens the same reveal-rank dialog every other surface uses (AC5).
 */
function placementKpi(run: PlacementRunSummary, ctx: ViewContext): HTMLElement {
  const pp = placementParts(run.counted, run.target, run.latestPrediction, run.awaitingRank);
  return kpiCard({
    label: 'Rank',
    value: pp.counter,
    delta: { text: pp.predictionLabel ?? pp.awaitingLabel ?? 'no prediction yet' },
    ...(run.awaitingRank
      ? {
          action: {
            label: 'Confirm rank',
            run: () => openPlacementComplete({
              account: run.account,
              role: run.role,
              suggestion: run.latestPrediction,
              onDone: () => ctx.refresh(),
            }),
          },
        }
      // Still placing (not yet awaiting a result): no action button of its
      // own, so the card itself drills down to where the run can be managed.
      : { onClick: () => ctx.navigate('settings', { section: 'accounts' }) }),
  });
}

/**
 * The Top-priority panel's empty state — same distinction Focus's own empty
 * state makes (F1, F4): a genuinely clean season reads differently from a
 * first-week player whose maps just haven't reached the floor yet, which the
 * old "clean season" copy claimed either way. Gated on `qualifiedMaps` (F4)
 * rather than the single best map's raw game count, which — including the
 * 'Unknown' placeholder bucket — could clear `MAP_MIN_GAMES` on games no real
 * map ever qualified from.
 */
function scatterCalloutsEmpty(d: DashboardData): HTMLElement {
  if (d.qualifiedMaps === 0) {
    const bestMapGames = Math.max(0, ...d.byMap.filter((m) => m.key !== 'Unknown').map((m) => m.games));
    return h('div', { style: { paddingTop: '10px' } },
      unlockHint(`Unlocks at ${MAP_MIN_GAMES} games on a map`, [
        { have: bestMapGames, need: MAP_MIN_GAMES, label: 'games on your most-played map' },
      ]));
  }
  return h('div', { class: 'empty empty--good', style: { paddingTop: '10px' } }, 'No map is losing more than it wins — clean season. 🎯');
}

function scatterCard(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  const points = toScatter(d.byMap);
  const focus = d.focusMaps.filter((f) => f.net > 0).slice(0, 3);
  // H1: a map the master-data catalog marks out of the competitive pool still
  // gets a row (it happened, it stays in the picture) but is flagged — same
  // "Out of pool" read Focus's own map rows give it.
  const isActive = new Map(d.masterData.maps.map((m) => [m.name, m.isActive]));

  const callouts = h('div', { class: 'scatter-callouts' },
    h('div', { class: 'scatter-callouts-title' }, 'Top priority'),
    ...(focus.length
      ? focus.map((m) => h('div', {
          class: 'row', style: { cursor: 'pointer' },
          // O4: a real clickable row (keyboard-reachable, same as every other
          // row in the app) instead of a plain div with a click handler —
          // the obvious click, the map name, used to do nothing.
          ...clickableRow(() => ctx.navigate('matches', { map: m.key })),
        },
          h('span', { class: 'dot', style: { background: wrHsl(m.winrate) } }),
          h('div', { class: 'row-main' },
            h('div', { class: 'row-name scatter-callout-name' },
              h('span', null, m.key),
              isActive.get(m.key) === false
                ? h('span', { class: 'tag', title: 'Not in the current competitive map pool' }, 'Out of pool')
                : null),
            h('div', { class: 'row-meta', style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              `${games(m.games)} · ${net(m.wins - m.losses)}`,
              // O4: the same "＋ target" quick-create Focus gives every row —
              // the Overview tease used to make you go to Focus just to act on it.
              practiceTargetButton(ctx, 'map', m.key),
            ),
          ),
          h('span', { class: 'mono scatter-callout-rate', style: { color: wrColor(m.winrate) } }, pct(m.winrate)),
        ))
      : [scatterCalloutsEmpty(d)]),
    h('div', { style: { marginTop: 'auto', paddingTop: '12px' } },
      // F4: nothing is actually dragging the season when the list above is
      // empty (too early to tell, or a genuinely clean one) — the practice
      // hint used to render either way.
      focus.length
        ? h('div', { class: 'hint', style: { lineHeight: '1.55' } }, 'These are dragging your season. Practice them before ranked and review one replay each.')
        : null,
      h('div', { style: { marginTop: '10px' } },
        button('Open Focus →', { variant: 'soft', class: 'btn--block', onClick: () => ctx.navigate('focus') }),
      ),
    ),
  );

  return card(
    { title: 'Every map', sub: 'Below the line you lose more than you win. Further right you play it more.', style: { flex: '1' } },
    h('div', { class: 'overview-scatter' },
      h('div', { class: 'scatter-plot' },
        scatterChart(points, (name) => ctx.navigate('matches', { map: name }))),
      callouts,
    ),
  );
}

/**
 * Bottom row = Activity + Active targets + Heroes (O3), with Mental and
 * Readiness as one line each: their screens explain them, Home only says
 * whether there's something to look at. The "Focus queue" card was removed
 * deliberately (issue #71): the scatter's "Top priority" is the Focus tease.
 */
function bottomRow(ctx: ViewContext): HTMLElement {
  return h('div', null,
    h('div', { class: 'home-links' }, readinessLine(ctx), mentalLine(ctx)),
    h('div', { class: 'overview-bottom' },
      activityCard(ctx), ctx.data.pro.full ? activeTargetsCard(ctx) : null, overviewHeroesCard(ctx)));
}

/** One teaser line: what it is, what it says right now, and a click to the screen. */
function homeLink(label: string, text: string, onClick: () => void): HTMLElement {
  return h('div', { class: 'home-link', ...clickableRow(onClick) },
    h('span', { class: 'home-link-label' }, label),
    h('span', { class: 'home-link-text' }, text),
    h('span', { class: 'next-up-arrow' }, '→'));
}

function mentalLine(ctx: ViewContext): HTMLElement | null {
  const d = ctx.data;
  if (!d.overall.games) return null;
  return homeLink('Mental', `Tilted in ${d.mental.flags.tilt} of ${games(d.overall.games)}`, () => ctx.navigate('mental'));
}

/** Readiness is Vantage Pro (#337): no teaser without access. */
function readinessLine(ctx: ViewContext): HTMLElement | null {
  const d = ctx.data;
  if (!d.pro.full || !d.readinessSettings.enabled) return null;
  return homeLink('Readiness', d.readiness.recommendationText || d.readiness.headline, () => ctx.navigate('readiness'));
}

/**
 * "What am I actively grading?" (O3) — the coaching loop is improvement
 * targets, but the Overview used to only tease them as the recap's
 * "targets hit" box (usually just "—"). One row per active, non-archived
 * target: name, hit-rate sparkline (the same trend Targets' own screen
 * plots), and a stale tag when it's overdue for rotation — the same
 * {@link isStale} check the Targets active-set panel already gates its own
 * nudge on, so this can never disagree with it.
 */
function activeTargetsCard(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  const active = d.targets.filter((t) => t.isActive && !t.archivedAt);
  if (!active.length) {
    return card({ title: 'Active targets', style: { flex: '1' } },
      h('div', { class: 'hint', style: { lineHeight: '1.5' } },
        'No active target — pick one from the library → ',
        inlineLink('Targets', { onClick: () => ctx.navigate('targets') })));
  }
  const now = Date.now();
  return card({ title: 'Active targets', style: { flex: '1' } },
    h('div', { class: 'stack', style: { gap: '8px' } },
      ...active.map((t) => {
        const stale = isStale(t.activatedAt, t.matchesSinceActive, now, d.staleness);
        // The name wraps (never truncates) and the trend + rate drop under it
        // when the card is too narrow for both on one line — see .target-row.
        return h('div', {
          class: 'target-row',
          ...clickableRow(() => ctx.navigate('targetDetail', { targetId: t.id })),
        },
          h('span', { class: 'target-row-name', title: t.name }, t.name),
          h('span', { class: 'target-row-stats' },
            sparkline(t.spark, { width: 46, height: 16, color: wrColor(t.hitRate) }),
            h('span', { class: 'mono target-row-rate', style: { color: wrColor(t.hitRate) } }, pct(t.hitRate)),
            stale ? h('span', { class: 'target-row-stale', title: 'Overdue for rotation' }, 'stale') : null,
          ),
        );
      }),
    ),
  );
}

/**
 * "How am I doing on the heroes I actually play?" (O3) — the scatter and
 * Focus tease are maps-only, so hero form ("Hazard 40% over 5 games") was
 * only ever visible on the Heroes screen even though `byHero` rides on every
 * payload. Top 5 by games; clicking one flashes its row on Heroes (same
 * cross-link pattern Maps' mode cards use for the ranking below them).
 */
function overviewHeroesCard(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  const top = [...d.byHero].sort((a, b) => b.games - a.games).slice(0, 5);
  if (!top.length) {
    return card({ title: 'Heroes', style: { flex: '1' } }, h('div', { class: 'hint' }, 'No hero data in this range yet.'));
  }
  return card({ title: 'Heroes', style: { flex: '1' } },
    h('div', { class: 'stack', style: { gap: '5px' } },
      ...top.map((hs) => h('div', {
        style: { cursor: 'pointer' },
        ...clickableRow(() => ctx.navigate('heroes', { highlight: hs.key })),
      },
        // Stacked (name + "rate · count" on one line, the bar under it): at
        // five-cards-across the card is ~180px, too narrow for a fixed label
        // column, a bar and a "100% · 999g" value side by side — the hero name
        // ("Soldier: 76", "Junker Queen") used to spill over the bar.
        statBar({ label: hs.key, frac: hs.winrate, color: wrColor(hs.winrate), valueText: `${pct(hs.winrate)} · ${games(hs.games)}`, stacked: true }),
      )),
    ),
  );
}

/** Games/day activity heatmap, moved here from Trends (issue #116) — an
 *  at-a-glance read belongs on the landing screen, not the momentum screen. */
function activityCard(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  return card(
    // The window now follows the active filter (O5) rather than a fixed 35 —
    // saying the real span here is the honest "what am I looking at" answer.
    { title: 'Activity', sub: `last ${d.calendar.length} days`, style: { flex: '1' } },
    calendarHeatmap(d.calendar, (date) => ctx.navigate('matches', { day: date })),
    h('div', { class: 'hint', style: { marginTop: '11px', lineHeight: '1.45' } },
      'games/day · colour = winrate · click a day to open its matches'),
  );
}

const READINESS_META: Record<string, { label: string; color: string }> = {
  fresh: { label: 'Fresh', color: PALETTE.win },
  steady: { label: 'Steady', color: PALETTE.win },
  loaded: { label: 'Loaded', color: PALETTE.mid },
  'in-the-hole': { label: 'In the hole', color: PALETTE.loss },
  recovering: { label: 'Recovering', color: PALETTE.accentBright },
  rusty: { label: 'Rusty', color: PALETTE.info },
  'insufficient-data': { label: 'Not enough data', color: PALETTE.muted },
};

/** Compact readiness card — only when the feature is on; deep-links to the
 *  screen. For the Live screen's idle "before you queue" briefing (S1). */
export function readinessCard(ctx: ViewContext): HTMLElement | null {
  const d = ctx.data;
  // Readiness is Vantage Pro (#337): no teaser without access — the nav badge is the only hint.
  if (!d.pro.full || !d.readinessSettings.enabled) return null;
  const r = d.readiness;
  const meta = READINESS_META[r.band] ?? READINESS_META['insufficient-data'];
  const showScore = r.score !== null && r.confidence !== 'low';
  return card({ title: 'Readiness', style: { flex: '1' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '9px', marginTop: '2px' } },
      h('span', { style: { width: '11px', height: '11px', borderRadius: '50%', background: meta.color, flex: '0 0 auto' } }),
      h('span', { style: { fontSize: 'var(--fs-heading)', fontWeight: '600' } }, meta.label),
      showScore ? h('span', { class: 'mono', style: { marginLeft: 'auto', fontSize: 'var(--fs-heading)', color: meta.color } }, String(r.score)) : null,
    ),
    h('div', { class: 'hint', style: { marginTop: '9px', lineHeight: '1.45' } }, r.recommendationText || r.headline),
    h('div', { style: { marginTop: '10px' } },
      button('Open readiness →', { variant: 'soft', class: 'btn--block', onClick: () => ctx.navigate('readiness') }),
    ),
  );
}

// --- helpers ----------------------------------------------------------------

/** How many maps the scatter names; the rest are named on hover. */
const LABELLED_MAPS = 8;

/**
 * One dot per real map, most-played first. The 'Unknown' placeholder isn't a
 * map, so it gets no dot of its own. Every map stays its own point; only the
 * {@link LABELLED_MAPS} with the biggest win/loss gap are named on the chart.
 */
function toScatter(byMap: Group[]): ScatterPoint[] {
  const maps = splitUnknownMap(byMap).maps;
  const standouts = new Set([...maps]
    .sort((a, b) => Math.abs(b.losses - b.wins) - Math.abs(a.losses - a.wins) || b.games - a.games)
    .slice(0, LABELLED_MAPS)
    .map((m) => m.key));
  return [...maps]
    .sort((a, b) => b.games - a.games)
    .map((m) => {
      const net = m.losses - m.wins;
      return {
        name: m.key,
        short: shortMapName(m.key),
        winrate: m.winrate,
        volume: m.games,
        wins: m.wins,
        losses: m.losses,
        net,
        focus: net >= 3,
        labelled: standouts.has(m.key),
      };
    });
}

/**
 * Recent form vs the range average, in winrate points. Uses the mean of the last
 * few buckets rather than a single bucket, so it doesn't swing on one good day.
 */
function wrTrendDelta(trend: Group[], baseline: number): number | null {
  if (trend.length < 3) return null;
  const recent = trend.slice(-5);
  const mean = recent.reduce((sum, b) => sum + b.winrate, 0) / recent.length;
  return (mean - baseline) * 100;
}
