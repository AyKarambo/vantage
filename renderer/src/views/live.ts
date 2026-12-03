/**
 * Live — the match you are in right now.
 *
 * Three parts: the live scoreboard (the same component the stored match detail
 * uses, fed from the GEP roster as it ticks), per-team kills, damage and healing
 * summed off that roster plus a kill-feed strip, and the players on this roster
 * you have met before, split into your record WITH them and AGAINST them.
 *
 * ## No score, and why
 *
 * Overwatch's event feed reports no objective score of any kind — the documented
 * `match_info` updates are map, match id, outcome and a Stadium-only round
 * outcome. So this shows KILLS per team and labels them as such. Inventing a
 * scoreline from what the feed does give would be exactly the sort of
 * fabrication guardrail #1 exists to prevent.
 *
 * Kills here are the other side's DEATHS (`liveTeamKills`), not summed
 * eliminations: one death credits up to five eliminations, so team elimination
 * totals can't be compared (a solo death against five credited eliminations
 * would read 5–1 with one player down on each side). Counting players down
 * reads 1–0 instead — and, flipped to kills, higher is better on every line.
 */
import { h, render } from '../dom';
import type { DashboardData, LiveMatchPayload, PlayerRecord, TargetSummary } from '../../../src/shared/contract';
import { dayPartAt, decided } from '../../../src/core/analytics';
import { clockElapsedMs, liveTrueDamage, liveTeamKills } from '../../../src/core/liveMatch';
import { bridge } from '../bridge';
import { getLiveMatch, subscribeLiveMatch } from '../liveMatch';
import { getGepStatus, subscribeGepStatus } from '../gepStatus';
import { scoreboard } from '../components/scoreboard';
import { button, card, emptyState, pill, resultPill, segmented } from '../components/primitives';
import { inlineLink } from '../components/inlineLink';
import { clockText, fmt, games, matchClock, net, pct, relTime, roleLabel, RELATION_LABEL } from '../format';
import { wrColor } from '../theme';
import { readinessCard } from './overview';
import { stopRuleLine } from '../components/stopRuleLine';
import { checkInPrompt } from '../components/checkInPrompt';
import { viewHead, type ViewContext } from './view';
import { gradableTargets } from '../proData';

/** The scoreboard's board: whole match, the round being played, or an earlier round by number. */
type RoundPick = 'match' | 'current' | number;

export function live(ctx: ViewContext): HTMLElement {
  const host = h('div', { class: 'view' });

  /**
   * A live board repaints about once a second. Replacing the subtree between a
   * pointerdown and its pointerup makes the browser drop the click (they must
   * share a target) — and every player name here is a link into their history,
   * so that would be the normal case, not a corner one. The shell's own press
   * guard only covers renders it drives, so this view keeps its own: defer the
   * repaint while a pointer is held, and flush it on release.
   */
  let pressed = false;
  let pendingPaint = false;
  host.addEventListener('pointerdown', () => { pressed = true; }, true);
  const release = (): void => {
    if (!pressed) return;
    pressed = false;
    if (!pendingPaint) return;
    pendingPaint = false;
    // A macrotask runs after the native click that follows pointerup, so this
    // never removes the element that click still needs.
    setTimeout(paint, 0);
  };
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);

  /** Known-player records, refetched only when the roster's names change. */
  let records: PlayerRecord[] = [];
  let recordsKey = '';
  let recordsLoading = false;

  const refreshRecords = (payload: LiveMatchPayload | null): void => {
    const names = (payload?.roster ?? [])
      .filter((p) => !p.isLocal && p.name && p.name !== 'Unknown')
      .map((p) => p.name);
    const key = names.join('|');
    if (key === recordsKey) return;
    recordsKey = key;
    if (!names.length) {
      records = [];
      return;
    }
    recordsLoading = true;
    void bridge.playerRecords(names).then((rows) => {
      // A later roster may have superseded this request while it was in flight.
      if (recordsKey !== key) return;
      records = rows;
      recordsLoading = false;
      paint();
    }).catch(() => { recordsLoading = false; });
  };

  // Cached from Settings (S5) so the "Hide" link's effect and the off-state
  // hint under the tally don't need `appSettings` threaded through the whole
  // live payload for one flag. Optimistic-true until the real value loads —
  // the tally/feed cards themselves already degrade honestly from `p.totals`.
  let killFeedEnabled = true;
  // Which board the scoreboard shows: the whole match, the current round
  // (follows each new round — what the `liveRoundStats` setting opens on), or
  // one earlier round the player picked. Every round rides every push, so a
  // switch repaints at once without waiting for the next tick.
  let roundPick: RoundPick = 'match';
  void bridge.getAppSettings().then((s) => {
    killFeedEnabled = s.liveKillFeed;
    roundPick = s.liveRoundStats ? 'current' : 'match';
    paint();
  });
  const setKillFeed = (enabled: boolean): void => {
    killFeedEnabled = enabled;
    void bridge.setAppSettings({ liveKillFeed: enabled });
    paint();
  };
  const pickRound = (pick: RoundPick): void => {
    // Only "whole match" vs "current round" is a default worth keeping; an
    // earlier round is a one-off look.
    if (typeof pick === 'string') void bridge.setAppSettings({ liveRoundStats: pick === 'current' });
    roundPick = pick;
    paint();
  };

  function paint(): void {
    if (pressed) { pendingPaint = true; return; }
    const payload = getLiveMatch();
    render(host, ...sections(payload, records, recordsLoading, killFeedEnabled, setKillFeed, roundPick, pickRound, ctx));
  }

  const unsubscribe = subscribeLiveMatch((payload) => {
    // Self-cleaning: views are rebuilt on navigation and there is no unmount
    // hook, so the subscription drops itself once its host leaves the DOM.
    if (!host.isConnected) {
      unsubscribe();
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      unsubscribeGep();
      return;
    }
    refreshRecords(payload);
    paint();
  });
  // Repaints the stale-feed card (S6) the moment the feed goes quiet or
  // recovers, rather than waiting for the next unrelated live-match tick.
  const unsubscribeGep = subscribeGepStatus(() => { if (host.isConnected) paint(); });
  // Advance the clock once a second while a round runs. The feed goes quiet for
  // ~40 s at the start of every round (setup), so its ticks can't drive it.
  const clockTimer = setInterval(() => {
    if (!host.isConnected) { clearInterval(clockTimer); return; }
    const p = getLiveMatch();
    const el = host.querySelector('.live-clock');
    if (el && p?.live && p.clock?.runningSince !== undefined) el.textContent = liveClockText(p);
  }, 1000);

  refreshRecords(getLiveMatch());
  paint();
  return host;
}

function sections(
  p: LiveMatchPayload | null,
  records: PlayerRecord[],
  recordsLoading: boolean,
  killFeedEnabled: boolean,
  setKillFeed: (enabled: boolean) => void,
  roundPick: RoundPick,
  pickRound: (pick: RoundPick) => void,
  ctx: ViewContext,
): Node[] {
  if (!p?.live) {
    // A very-recently-ended match gets its own card with a direct link to
    // where it landed (S2); anything older falls back to the plain idle
    // copy below — `endedAt` stays set until the next match starts, so
    // without this a match from hours ago would still claim to have "just"
    // finished.
    const justFinished = p?.endedAt && Date.now() - p.endedAt < JUST_FINISHED_WINDOW_MS
      ? justFinishedCard(p, ctx)
      : null;
    return [
      viewHead('Live', idleSubtitle(p)),
      justFinished ?? idleCard(p),
      ...preQueueCards(ctx),
    ];
  }
  // The scoreboard and team totals follow the round picker; the briefing and
  // known-players cards only need who is playing, so keep `p`.
  const current = p.rounds[p.rounds.length - 1];
  const round = roundPick === 'current' ? current : roundPick === 'match' ? undefined
    // A picked round from an earlier match isn't on this board: show the current one.
    : (p.rounds.find((r) => r.number === roundPick) ?? current);
  const shown = round ? { ...p, roster: round.roster, totals: round.totals } : p;
  return [
    viewHead('Live', liveSubtitle(p)),
    getGepStatus()?.state === 'stale' ? staleCard(ctx) : null,
    briefingCard(p, ctx),
    tallyCard(shown, killFeedEnabled, setKillFeed),
    card({ variant: 'raised' },
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
        h('div', { class: 'review-section-label' }, round ? `Scoreboard · round ${round.number}` : 'Scoreboard'),
        segmented({
          // The last round is "current": picking it follows the next round too.
          options: [
            { value: 'match', label: 'Whole match' },
            ...p.rounds.map((r) => ({ value: r === current ? 'current' : String(r.number), label: String(r.number) })),
          ],
          value: !round ? 'match' : round === current ? 'current' : String(round.number),
          onChange: (v) => pickRound(v === 'match' || v === 'current' ? v : Number(v)),
        }),
      ),
      roundPick !== 'match' && !current
        ? h('div', { class: 'hint', style: { marginBottom: '8px' } },
            'Per-round numbers start with the next round — showing the whole match until then.')
        : null,
      shown.roster.length
        ? scoreboard(shown.roster, (name) => ctx.navigate('playerHistory', { playerName: name }))
        : h('div', { class: 'hint' }, 'Waiting for the game to report the scoreboard…'),
    ),
    knownPlayersCard(p, records, recordsLoading, ctx),
    p.feed.length ? feedCard(p, setKillFeed) : null,
  ].filter((n): n is HTMLElement => n != null);
}

/**
 * "How am I doing here, and what should I be executing?" (S5) — the local
 * player's own record on this map and the active targets that actually
 * apply to what they're playing, both already on the snapshot but never
 * shown while a match is running (the board said who you've met, not how
 * you personally do here).
 */
function briefingCard(p: LiveMatchPayload, ctx: ViewContext): HTMLElement | null {
  if (!p.map) return null;
  const d = ctx.data;
  const record = d.byMap.find((m) => m.key === p.map);
  const local = p.roster.find((r) => r.isLocal);
  // heroScope first (the more specific match); falls back to every active
  // target when nothing scopes to this hero/role — better a full list than
  // an empty briefing.
  const gradable = gradableTargets(d);
  const scoped = gradable.filter((t) => (t.heroScope?.length ? Boolean(local?.hero && t.heroScope.includes(local.hero))
      : t.roleScope ? t.roleScope === local?.role : false));
  const active = scoped.length ? scoped : gradable;

  return card({ variant: 'raised' },
    h('div', { class: 'review-section-label' }, 'Briefing'),
    record
      ? h('div', {
          class: 'row', style: { padding: '2px 0', cursor: 'pointer' },
          on: { click: () => ctx.navigate('maps', { highlight: p.map! }) },
        },
          h('div', { class: 'row-main' },
            h('div', { class: 'row-name' }, p.map),
            // byMap follows the hidden filter bar even though Live itself is
            // filterless — saying the scope stops this reading like an
            // all-time record when it's actually narrower.
            h('div', { class: 'row-meta' }, filterScopeCaption(ctx)),
          ),
          h('span', { class: 'mono', style: { color: wrColor(record.winrate) } },
            `${record.wins}W ${record.losses}L · ${pct(record.winrate)}`),
          h('span', { class: 'u-dim', style: { fontSize: '11px' } }, 'Open map →'),
        )
      : h('div', { class: 'hint' }, `First time on ${p.map} in range.`),
    active.length
      ? h('div', { class: 'stack', style: { gap: '6px', marginTop: '10px' } },
          h('div', { class: 'u-muted', style: { fontSize: '11px' } }, 'Active targets'),
          ...active.slice(0, 4).map((t) => targetRow(t, ctx)),
        )
      : null,
  );
}

/** "Damage · last 30 days · all accounts" — same scope-text convention Heroes' drawer uses (H7), so a filtered read never passes as an all-time one. */
function filterScopeCaption(ctx: ViewContext): string {
  const f = ctx.data.filters;
  const days = f.days;
  const range = typeof days === 'object'
    ? (ctx.data.options.seasons.find((s) => s.id === days.season)?.label ?? 'one season')
    : days === 'all' ? 'all time' : `last ${days} days`;
  return `${f.role === 'all' ? 'all roles' : roleLabel(f.role)} · ${range}`;
}

function liveSubtitle(p: LiveMatchPayload): Node {
  const parts = [p.map ?? 'Map not reported yet'];
  if (p.gameType) parts.push(p.gameType);
  const head = parts.join(' · ');
  // An older payload without a round clock falls back to the wall clock.
  if (!p.clock) return document.createTextNode(p.startedAt ? `${head} · ${matchClock(p.startedAt)} elapsed` : head);
  // The clock is its own span so the view's 1 s ticker can advance it without
  // a full repaint — the feed is silent for ~40 s into every round.
  return h('span', null, `${head} · `, h('span', { class: 'live-clock' }, liveClockText(p)));
}

/**
 * The match clock as the game counts it: round time only. Stopped through hero
 * select and each round change until the doors open; joined mid-match it only
 * knows the time watched.
 */
export function liveClockText(p: LiveMatchPayload, now = Date.now()): string {
  const c = p.clock;
  if (!c) return '';
  // Behind the doors the clock waits; past the fallback start (runningSince)
  // it runs even though no reveal arrived.
  const running = c.runningSince !== undefined && now >= c.runningSince;
  if (c.phase === 'hero-select' && !running) return 'hero select';
  const t = clockText(clockElapsedMs(c, now));
  if (c.phase === 'between-rounds' && !running) return `${t} · between rounds`;
  return p.joinedMidMatch ? `joined mid-match · ${t} tracked` : `${t} elapsed`;
}

function idleSubtitle(p: LiveMatchPayload | null): string {
  return p?.endedAt ? `Last match ended ${relTime(p.endedAt)}` : 'Nothing in progress';
}

/** Prepended to the live-match branch while the feed has gone quiet (S6) —
 *  the app-wide banner (shell.ts `renderGepBanner`) says the same thing on
 *  every screen, but Live is where a stalled scoreboard actually needs the
 *  context right next to it. */
function staleCard(ctx: ViewContext): HTMLElement {
  return card({ variant: 'raised' },
    h('div', { class: 'hint', style: { lineHeight: '1.5' } },
      'No data from the game for a while — the scoreboard below may be behind. ',
      inlineLink('Open Logs →', { onClick: () => ctx.navigate('logs') }),
    ),
  );
}

function idleCard(p: LiveMatchPayload | null): HTMLElement {
  return card({ variant: 'raised' }, emptyState(
    p?.endedAt
      ? 'That match is over — it’s in Matches now. This screen fills in again the moment the next one starts.'
      : 'No match in progress. Queue up and this fills in live — the scoreboard, and who on it you’ve played with before.',
    true,
  ));
}

/** How long after a match ends {@link justFinishedCard} replaces the plain idle copy (S2). */
const JUST_FINISHED_WINDOW_MS = 30 * 60_000;

/**
 * A direct link to the match that JUST ended, so alt-tabbing back doesn't land
 * on a screen that cleared everything with nowhere to go (S2). Checks the
 * review inbox first (unfiltered) since a fresh tracked game lands there,
 * then the filtered match list, then the held-pending set (a competitive
 * match GEP delivered with no win/loss), for a row timestamped at/after
 * `endedAt` minus a small grace window for clock skew between the two writes.
 */
function justFinishedCard(p: LiveMatchPayload, ctx: ViewContext): HTMLElement {
  const cutoff = p.endedAt! - 5 * 60_000;
  const found = ctx.data.reviewInbox.find((m) => m.timestamp >= cutoff)
    ?? ctx.data.matches.find((m) => m.timestamp >= cutoff);
  if (found) {
    const inInbox = ctx.data.reviewInbox.some((m) => m.matchId === found.matchId);
    return card({ variant: 'raised' },
      h('div', { class: 'review-section-label' }, 'Just finished'),
      h('div', { class: 'row', style: { padding: '2px 0' } },
        resultPill(found.result),
        h('div', { class: 'row-main' },
          h('div', { class: 'row-name' }, found.map),
          h('div', { class: 'row-meta' }, found.heroes.join(', ') || '—'),
        ),
        found.eliminations !== undefined
          ? h('span', { class: 'mono u-dim', style: { fontSize: '11px' }, title: 'Eliminations / Assists / Deaths' },
              `${found.eliminations}/${found.assists}/${found.deaths}`)
          : null,
      ),
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px' } },
        button('Open match →', { variant: 'soft', onClick: () => ctx.navigate('matchDetail', { matchId: found.matchId }) }),
        inInbox ? button('Grade it on Review →', { variant: 'soft', onClick: () => ctx.navigate('review') }) : null,
      ),
    );
  }
  // No recorded row yet — a competitive match GEP delivered with no win/loss
  // is held separately (never in history/analytics until confirmed), so it
  // never shows up in reviewInbox/matches at all.
  const pending = ctx.data.pendingMatches.find((m) => m.timestamp >= cutoff);
  if (pending) {
    return card({ variant: 'raised' },
      h('div', { class: 'review-section-label' }, 'Just finished'),
      h('div', { class: 'row', style: { padding: '2px 0' } },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-name' }, pending.map),
          h('div', { class: 'row-meta' }, pending.heroes.join(', ') || '—'),
        ),
      ),
      h('div', { class: 'hint', style: { marginTop: '4px', lineHeight: '1.5' } },
        'The game didn’t report a win or loss for this one.'),
      h('div', { style: { marginTop: '10px' } },
        button('Set result on Review →', { variant: 'soft', class: 'btn--block', onClick: () => ctx.navigate('review') }),
      ),
    );
  }
  // The refetch this match triggers hasn't landed yet, or it fell outside
  // the current filter scope — still say where it went instead of nothing.
  return card({ variant: 'raised' },
    emptyState('That match is over — it’s in Matches now.', true),
    h('div', { style: { marginTop: '10px' } },
      button('Open Matches →', { variant: 'soft', class: 'btn--block', onClick: () => ctx.navigate('matches') }),
    ),
  );
}

/**
 * The idle screen's "before you queue" briefing (S1): everything a player
 * would otherwise gather from four different screens before their next
 * game, assembled from data the dashboard snapshot already carries — no new
 * IPC. Live is filterless (`FILTERLESS_VIEWS`), so these read the unscoped
 * shape of each field rather than pretending the hidden filter bar applies.
 */
function preQueueCards(ctx: ViewContext): HTMLElement[] {
  const d = ctx.data;
  const cards: HTMLElement[] = [];

  const sensor = getGepStatus()?.sensor;
  if (d.isSample || sensor !== 'gep') {
    cards.push(card({ variant: 'raised' },
      h('div', { class: 'hint', style: { lineHeight: '1.5' } },
        d.isSample
          ? 'You’re on demo data — this screen only fills in from Overwatch’s own game feed, so sample data never produces a live match. '
          : 'Live tracking needs Overwolf’s Game Events feed and Dev Mode approval. ',
        inlineLink('What live tracking needs →', { onClick: () => ctx.navigate('faq') }),
      ),
    ));
  }

  cards.push(beforeYouQueueCard(d, ctx));
  const rc = readinessCard(ctx);
  if (rc) cards.push(rc);
  const priority = d.focusMaps.filter((f) => f.net > 0).slice(0, 3);
  if (priority.length) cards.push(priorityCard(priority, ctx));

  return cards;
}

/** This sitting, the time-of-day read, and the targets worth executing tonight. */
function beforeYouQueueCard(d: DashboardData, ctx: ViewContext): HTMLElement {
  const s = d.session;
  const active = gradableTargets(d);
  const dayPart = dayPartAt(new Date().getHours());
  const window = d.timeOfDay.find((g) => g.key === dayPart);

  return card({ variant: 'raised', title: 'Before you queue' },
    s
      ? h('div', { class: 'row', style: { padding: '2px 0', cursor: 'pointer' }, on: { click: () => ctx.navigate('matches', { day: s.date }) } },
          h('div', { class: 'row-main' },
            h('div', { class: 'row-name' }, `${s.wins}W ${s.losses}L this sitting`),
            h('div', { class: 'row-meta' }, `${net(s.wins - s.losses)} · ${s.topMaps[0]?.key ?? 'no repeats yet'}`),
          ),
          h('span', { class: 'u-dim', style: { fontSize: '11px' } }, 'Open today’s matches →'),
        )
      : h('div', { class: 'hint' }, 'No games yet today — this fills in once you’ve logged your first.'),
    h('div', { class: 'hint', style: { marginTop: '10px', lineHeight: '1.5' } },
      window && decided(window) >= 5
        ? `It’s ${dayPart.toLowerCase()} — you’re ${pct(window.winrate)} over ${decided(window)} decided ${dayPart.toLowerCase()} games.`
        : `It’s ${dayPart.toLowerCase()} — not enough ${dayPart.toLowerCase()} games yet to say how you do then.`),
    h('div', { style: { marginTop: '10px' } }, checkInPrompt(ctx)),
    stopRuleLine(ctx),
    active.length
      ? h('div', { class: 'stack', style: { gap: '6px', marginTop: '10px' } },
          h('div', { class: 'u-muted', style: { fontSize: '11px' } }, 'Focus this game'),
          ...active.slice(0, 3).map((t) => targetRow(t, ctx)),
        )
      : null,
  );
}

function targetRow(t: TargetSummary, ctx: ViewContext): HTMLElement {
  return h('div', {
    class: 'row',
    style: { padding: '2px 0', cursor: 'pointer' },
    on: { click: () => ctx.navigate('targetDetail', { targetId: t.id }) },
  },
    h('div', { class: 'row-main', style: { fontSize: '12.5px' } }, t.name),
    h('span', { class: 'mono', style: { fontSize: '12px' } }, t.attempts ? pct(t.hitRate) : 'New'),
  );
}

/** The season's net-losing maps — the same read as Overview's scatter callout,
 *  compacted to a plain card since Live has no scatter chart to sit beside. */
function priorityCard(items: DashboardData['focusMaps'], ctx: ViewContext): HTMLElement {
  return card({ variant: 'raised', title: 'Top priority' },
    h('div', { class: 'stack', style: { gap: '8px' } },
      ...items.map((m) => h('div', {
        class: 'row', style: { cursor: 'pointer' },
        on: { click: () => ctx.navigate('matches', { map: m.key }) },
      },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-name' }, m.key),
          h('div', { class: 'row-meta' }, `${games(m.games)} · ${net(m.wins - m.losses)}`),
        ),
        h('span', { class: 'mono', style: { fontSize: '13px', color: wrColor(m.winrate) } }, pct(m.winrate)),
      )),
    ),
  );
}

interface TallyRow { label: string; yours: number; theirs: number; compact: boolean; title?: string }

/**
 * The per-team tally. Deliberately NOT called a score anywhere: Overwatch's feed
 * reports no objective score, and this is a kill count. Everything here is read
 * off the roster — the game's own TAB numbers — so each side's kills line is the
 * sum of the OTHER team's D column and cannot be inflated by a destroyed turret
 * or a revive (only players have a death count). When a side never reported
 * deaths nothing is shown for them: a 0–0 would read as "nobody has been killed
 * yet", which is a different (and wrong) claim.
 */
function tallyCard(p: LiveMatchPayload, killFeedEnabled: boolean, setKillFeed: (enabled: boolean) => void): HTMLElement | null {
  // None of these rows depend on the kill feed, so with it switched off they all
  // stay: they are TAB-screen numbers the game is showing, not anything derived
  // from kill events.
  const rows: TallyRow[] = [];
  if (p.totals.deathsKnown) {
    const kills = liveTeamKills(p.totals);
    rows.push({ label: 'kills', yours: kills.yours, theirs: kills.theirs, compact: false });
  }
  if (p.totals.known) {
    rows.push({ label: 'damage', yours: p.totals.yours.damage, theirs: p.totals.theirs.damage, compact: true });
    rows.push({ label: 'healing', yours: p.totals.yours.healing, theirs: p.totals.theirs.healing, compact: true });
    const trueDmg = liveTrueDamage(p.totals);
    rows.push({
      label: 'true damage',
      yours: trueDmg.yours,
      theirs: trueDmg.theirs,
      compact: true,
      title: 'Damage dealt minus the other team’s healing — roughly how much of it wasn’t healed away. An approximation from the cumulative scoreboard totals.',
    });
  }
  // The off-state hint (S5) keeps the card alive even with zero rows, so
  // switching the setting back on has somewhere to live instead of the
  // whole card silently vanishing with no explanation.
  const offHint = !killFeedEnabled
    ? h('div', { class: 'hint', style: { marginTop: rows.length ? '10px' : '0', lineHeight: '1.5' } },
        'Kill feed is off — ',
        inlineLink('turn on', { onClick: () => setKillFeed(true) }),
        '.')
    : null;
  if (!rows.length && !offHint) return null;

  return card({ variant: 'raised' },
    rows.length
      ? h('div', {
          class: 'live-tally',
          title: 'Totals from the game’s own scoreboard. Overwatch’s event feed reports no objective score, so this is not one.',
        },
          h('div', { class: 'u-dim live-tally-head' }, 'your team'),
          h('span', null),
          h('div', { class: 'u-dim live-tally-head' }, 'enemy team'),
          ...rows.flatMap((r) => tallyRow(r)),
        )
      : null,
    offHint,
  );
}

/**
 * One `yours · label · theirs` row. Both sides keep their team colour; the side
 * that is AHEAD keeps full weight and the other is dimmed, so "who is ahead"
 * reads without adding a second colour language on top of the team one. Ahead
 * always means MORE — kills, damage and healing all point the same way.
 */
function tallyRow(r: TallyRow): Node[] {
  const text = (n: number): string => (r.compact ? fmt(n) : String(n));
  const value = (n: number, tone: string, leads: boolean): HTMLElement =>
    h('div', {
      class: 'mono live-tally-value',
      style: { color: tone, opacity: leads ? '1' : '0.5', fontWeight: leads ? '600' : '500' },
    }, text(n));
  const yoursLeads = r.yours >= r.theirs;
  const theirsLeads = r.theirs >= r.yours;
  return [
    value(r.yours, 'var(--win-text)', yoursLeads),
    h('div', { class: 'u-dim live-tally-label', title: r.title }, r.label),
    value(r.theirs, 'var(--loss-text)', theirsLeads),
  ];
}

/**
 * The players on this roster you have met before, and how those games went.
 *
 * "with" and "vs" describe THIS match's team relation — which side they are on
 * right now — while the W-L behind each is your record from the games you
 * actually shared. Both halves are shown when history has both, because "3–1
 * with them, 0–4 against them" is the interesting shape.
 */
function knownPlayersCard(
  p: LiveMatchPayload,
  records: PlayerRecord[],
  loading: boolean,
  ctx: ViewContext,
): HTMLElement {
  const body = (): Node => {
    if (!p.teamsKnown && !records.length) {
      return h('div', { class: 'hint' },
        'The game feed hasn’t reported teams for this match, so Vantage can’t tell who’s with you and who’s against you.');
    }
    if (loading && !records.length) return h('div', { class: 'hint' }, 'Checking your history…');
    if (!records.length) {
      return h('div', { class: 'hint' }, 'Nobody here you’ve played with before — or the feed hasn’t named them yet.');
    }
    const sideOf = new Map(p.roster.map((r) => [r.name, r.team]));
    const heroOf = new Map(p.roster.map((r) => [r.name, r.hero]));
    const mine = p.roster.find((r) => r.isLocal)?.team;
    const withRelation = records.map((r) => {
      const team = sideOf.get(r.name);
      // The relation is about THIS match; absent when the feed didn't say.
      const withYou = mine !== undefined && team !== undefined ? team === mine : undefined;
      return { r, withYou };
    });
    // Sorted by side (S7) — your team first, then the enemy, then anyone
    // whose side this match isn't known — instead of interleaved by encounter
    // count, which used to bury a teammate under a more-often-seen opponent.
    const mineRows = withRelation.filter((x) => x.withYou === true);
    const enemyRows = withRelation.filter((x) => x.withYou === false);
    const unknownRows = withRelation.filter((x) => x.withYou === undefined);
    const section = (title: string, rows: typeof withRelation): Node[] => rows.length
      ? [
          h('div', { class: 'review-section-label', style: { fontSize: '10px', marginTop: '10px', marginBottom: '6px' } }, title),
          ...rows.map(({ r, withYou }) => playerRow(r, withYou, heroOf.get(r.name), ctx)),
        ]
      : [];
    return h('div', { class: 'stack', style: { gap: '4px' } },
      ...section('On your team', mineRows),
      ...section('Against you', enemyRows),
      ...section('Side unknown', unknownRows),
    );
  };
  return card({ variant: 'raised' },
    h('div', { class: 'review-section-label' }, 'Players you’ve met'),
    body(),
  );
}

function playerRow(r: PlayerRecord, withYou: boolean | undefined, currentHero: string | undefined, ctx: ViewContext): HTMLElement {
  const wl = (s: { wins: number; losses: number }): string => `${s.wins}W ${s.losses}L`;
  const stats: Node[] = [];
  if (decided(r.sameTeam) > 0) {
    stats.push(pill(`with ${wl(r.sameTeam)}`, withYou === true ? 'accent' : undefined));
  }
  if (decided(r.enemyTeam) > 0) {
    stats.push(pill(`vs ${wl(r.enemyTeam)}`, withYou === false ? 'accent' : undefined));
  }
  if (!stats.length) {
    // Met, but never in a game with a decided result and a known team relation.
    stats.push(h('span', { class: 'u-dim', style: { fontSize: '11.5px' } }, 'no decided games together'));
  }
  // A player you generally LOSE against as the enemy is worth flagging (S7) —
  // "watch out for this one", not a winrate-scheme colour (this is a warning,
  // not a result), so a plain loss-toned border rather than the tinted pill above.
  const worrying = withYou === false && r.enemyTeam.losses > r.enemyTeam.wins;
  const metaBits = [`${r.encounters} shared ${r.encounters === 1 ? 'match' : 'matches'} · last ${relTime(r.lastSeen)}`];
  if (currentHero) metaBits.push(`now on ${currentHero}`);
  // "usually Widowmaker (4 of 6) · last Ashe" — the most actionable pre-match
  // fact stored history can offer, and it was already being counted for
  // nothing (S7). Omits the "· last" clause when it would just repeat topHero.
  const usualLine = r.topHero
    ? `usually ${r.topHero.hero} (${r.topHero.games} of ${r.encounters})${r.lastHero && r.lastHero !== r.topHero.hero ? ` · last ${r.lastHero}` : ''}`
    : null;
  return h('div', {
    class: 'review-row',
    style: worrying ? { borderLeft: '2px solid var(--loss-text)', paddingLeft: '6px' } : undefined,
  },
    h('span', {
      class: 'pill',
      title: withYou === undefined ? 'Team not reported this match' : withYou ? 'On your team now' : 'On the enemy team now',
      style: { minWidth: '38px', textAlign: 'center' },
    }, withYou === undefined ? '—' : withYou ? RELATION_LABEL.with.short : RELATION_LABEL.against.short),
    h('div', { class: 'row-main', style: { minWidth: '0' } },
      inlineLink(r.name, {
        style: { fontSize: '13px' },
        onClick: () => ctx.navigate('playerHistory', { playerName: r.name }),
      }),
      h('div', { class: 'u-dim', style: { fontSize: '11px', marginTop: '2px' } }, metaBits.join(' · ')),
      usualLine ? h('div', { class: 'u-dim', style: { fontSize: '11px', marginTop: '1px' } }, usualLine) : null,
    ),
    h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, ...stats),
  );
}

/** The recent kill feed — renamed from the unlabelled "Recent" (S5), with its own Hide link since the section itself is what the setting controls. */
function feedCard(p: LiveMatchPayload, setKillFeed: (enabled: boolean) => void): HTMLElement {
  return card({ variant: 'raised' },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' } },
      h('div', { class: 'review-section-label' }, 'Kill feed'),
      h('button', {
        class: 'btn btn--ghost', style: { padding: '2px 8px', fontSize: '10.5px' },
        on: { click: () => setKillFeed(false) },
      }, 'Hide'),
    ),
    h('div', { class: 'stack', style: { gap: '4px', marginTop: '4px' } },
      ...p.feed.map((k) => h('div', {
        class: 'u-dim',
        style: { fontSize: '11.5px', display: 'flex', gap: '6px', alignItems: 'baseline' },
      },
        h('span', {
          style: {
            color: k.attackerFriendly === undefined ? 'var(--text-2)'
              : k.attackerFriendly ? 'var(--win-text)' : 'var(--loss-text)',
          },
        // A distinct glyph per kind, so a destroyed turret never reads as a kill
        // at a glance any more than it counts as one.
        }, k.revive ? '✚' : k.deployable ? '⨯' : '▸'),
        h('span', null, killLine(k)),
      )),
    ),
  );
}

function killLine(k: LiveMatchPayload['feed'][number]): string {
  const who = (name?: string, hero?: string): string =>
    name && hero ? `${name} (${hero})` : name ?? hero ?? 'someone';
  if (k.revive) return `${who(k.attacker, k.attackerHero)} revived ${who(k.victim, k.victimHero)}`;
  // A destroyed deployable belongs to its owner, and reads as a possessive
  // rather than as one player killing another — because nobody died.
  if (k.deployable) {
    const owner = k.victim ? `${k.victim}’s ` : '';
    return `${who(k.attacker, k.attackerHero)} destroyed ${owner}${k.deployable.label}`;
  }
  return `${who(k.attacker, k.attackerHero)} → ${who(k.victim, k.victimHero)}`;
}
