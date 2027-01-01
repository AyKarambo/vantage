/**
 * Review — the home for the manual (◎) layer. Auto-tracking removes the "I'm
 * logging this game" moment, so finished games land here needing your read: grade
 * your active targets (Hit / Partial / Missed) and flag how it felt. The auto (⚡)
 * facts are read-only; you only add what the app can't see.
 *
 * The inbox renders from `d.reviewInbox` — always unfiltered, so narrowing the
 * global range never hides an ungraded game. Saves go through the bridge and
 * re-render locally FIRST (so the card responds instantly), then refetch:
 * `gradedThisSession` keeps the list honest across that gap.
 *
 * The refetch is not optional. A review used to be grades + flags only, which
 * nothing outside this screen derived from — so the original design deliberately
 * skipped it to keep the snapshot stable while grading a stack. A review now also
 * records ±SR, the first rank anchor on an unanchored track, and a placement
 * prediction, all of which feed `primaryRank` — the top-left rank chip. Skipping
 * the refetch left that chip showing a pre-save rank until something unrelated
 * happened to refetch (a filter change, a window re-focus, the next tracked
 * match), which is exactly the "rank is always delayed" report.
 */
import { h, render } from '../dom';
import type { MatchMental, MatchRow, PendingMatch, PlacementRunSummary, RankEntryPreview, Result, TargetGrade, TargetSummary } from '../../../src/shared/contract';
import { queueOfRole } from '../../../src/core/resolvers/role';
import { pickedQueue, QUEUE_KIND_OPTIONS, queueSessionNote, queueStickiness } from '../components/queueChoice';
import { matchInTargetScope, parseMeasuredRule } from '../../../src/core/targets';
import { classifyGameType } from '../../../src/core/matchFilter';
import { dayKey, groupByDay, type DayGroup } from '../../../src/core/analytics';
import { formatPlayedTime, games, prettyDay, relTime, roleLabel } from '../format';
import { badge, button, card, chip, emptyState, resultPill, select } from '../components/primitives';
import { targetGradeRow, mentalFlagsRow, quickGradeChip, type BoolFlagKey } from '../components/reviewControls';
import { srDeltaInput, srModeToggle, rankEntry, placementPicker, suggestedSrDelta, type SrMode } from '../components/srControls';
import { steppedFields, type SteppedFields } from '../components/pinnableFields';
import { performanceSlider } from '../components/performanceSlider';
import { focusTargetChooser, type FocusChooser } from '../components/focusTargetChooser';
import { breakChip } from '../components/breakChip';
import { sittingRecapCard } from '../components/sittingRecap';
import { partyPicker, loadPartyContext } from '../components/partyPicker';
import { toast } from '../components/toast';
import { menuButton } from '../components/menuButton';
import { openPopover } from '../components/popover';
import { inlineLink } from '../components/inlineLink';
import { store } from '../store';
import { bridge } from '../bridge';
import { registerShortcut } from '../shortcuts';
import { gradedThisSession, reviewSaveToast } from '../reviews';
import { deleteMatch } from '../matchActions';
import { maybeConfirmPlacementRank } from '../app/placementComplete';
import { maybeOfferPlacements } from '../app/placementOffer';
import { srEntryMode } from '../../../src/core/placements';
import { RECENT_REVIEW_WINDOW_MS } from '../../../src/core/dashboardData';
import { scopeBadge, scopeLabel } from './targets/shared';
import { viewHead, type ViewContext } from './view';
import { gradableTargets, practiceOn } from '../proData';

/**
 * Keyboard grading: while a grading card is open on the Review screen, H/P/M
 * grade the focused target (advancing to the next), S saves, N skips to the
 * next pending game (R2), T/X toggle the Tilt / Toxic mates flags. The hook
 * is set by the mounted card; the `when` gates keep stale hooks inert.
 */
interface KbHook {
  el: HTMLElement;
  grade: (g: TargetGrade) => void;
  save: () => void;
  skip: () => void;
  toggleFlag: (key: BoolFlagKey) => void;
  /** Practice mode (#321): toggle the n-th focus-target chip (keys 1–9). */
  toggleFocus?: (index: number) => void;
  /** Enter: the next step of the card, or save on the last one (board 04). */
  next: () => void;
}
let kbHook: KbHook | null = null;
const kbActive = (): boolean =>
  store.get().view === 'review' && kbHook !== null && kbHook.el.isConnected;

registerShortcut({ combo: 'h', description: 'Grade focused target: Hit', group: 'Review', when: kbActive, run: () => kbHook?.grade('hit') });
registerShortcut({ combo: 'p', description: 'Grade focused target: Partial', group: 'Review', when: kbActive, run: () => kbHook?.grade('partial') });
registerShortcut({ combo: 'm', description: 'Grade focused target: Missed', group: 'Review', when: kbActive, run: () => kbHook?.grade('missed') });
registerShortcut({ combo: 's', description: 'Save the open review & advance', group: 'Review', when: kbActive, run: () => kbHook?.save() });
registerShortcut({ combo: 'n', description: 'Skip — leave for later, open the next game', group: 'Review', when: kbActive, run: () => kbHook?.skip() });
registerShortcut({
  combo: 'enter', description: 'Next step of the open review (saves on the last)', group: 'Review',
  // A focused button already answers Enter itself.
  when: () => kbActive() && !(document.activeElement instanceof HTMLButtonElement),
  run: () => kbHook?.next(),
});
registerShortcut({ combo: 't', description: 'Toggle Tilt on the open game', group: 'Review', when: kbActive, run: () => kbHook?.toggleFlag('tilt') });
registerShortcut({ combo: 'x', description: 'Toggle Toxic mates on the open game', group: 'Review', when: kbActive, run: () => kbHook?.toggleFlag('toxicMates') });
// Practice mode (#321): 1–9 pick which target you worked on this game.
for (let i = 1; i <= 9; i++) {
  registerShortcut({
    combo: String(i),
    description: 'Practice mode: toggle focus target 1–9',
    // One cheatsheet row stands for all nine digits.
    hidden: i !== 1,
    group: 'Review',
    when: () => kbActive() && kbHook?.toggleFocus !== undefined,
    run: () => kbHook?.toggleFocus?.(i - 1),
  });
}

export function review(ctx: ViewContext): HTMLElement {
  const d = ctx.data;
  // A deep link (R4) — Matches' "Grade on Review" row action, or the match
  // detail head's own version — opens straight to that match's card instead
  // of the newest pending one. Only armed when the param actually CHANGED
  // since the last render: an internal store.rerender() while already on
  // this view (grading, skipping) must not keep re-forcing the same match
  // open every time.
  if (ctx.params.matchId && ctx.params.matchId !== lastParamMatchId) forceOpenMatchId = ctx.params.matchId;
  lastParamMatchId = ctx.params.matchId;

  const active = gradableTargets(d);
  const allPending = d.reviewInbox.filter((m) => !gradedThisSession.has(m.matchId));
  // This week first (UX board 04): games older than the badge's 7-day window
  // wait behind one row instead of making the inbox look endless. A deep link
  // to an older match, or nothing newer left, shows them anyway.
  const cutoff = Date.now() - RECENT_REVIEW_WINDOW_MS;
  const recent = allPending.filter((m) => m.timestamp >= cutoff);
  const older = allPending.filter((m) => m.timestamp < cutoff);
  const wantsOlder = (ctx.params.matchId && older.some((m) => m.matchId === ctx.params.matchId))
    || (forceOpenMatchId != null && older.some((m) => m.matchId === forceOpenMatchId));
  if (wantsOlder || !recent.length) showOlder = true;
  const pending = showOlder ? allPending : recent;
  // The subtitle states the TRUE, uncapped backlog (R1) — `pending.length` is
  // capped at reviewInbox's 150 rows, which would silently understate a
  // deeper backlog. `d.pendingReviews` isn't itself session-adjusted, so the
  // same graded-this-session correction `pending` already applied is redone
  // against it here.
  const totalPending = Math.max(0, d.pendingReviews - (d.reviewInbox.length - allPending.length));
  const recentPending = Math.max(0, d.pendingReviewsRecent - (d.reviewInbox.length - allPending.length));
  // No-outcome matches held for manual completion — filtered by the session set
  // so a just-resolved row disappears immediately, before the refetch lands.
  const needsResult = (d.pendingMatches ?? []).filter((m) => !resolvedThisSession.has(m.matchId));

  const head = viewHead('Review', subtitle(recentPending, totalPending, needsResult.length, d.isSample),
    pending.length ? noReadAction(ctx) : undefined);
  const needsResultSection = needsResult.length ? needsResultCard(needsResult) : null;
  // Grading a demo game is practice only — nothing is actually saved (F3) — so
  // say so up front instead of letting the "Review saved" toast be the first
  // place a returning player learns that.
  const demoNotice = d.isSample ? demoNoticeCard() : null;
  // The queue remembered for this session (6v6 RQ / Open Queue …), with a way to forget it.
  const queueNote = d.queueSession ? queueSessionNote(d.queueSession) : null;
  // The sitting recap (#321): practice mode only, and only once you've just
  // finished reading that sitting here — not an old sitting on every visit.
  const recap = practiceOn(d) && d.practice.recap
    && d.practice.recap.matchIds.some((id) => gradedThisSession.has(id))
    && !dismissedRecaps.has(d.practice.recap.startedAt)
    ? sittingRecapCard(d.practice.recap, () => { dismissedRecaps.add(d.practice.recap!.startedAt); store.rerender(); })
    : null;

  if (!pending.length) {
    return h('div', { class: 'view view--narrow' },
      head,
      demoNotice,
      queueNote,
      recap,
      d.pro.full ? activeStrip(active) : null,
      needsResultSection,
      card({ variant: 'raised' }, emptyState('All caught up — every tracked game has your read. 🎯', true)),
    );
  }

  // A sibling-aware chain (R2): each item's Skip opens the next pending one
  // and scrolls to it — plain "collapse and hope the player finds the next
  // row" was the opposite of a triage flow. The chain runs across day
  // boundaries (R3) even though the rows below render grouped by day; a
  // cross-day Skip (or a deep link's matchId, R4) sets `forceOpenMatchId`
  // before forcing this render. When it names a match actually in the
  // inbox, it's the ONLY card that should start open — falling through to
  // "also open pending[0]" would leave two cards open after a Skip that
  // landed anywhere but the top of the list. An invalid/stale id (the match
  // got graded elsewhere first) falls back to the ordinary default instead
  // of opening nothing at all.
  const validForceOpen = forceOpenMatchId != null && pending.some((m) => m.matchId === forceOpenMatchId);
  // An entry the player already touched is carried over as it stands, so a
  // refresh can't undo a click they just made (see {@link liveItems}).
  const focusedHook = kbHook;
  const carried = pending.map((m) => {
    const live = liveItems.get(m.matchId);
    return live?.touched() && live.host.isConnected && live.inputs === itemInputs(ctx, m, active)
      && !(validForceOpen && m.matchId === forceOpenMatchId)
      ? live : null;
  });
  const anyOpen = validForceOpen || carried.some((it) => it?.isOpen());
  const items = pending.map((m, i) => {
    const forced = validForceOpen && m.matchId === forceOpenMatchId;
    return carried[i] ?? item(ctx, m, active, forced || (!anyOpen && i === 0), d.placements, forced);
  });
  if (!anyOpen) carried[0]?.open();
  liveItems.clear();
  for (const it of items) liveItems.set(it.matchId, it);
  // Building fresh cards moved the keyboard to the last one built; give it back
  // to the card that had it, or to one that is actually open.
  const hooks = items.flatMap((it) => it.hook() ?? []);
  kbHook = hooks.find((k) => k === focusedHook) ?? hooks[hooks.length - 1] ?? null;
  for (let i = 0; i < items.length; i++) items[i].next = items[i + 1] ?? null;
  const itemByMatchId = new Map(pending.map((m, i) => [m.matchId, items[i]]));

  // Day groups (R3): the newest day is always expanded (it holds the default
  // pre-opened card); older ones start collapsed so a deep backlog isn't one
  // giant flat scroll, and stay open once the player opens them —
  // `expandedDays` survives a re-render the same way `gradedThisSession` does.
  const dayGroups = groupByDay(pending);
  if (dayGroups[0]) expandedDays.add(dayGroups[0].key);
  // A forced-open match (skip or deep link) needs its OWN day expanded too —
  // it's very possibly not the newest one.
  if (validForceOpen) expandedDays.add(itemByMatchId.get(forceOpenMatchId!)!.dayKey);
  forceOpenMatchId = null;

  return h('div', { class: 'view view--narrow' },
    head,
    demoNotice,
    queueNote,
    recap,
    d.pro.full ? activeStrip(active) : null,
    needsResultSection,
    h('div', { class: 'stack', style: { gap: '10px' } },
      ...dayGroups.flatMap((g) => daySection(g, itemByMatchId)),
      !showOlder && older.length ? olderRow(older.length) : null),
  );
}

/** Whether the games older than a week are on screen — survives re-renders like {@link expandedDays}. */
let showOlder = false;

/** The one row standing in for every game older than a week. */
function olderRow(n: number): HTMLElement {
  return h('button', {
    class: 'review-older',
    on: { click: () => { showOlder = true; store.rerender(); } },
  },
    h('span', null, `${games(n)} from more than a week ago`),
    h('span', { class: 'u-dim' }, 'they don’t count toward today · Show them →'),
  );
}

/** A button with its keyboard key shown on it, instead of in a line of prose. */
function withKey(btn: HTMLElement, key: string): HTMLElement {
  btn.append(h('span', { class: 'kbd kbd--inline' }, key));
  return btn;
}

/** The Review head subtitle — a live session counter once grading has started, else the plain backlog count. */
function subtitle(recentCount: number, gradeCount: number, needsResultCount: number, isSample: boolean): string {
  const parts: string[] = [];
  if (needsResultCount) parts.push(`${needsResultCount} match${needsResultCount === 1 ? '' : 'es'} to confirm or dismiss`);
  // Session progress (R3): once something's been graded this session, "3 of
  // 12 need your read" says less than "9 of 12 graded this session" — same
  // backlog, but framed as progress instead of a shrinking-but-still-there count.
  const gradedThisSessionCount = gradedThisSession.size;
  if (gradedThisSessionCount) {
    parts.push(`${gradedThisSessionCount} of ${gradeCount + gradedThisSessionCount} graded this session`);
  } else if (recentCount) {
    // This week's games (UX board 04) — "1 new game", not the lifetime backlog.
    // "demo" (F3) because grading them here never actually saves.
    parts.push(`${recentCount} new ${isSample ? 'demo ' : ''}game${recentCount === 1 ? '' : 's'} to review`);
  } else if (gradeCount) {
    parts.push(`${gradeCount} older ${isSample ? 'demo ' : ''}game${gradeCount === 1 ? '' : 's'} left to review`);
  }
  return parts.length
    ? `${parts.join(' · ')} — grade your targets and flag how it felt`
    : 'Grade your targets and flag how it felt on the games you play';
}

/** The demo-mode notice (F3) atop the Review inbox — grading here is a sandbox: nothing is saved, so nothing should look like a real backlog closing. */
function demoNoticeCard(): HTMLElement {
  return card({ variant: 'raised', class: 'review-demo-notice' },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
      h('span', { class: 'u-muted', style: { fontSize: 'var(--fs-display)' } }, '◌'),
      h('div', null,
        h('div', { style: { fontWeight: '600' } }, "These are demo games — grading here is practice only"),
        h('div', { class: 'hint' }, "Nothing you grade or edit here is saved. Log or track a real game to start your own inbox."),
      ),
    ),
  );
}

/**
 * Matches resolved in this session, so their row hides on the local re-render
 * before the pending-store refetch arrives (mirrors {@link gradedThisSession}).
 */
const resolvedThisSession = new Set<string>();

/** Sitting recaps (#321) dismissed this session, keyed by the sitting's start — survives re-renders like {@link resolvedThisSession}. */
const dismissedRecaps = new Set<number>();

/**
 * Day-group keys (R3) the player has expanded — every `review()` call
 * rebuilds the inbox from scratch (same as `gradedThisSession`/
 * `resolvedThisSession`), so without this a day opened to grade one game
 * would collapse again the instant anything elsewhere triggers a re-render.
 * The newest day is always added back in on each render, so it never has to
 * be seeded here.
 */
const expandedDays = new Set<string>();

/**
 * "Needs review" — played matches GEP didn't confirm as clean trackable games:
 * no win/loss, an unknown/missing game_type (e.g. after an account swap), or
 * both. Rather than silently drop a possibly-real match, Vantage holds it here
 * for the user to curate. Sits ABOVE the grading inbox (rendered even when the
 * inbox is empty). Setting a result runs the held match back through the normal
 * history pipeline; dismissing drops it without ever logging it.
 */
function needsResultCard(items: PendingMatch[]): HTMLElement {
  return card({ variant: 'raised', class: 'review-needs-result' },
    h('div', { class: 'review-section-label' },
      `Needs review — ${items.length} ${items.length === 1 ? 'match' : 'matches'} GEP didn’t confirm`),
    h('div', { class: 'hint', style: { marginTop: '-6px', marginBottom: '4px' } },
      'Set a result to track it, or dismiss if it wasn’t a real match.'),
    h('div', { class: 'stack', style: { gap: '10px', marginTop: '10px' } }, ...items.map(needsResultRow)),
  );
}

/** GEP's own outcome vocabulary, for the "GEP: …" reported-result hint chip. */
const GEP_RESULT_LABEL: Record<Result, string> = { Win: 'Victory', Loss: 'Defeat', Draw: 'Draw' };

/**
 * One "Needs review" row: the auto badge, the match facts, an optional
 * GEP-reported-result hint, the W/L/D confirm buttons (the reported result
 * pre-highlighted for a one-click confirm), and a subtle Dismiss action.
 */
function needsResultRow(m: PendingMatch): HTMLElement {
  const options: Result[] = ['Win', 'Loss', 'Draw'];
  const actions: HTMLButtonElement[] = [];
  const disableAll = (): void => { for (const b of actions) b.disabled = true; };
  // GEP didn't report the queue: ask for it (preset to Vantage's guess), and
  // offer to keep it for the session — the next match very likely lacks it too.
  // A scrim needs no queue: it's saved off the ladder whatever the lobby was.
  const askQueue = !m.queueKnown && !m.scrim;
  let kind = queueOfRole(m.role) === 'open' ? 'open' : 'role';
  const queuePick = askQueue ? select(QUEUE_KIND_OPTIONS, kind, (v) => { kind = v; }) : null;
  const remember = askQueue ? queueStickiness('sitting') : null;
  const buttons = options.map((result) =>
    button(result, {
      // Pre-highlight the result GEP actually reported (when it did) so a match
      // that HAS a result is one click to confirm.
      variant: m.reportedResult === result ? 'soft' : 'default',
      onClick: () => {
        disableAll();
        const picked = queuePick ? pickedQueue(kind, m.sixVSix) : undefined;
        const saveQueue = picked && remember?.sitting() ? bridge.setQueueSession(picked) : Promise.resolve();
        void saveQueue.then(() => bridge.resolvePendingMatch(m.matchId, result, picked)).then(() => {
          resolvedThisSession.add(m.matchId);
          toast(`${m.scrim ? 'Saved as scrim' : 'Result set'} — ${m.map} · ${result}`);
          store.rerender();
          void store.refresh();
        });
      },
    }));
  const dismiss = button(m.scrim ? 'Not a scrim' : 'Not a real match', {
    variant: 'ghost',
    class: 'review-dismiss',
    title: 'Discard this match — it won’t be tracked',
    onClick: () => {
      disableAll();
      void bridge.dismissPendingMatch(m.matchId).then(() => {
        // Reuse the resolved-this-session set so the row hides immediately,
        // before the pending-store refetch lands.
        resolvedThisSession.add(m.matchId);
        toast(`Dismissed — ${m.map}`);
        store.rerender();
        void store.refresh();
      });
    },
  });
  actions.push(...buttons, dismiss);
  return h('div', { class: 'review-row' },
    h('span', { class: 'review-auto', title: 'auto-detected — GEP didn’t confirm a result' }, '⚡'),
    h('div', { class: 'row-main', style: { minWidth: '0' } },
      h('div', { style: { fontSize: 'var(--fs-body)' } }, m.map),
      h('div', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', marginTop: '2px' } },
        `${m.heroes[0] ?? '—'} · ${roleLabel(m.role)} · ${relTime(m.timestamp)}`),
      queuePick
        ? h('div', {
            style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginTop: '8px' },
            title: 'The game didn’t report the queue',
          }, queuePick, remember?.el)
        : null,
    ),
    m.scrim
      ? h('span', {
          class: 'pill is-accent',
          title: 'A custom game with a full lobby on a competitive map. Saved scrims never count toward rank, readiness or tilt.',
          style: { whiteSpace: 'nowrap' },
        }, 'Save as scrim?')
      : null,
    m.reportedResult
      ? h('span', { class: 'pill is-accent', title: 'the result GEP reported', style: { whiteSpace: 'nowrap' } },
          `GEP: ${GEP_RESULT_LABEL[m.reportedResult]}`)
      : null,
    h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, ...buttons, dismiss),
  );
}

/** Age-cutoff choices for {@link noReadAction} — `minAgeDays: 0` means every pending row. */
const NO_READ_AGES: Array<{ label: string; minAgeDays: number }> = [
  { label: 'Older than 1 day', minAgeDays: 1 },
  { label: 'Older than 7 days', minAgeDays: 7 },
  { label: 'All of them', minAgeDays: 0 },
];

/**
 * "Mark older games as no-read" (R1) — the bulk exit from a backlog that
 * would otherwise only shrink one card at a time. The IPC contract and its
 * channel wiring shipped ahead of this button; this is what finally calls it.
 */
function noReadAction(ctx: ViewContext): HTMLElement {
  const btn = button('Skip older games', {
    variant: 'ghost',
    title: 'Bulk-clear old tracked games from this inbox without grading them',
    onClick: () => openNoReadPopover(btn, ctx),
  });
  return btn;
}

function openNoReadPopover(anchor: HTMLElement, ctx: ViewContext): void {
  let minAgeDays = NO_READ_AGES[0].minAgeDays;
  let count: number | null = null;
  let requestId = 0;

  const refreshCount = (repaint: () => void): void => {
    const id = ++requestId;
    count = null;
    repaint();
    void bridge.previewPendingReviewIgnore({ filters: ctx.data.filters, minAgeDays }).then((r) => {
      if (id !== requestId) return; // a newer age selection has since been chosen
      count = r.count;
      repaint();
    });
  };

  openPopover(anchor, (close) => {
    const body = h('div', { class: 'stack', style: { gap: '10px', minWidth: '220px' } });
    const paint = (): void => {
      render(body,
        h('div', { class: 'u-muted', style: { fontSize: 'var(--fs-caption)' } }, 'Skip reviewing older games'),
        h('div', { class: 'stack', style: { gap: '4px' } },
          ...NO_READ_AGES.map((a) => chip(a.label, a.minAgeDays === minAgeDays, () => {
            minAgeDays = a.minAgeDays;
            refreshCount(paint);
          }))),
        h('div', { class: 'hint' },
          count === null ? 'Counting…' : `This will clear ${count} game${count === 1 ? '' : 's'} from your inbox.`),
        button('Skip these games', {
          variant: 'danger',
          disabled: count === null || count === 0,
          title: count === 0 ? 'No games that old in your inbox' : undefined,
          onClick: () => {
            close();
            void applyNoRead(ctx, minAgeDays);
          },
        }),
      );
    };
    refreshCount(paint);
    paint();
    return body;
  });
}

/** The actual bulk write + refetch + Undo toast, once the popover confirms. */
async function applyNoRead(ctx: ViewContext, minAgeDays: number): Promise<void> {
  let matchIds: string[];
  try {
    ({ matchIds } = await bridge.ignorePendingReviews({ filters: ctx.data.filters, minAgeDays }));
  } catch (err) {
    toast(`Couldn't clear those games — ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  await store.refresh();
  if (!matchIds.length) {
    toast('Nothing to clear — those games were already graded or gone.');
    return;
  }
  toast(
    `Skipped ${games(matchIds.length)} — they stay in your history.`,
    {
      ttl: 12_000,
      action: {
        label: 'Undo',
        run: () => {
          void bridge.clearReviews(matchIds).then(() => store.refresh());
        },
      },
    },
  );
}

/** Where the targets come from — a reminder that they're set on the Targets page. */
function activeStrip(active: TargetSummary[]): HTMLElement {
  return h('div', { class: 'review-active' },
    h('span', { class: 'u-muted', style: { fontSize: 'var(--fs-caption)' } }, 'Active targets'),
    ...(active.length
      // Measured (⚡) targets grade themselves from stats — this strip is the
      // one place a player sees every active target at a glance, so it should
      // say the same thing the cards below it do (R4): a self-rated target is
      // something YOU do, a measured one is something the app already knows.
      ? active.map((t) => badge(t.name, t.mode === 'measured' ? 'auto' : 'manual'))
      : [h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, 'none yet — add some on the Targets page')]),
  );
}

/** One day group's rendered rows (R3): its header, plus its items' hosts when the day is expanded. */
function daySection(g: DayGroup<MatchRow>, itemByMatchId: Map<string, ReviewItem>): Node[] {
  const open = expandedDays.has(g.key);
  return [
    reviewDayHeader(g, open),
    ...(open ? g.items.map((m) => itemByMatchId.get(m.matchId)!.host) : []),
  ];
}

/** A day header (R3): record + game count, a click anywhere to expand/collapse, and "Skip this day" in its menu. */
function reviewDayHeader(g: DayGroup<MatchRow>, open: boolean): HTMLElement {
  const noRead = menuButton('Day actions', [{
    label: 'Skip this day',
    title: `Clear all ${g.items.length} of ${prettyDay(g.label)}'s games from the inbox without grading them`,
    run: () => void markDayNoRead(g),
  }]);
  const header = h('div', { class: 'day-header review-day-header' },
    h('span', { class: 'review-day-chevron' }, open ? '▾' : '▸'),
    h('span', { class: 'day-header-label' }, prettyDay(g.label)),
    h('span', { class: 'num u-muted', style: { fontSize: 'var(--fs-caption)' } }, `${g.items.length} game${g.items.length === 1 ? '' : 's'}`),
    h('span', { class: 'num u-dim', style: { fontSize: 'var(--fs-caption)' } }, `${g.wins}-${g.losses}`),
    h('span', { style: { marginLeft: 'auto' } }, noRead),
  );
  header.addEventListener('click', () => {
    if (open) expandedDays.delete(g.key); else expandedDays.add(g.key);
    store.rerender();
  });
  return header;
}

/**
 * "Mark this day as no-read" (R3) — the row-level bulk-clear scoped to one
 * already-visible day's matchIds, so no popover/preview is needed (the
 * header already states the count). Reuses `importReviews`, an existing
 * bulk-review write, to save an empty review on each — same "leaves the
 * inbox without being counted as graded" convention as {@link applyNoRead}.
 */
async function markDayNoRead(g: DayGroup<MatchRow>): Promise<void> {
  const matchIds = g.items.map((m) => m.matchId);
  try {
    await bridge.importReviews(matchIds.map((matchId) => ({ matchId, grades: {}, flags: {} })));
  } catch (err) {
    toast(`Couldn't clear those games — ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  await store.refresh();
  toast(
    `Skipped ${games(matchIds.length)} — ${prettyDay(g.label)}`,
    {
      ttl: 12_000,
      action: {
        label: 'Undo',
        run: () => { void bridge.clearReviews(matchIds).then(() => store.refresh()); },
      },
    },
  );
}

/** An inbox entry's controller — its host node plus the sibling {@link item} Skip opens next (R2), and the day group (R3) Skip has to expand if it lands on a collapsed one. */
interface ReviewItem {
  host: HTMLElement;
  next: ReviewItem | null;
  open: () => void;
  isOpen: () => boolean;
  /** The player clicked, typed or graded something in here — a re-render must keep it. */
  touched: () => boolean;
  /** The keyboard hook of its card while open. */
  hook: () => KbHook | null;
  /** The {@link itemInputs} it was built from. */
  inputs: string;
  matchId: string;
  dayKey: string;
}

/**
 * The entries on screen. Every new snapshot re-renders this view — on window
 * focus, and right after each save — and rebuilding a half-filled card threw
 * its picks away: the "have to click a target twice" bug. So `review()` puts a
 * touched entry's own nodes back instead. Leaving the screen still discards it
 * (its host is no longer connected).
 */
const liveItems = new Map<string, ReviewItem>();

/**
 * What an entry's controls are built from; if it changes, the entry is rebuilt
 * even when touched. Leaves out what moves by itself while grading: the targets'
 * running stats and the suggested focus.
 */
function itemInputs(ctx: ViewContext, m: MatchRow, active: TargetSummary[]): string {
  const { suggestedFocus: _focus, suggestedNothing: _nothing, ...facts } = m;
  const run = ctx.data.placements.find((p) => p.account === m.account && p.role === m.role && !p.completed);
  return JSON.stringify([
    facts, practiceOn(ctx.data), ctx.data.pro.full, srEntryMode(run, m.matchId),
    active.map((t) => [t.id, t.name, t.rule, t.mode, t.roleScope, t.heroScope, t.mapScope]),
  ]);
}

/**
 * Set by a cross-day Skip (R3) or a fresh deep-link matchId param (R4) just
 * before/during a render that should force that one card open, so the fresh
 * {@link item} call for that match starts open and scrolls itself into view
 * once mounted — a same-day Skip doesn't need this at all, since its target
 * host is already in the tree and can be flipped open in place.
 */
let forceOpenMatchId: string | null = null;

/** The `matchId` param `review()` saw on its last call — lets a deep link (R4) tell a fresh navigation apart from an internal re-render while already on this view. */
let lastParamMatchId: string | undefined;

/** In-scope, self-rated (hand-graded) targets for a match — measured targets auto-grade and never appear here. Shared by the collapsed quick-grade row and the expanded card so they can't disagree on which targets a game needs. */
function selfTargetsFor(m: MatchRow, active: TargetSummary[]): TargetSummary[] {
  return active.filter((t) => t.mode !== 'measured' && matchInTargetScope(m, t));
}

/**
 * The minimal save behind a collapsed row's quick-grade chips (R2): just the
 * self-rated grades and whatever flags were toggled — SR, performance and
 * placement/rank handling stay behind the full card ("Grade"), which is
 * where a player who needs them already goes. Same toast+Undo as the full
 * save, but no placement-confirm/offer follow-up: quick-grade never touches
 * rank data, so there is nothing new for either of those to react to.
 */
function quickSave(
  m: MatchRow, grades: Record<string, TargetGrade>, flags: MatchMental, onDone: () => void, focusTargetIds?: string[],
): void {
  void bridge.saveReview({ matchId: m.matchId, grades, flags, ...(focusTargetIds ? { focusTargetIds } : {}) }).then(({ saved }) => {
    if (saved) gradedThisSession.add(m.matchId);
    onDone();
    reviewSaveToast(saved, m.map, () => void bridge.clearReview(m.matchId).then(() => {
      gradedThisSession.delete(m.matchId);
      store.rerender();
      void store.refresh();
    }));
  });
}

/** One inbox entry: a collapsed row (with inline quick-grade) that expands into the full grading card. */
function item(
  ctx: ViewContext,
  m: MatchRow,
  active: TargetSummary[],
  startOpen: boolean,
  placements: PlacementRunSummary[],
  scrollOnMount = false,
): ReviewItem {
  const host = h('div');
  let open = startOpen;
  let touched = false;
  let hook: KbHook | null = null;
  const touch = (): void => { touched = true; };
  // Capture: some chips stop their click from bubbling.
  for (const type of ['click', 'input']) host.addEventListener(type, touch, true);
  // The SR fields step on the wheel; a wheel that only scrolls the page is no edit.
  host.addEventListener('wheel', (e) => { if (e.defaultPrevented) touch(); }, { passive: true });
  const controller: ReviewItem = {
    host, next: null, open: () => { touch(); open = true; draw(); },
    isOpen: () => open, touched: () => touched, hook: () => hook, inputs: itemInputs(ctx, m, active),
    matchId: m.matchId, dayKey: dayKey(m.timestamp),
  };
  const skipToNext = (): void => {
    touch();
    open = false;
    draw();
    // Open the next pending sibling and bring it into view — Skip used to
    // only collapse the current card, leaving the player to scroll down and
    // click "Grade" themselves; "Skip" still means "later", not "graded"
    // (the game stays in the inbox either way).
    if (!controller.next) return;
    if (expandedDays.has(controller.next.dayKey)) {
      // The next game's day is already open, so its host is already mounted
      // — flip it open in place, same as before R3.
      controller.next.open();
      controller.next.host.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      // Its day is still collapsed (R3): that host was never mounted, so a
      // local .open() would render into thin air. Expand the day and force a
      // full re-render instead — `forceOpenMatchId` (read at the top of
      // `review()`) makes the fresh item() call for that match start open
      // and scroll itself into view once actually in the document.
      expandedDays.add(controller.next.dayKey);
      forceOpenMatchId = controller.next.matchId;
      store.rerender();
    }
  };
  // The full card's own "saved" refresh — reused by the collapsed row's
  // quick-grade path too, since a quick-graded game must leave the inbox the
  // same way a fully-graded one does, not just sit there re-collapsed.
  const onSaved = (): void => { liveItems.delete(m.matchId); store.rerender(); void store.refresh(); };
  const draw = (): void => {
    render(host, open
      ? expanded(ctx, m, active, onSaved, skipToNext, placements, touch)
      : collapsed(ctx, m, active, () => { open = true; draw(); }, onSaved));
    hook = open ? kbHook : null;
  };
  draw();
  // Deferred: `host` isn't attached to the document yet at this point —
  // `review()` is still assembling its returned tree, and the top-level
  // render that inserts it hasn't run. A rAF fires after that render lands.
  if (scrollOnMount) requestAnimationFrame(() => host.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  return controller;
}

function collapsed(ctx: ViewContext, m: MatchRow, active: TargetSummary[], onOpen: () => void, onGraded: () => void): HTMLElement {
  const inScope = selfTargetsFor(m, active);
  // Practice mode (#321): the row's quick-grade chips cover only the targets
  // pre-selected as this game's focus — grading every active target would
  // count the parked ones as attempts. With no pre-selection, the choice
  // belongs to the full card ("Grade").
  const practice = practiceOn(ctx.data);
  const selfTargets = practice ? inScope.filter((t) => m.suggestedFocus?.includes(t.id)) : inScope;
  const grades: Record<string, TargetGrade> = {};
  const flags: MatchMental = {};
  let saved = false;
  // Fires once every in-scope self-rated target has a grade (R2) — with zero
  // active self-rated targets, toggling Tilt alone is the only interaction
  // there is, so that becomes the trigger instead.
  const maybeSave = (): void => {
    if (saved) return;
    if (practice && inScope.length && !selfTargets.length) return;
    if (selfTargets.length ? Object.keys(grades).length < selfTargets.length : !flags.tilt) return;
    saved = true;
    quickSave(m, grades, flags, onGraded, practice && selfTargets.length ? selfTargets.map((t) => t.id) : undefined);
  };
  // Practice mode with targets in scope but none pre-selected: the focus
  // choice belongs to the full card, so the row offers only "Grade" — a lone
  // Tilt chip here could never save.
  const grid = practice && inScope.length && !selfTargets.length
    ? null
    : selfTargets.length
      ? h('div', { class: 'review-quick-grade' },
          ...selfTargets.map((t) => quickGradeChip(t, (g) => { grades[t.id] = g; maybeSave(); })),
          tiltToggle(flags, maybeSave),
        )
      : h('div', { class: 'review-quick-grade' }, tiltToggle(flags, maybeSave));
  return h('div', { class: 'review-row' },
    h('span', { class: 'review-auto', title: 'auto-detected' }, '⚡'),
    resultPill(m.result),
    h('div', { class: 'row-main', style: { minWidth: '0' } },
      h('div', { style: { fontSize: 'var(--fs-body)' } }, m.map),
      h('div', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)', marginTop: '2px' } },
        `${m.heroes[0] ?? '—'} · ${roleLabel(m.role)} · ${relTime(m.timestamp)} · ${m.account}`),
    ),
    grid,
    button('Grade', { onClick: onOpen }),
  );
}

/** The collapsed row's Tilt toggle (R2) — a plain chip, same visual language as {@link import('../components/reviewControls').mentalFlagChips}'s. */
function tiltToggle(flags: MatchMental, onToggle: () => void): HTMLElement {
  const btn = h('button', { class: 'chip', title: 'Flag this game as tilted' }, 'Tilt');
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    flags.tilt = !flags.tilt;
    btn.classList.toggle('is-on', Boolean(flags.tilt));
    onToggle();
  });
  return btn;
}

function expanded(
  ctx: ViewContext,
  m: MatchRow,
  active: TargetSummary[],
  onSaved: () => void,
  onSkip: () => void,
  placements: PlacementRunSummary[],
  onKeyEdit: () => void,
): HTMLElement {
  const grades: Record<string, TargetGrade> = {};
  const flags: MatchMental = {};
  // Seed from any already-stored rating (mirrors the match-detail editor) so an
  // imported / previously-rated game shows its value here instead of "Not rated".
  let performance: number | undefined = m.performance;
  // Manual SR % — only offered for competitive games (GEP can't report it). Seeds
  // from any stored delta, else a suggested ±25 (Win/Loss) the player fine-tunes
  // with the wheel; blank clears it.
  const isComp = classifyGameType(m.gameType) === 'competitive';
  let srText = m.srDelta != null
    ? String(m.srDelta)
    : (isComp && m.result !== 'Draw' ? suggestedSrDelta(m.result) : '');
  // Review offers the same Change / Set-current choice as the log card and the
  // match editor — the three surfaces are meant to be interchangeable, which is
  // why srControls exists. Set-current is an input aid: rankEntry translates the
  // picked rank into the ±% and this card submits that, like any other review.
  let srMode: SrMode = 'change';
  let rankPreview: RankEntryPreview | undefined;
  let rankTier = 'Gold';
  let rankDivision = 3;
  let rankPct = '';
  // A COUNTED placement match pre-empts SR entry entirely, exactly as in the log
  // card and the match editor: Overwatch shows no ±% and no rank protection
  // during placements, only a predicted rank after each match.
  //
  // Per MATCH, not per run: this is the auto-tracked (GEP) path, so the inbox
  // routinely holds matches from before the run reached its target alongside
  // ones from after. Match four stays a placement match forever; match eleven
  // never was one, and is the player's only chance to record the ±% the game
  // showed for it — nothing else in the app can capture it later.
  const run = isComp
    ? placements.find((p) => p.account === m.account && p.role === m.role && !p.completed)
    : undefined;
  const mode = srEntryMode(run, m.matchId);
  let predTier = run?.latestPrediction?.tier ?? 'Gold';
  let predDivision = run?.latestPrediction?.division ?? 3;

  // Seed both pickers from the track's currently recorded rank instead of a
  // blanket Gold 3 — mirrors log-match's predictionFor/seedAnchorFromRanks. An
  // open run's own latest prediction still wins for the placement picker. Fetched
  // (not read off ctx.data, a frozen snapshot) and applied only until the player
  // touches a picker, so a late reply never overwrites their choice.
  let rankTouched = false;
  if (isComp) {
    void bridge.getRanks().then((ranks) => {
      const cur = ranks.find((x) => x.account === m.account && x.role === m.role);
      if (!cur || rankTouched) return;
      rankTier = cur.tier;
      rankDivision = cur.division;
      if (!run?.latestPrediction) { predTier = cur.tier; predDivision = cur.division; }
      paintSr();
    });
  }

  // Self-rated targets are hand-graded here; measured targets are auto-graded
  // from stats and shown read-only (keyboard grading cycles the self-rated only).
  // Self-rated targets hide outright when the match is out of scope; measured
  // targets stay visible with their read-only "no stat this match" row.
  const selfTargets = active.filter((t) => t.mode !== 'measured' && matchInTargetScope(m, t));
  const measuredTargets = active.filter((t) => t.mode === 'measured');
  // Practice mode (#321): "What did you work on this game?" replaces the
  // grade-every-active-target list — only the chosen targets get a row.
  const practice = practiceOn(ctx.data);
  let onRowsChanged = (): void => {};
  const chooser: FocusChooser | null = practice && selfTargets.length
    ? focusTargetChooser({
        targets: selfTargets,
        initial: m.suggestedFocus ?? [],
        initialNothing: m.suggestedNothing,
        grades,
        stickiness: ctx.data.coachingSettings.focusStickiness,
        onStickiness: (focusStickiness) => {
          ctx.data.coachingSettings.focusStickiness = focusStickiness;
          void bridge.setCoaching({ ...ctx.data.coachingSettings, focusStickiness });
        },
        onRowsChanged: () => onRowsChanged(),
        scopeBadge,
      })
    : null;
  const rows = chooser ? [] : selfTargets.map((t) => targetGradeRow(t, undefined, (g) => { grades[t.id] = g; }, scopeBadge(t)));
  const gradeRows = (): Array<{ el: HTMLElement; set: (g: TargetGrade) => void }> => (chooser ? chooser.rows() : rows);
  const brk = practice ? breakChip(Boolean(m.autoBreak), { autoDetected: Boolean(m.autoBreak) }) : null;
  // Self targets hidden by scope (R8) — without this, a target with a role
  // or hero restriction just silently never showed up on an out-of-scope
  // match, with nothing on the card explaining why.
  const skippedByScope = active.filter((t) => t.mode !== 'measured' && !matchInTargetScope(m, t));
  // A measured target with nothing to show ("no stat this match") used to get
  // its own row regardless — on a card with several measured targets, most of
  // it was repeats of the same dead sentence. Fold them into one muted line
  // (R4); a target that DID measure something still gets its own row.
  const measuredHasStat = (t: TargetSummary): boolean => {
    const res = m.measuredGrades?.[t.id];
    return res != null && res !== 'no-stat';
  };
  const measuredWithStat = measuredTargets.filter(measuredHasStat);
  const measuredNoStat = measuredTargets.filter((t) => !measuredHasStat(t));
  const targetEls = [
    ...(chooser ? [chooser.el] : rows.map((r) => r.el)),
    ...measuredWithStat.map((t) => measuredResultRow(t, m.measuredGrades?.[t.id])),
    ...(measuredNoStat.length ? [measuredNoStatHint(measuredNoStat)] : []),
    ...(skippedByScope.length ? [scopeSkipHint(skippedByScope)] : []),
  ];
  // The Targets step only exists while there is something to grade — with no
  // active target (or none in scope, none measured) it would be an empty page
  // before the skill rating. The Active-targets strip already points to the Targets page.
  const hasTargetStep = ctx.data.pro.full && (chooser !== null || rows.length > 0 || measuredWithStat.length > 0);
  let focusIdx = 0;
  const markFocus = (): void => {
    gradeRows().forEach((r, i) => r.el.classList.toggle('is-focused', i === focusIdx));
  };
  markFocus();
  onRowsChanged = () => { focusIdx = 0; markFocus(); };

  // Repaints in place on a mode switch, so the card keeps its scroll position
  // and the keyboard grading focus — the same host-plus-paint idiom the log card
  // and the match editor use for their SR block.
  const srHost = h('div', { class: 'stack', style: { gap: '6px' } });
  const paintSr = (): void => {
    if (mode === 'placement' && run) {
      render(srHost,
        placementPicker({
          tier: predTier,
          division: predDivision,
          onTier: (v) => { rankTouched = true; predTier = v; },
          onDivision: (v) => { rankTouched = true; predDivision = v; },
        }),
        h('div', { class: 'hint' },
          `Placements (${run.counted}/${run.target}) for ${roleLabel(m.role)} on ${m.account} — `
          + 'the game shows a predicted rank after each match, no ±% and no rank protection.'));
      return;
    }
    // On the track but outside the counted ten — the run has revealed its rank
    // (or this match predates the run), so the game did show a ±%. Offer the
    // field, but not the "set current rank" toggle: that measures against the
    // track's live anchor, which is still the pre-run one until confirmation.
    if (mode === 'delta-only') {
      render(srHost,
        srDeltaInput(srText, (v) => { srText = v; }),
        h('div', { class: 'hint' },
          'Placements are done on this track — confirm the revealed rank and this ±% starts counting from it.'));
      return;
    }
    const toggle = srModeToggle(srMode, (v) => { srMode = v; paintSr(); });
    if (srMode === 'set-current') {
      render(srHost, toggle,
        rankEntry({
          account: m.account,
          role: m.role,
          timestamp: m.timestamp,
          tier: rankTier,
          division: rankDivision,
          pct: rankPct,
          onTier: (v) => { rankTouched = true; rankTier = v; },
          onDivision: (v) => { rankTouched = true; rankDivision = v; },
          onPct: (v) => (rankPct = v),
          onResolved: (p) => (rankPreview = p),
        }));
      return;
    }
    render(srHost, toggle,
      srDeltaInput(srText, (v) => { srText = v; }),
      h('div', { class: 'hint' }, "the % the game showed (e.g. +22 or −19) — GEP can't report this"));
  };
  const srSection = (): HTMLElement => { paintSr(); return srHost; };

  const doSave = (): void => {
    // Send the SR % only for competitive matches and only when the field parses
    // to a finite number. The field pre-fills a suggested ±25, so saving records
    // it unless the player clears the field (blank leaves the stored SR unchanged).
    const t = srText.trim();
    let srDelta: number | undefined;
    // A COUNTED placement match carries no ±% at all — only the predicted rank,
    // recorded against the run after the review saves. A match outside the ten
    // records its ±% normally: this is its one chance, since GEP can't report
    // one and no later step can reconstruct it.
    if (mode === 'placement') {
      srDelta = undefined;
    } else if (isComp && mode === 'full' && srMode === 'set-current') {
      // Already translated by rankEntry. An unanchored track has no delta to
      // record — that entry sets the starting rank instead, below.
      if (rankPreview?.anchored) srDelta = rankPreview.srDelta;
    } else if (isComp && t !== '') {
      const n = Number(t);
      if (Number.isFinite(n)) srDelta = n;
    }
    const anchoring = mode === 'full' && isComp && srMode === 'set-current' && rankPreview?.anchored === false;
    // AWAITED, not fire-and-forget: the refetch that follows the save reads
    // `primaryRank`, which only exists once this anchor has landed. Left
    // unawaited, a refetch could resolve first and paint the pre-anchor rank —
    // the same staleness the refetch was added to fix, just harder to see.
    const anchored = anchoring
      ? bridge.setRankAnchor({
          account: m.account, role: m.role,
          tier: rankTier, division: rankDivision, progressPct: Number(rankPct) || 0,
        })
      : Promise.resolve();
    const focusTargetIds = chooser?.focusIds();
    const reviewed = bridge.saveReview({
      matchId: m.matchId, grades, flags,
      ...(focusTargetIds !== undefined ? { focusTargetIds } : {}),
      ...(brk?.changed() ? { breakBefore: brk.value() } : {}),
      ...(performance != null ? { performance } : {}),
      ...(srDelta !== undefined ? { srDelta } : {}),
      ...(party.value() !== undefined ? { party: party.value() } : {}),
    });
    // Only a REAL save (F3) is worth recording a placement prediction against —
    // a demo game is never on an actual track.
    const placed = mode === 'placement'
      ? reviewed.then(({ saved }) => saved
          ? bridge.setPlacementPrediction({
              account: m.account, role: m.role, matchId: m.matchId,
              prediction: { tier: predTier, division: predDivision },
            })
          : undefined)
      : Promise.resolve();
    void Promise.all([anchored, reviewed, placed]).then(([, { saved }]) => {
      if (saved) gradedThisSession.add(m.matchId);
      kbHook = null;
      onSaved();
      // Saving is reversible — Undo removes the review and re-opens the inbox slot.
      reviewSaveToast(saved, m.map, () => void bridge.clearReview(m.matchId).then(() => {
        gradedThisSession.delete(m.matchId);
        store.rerender();
        void store.refresh();
      }));
      // Nothing below applies to a demo game — there is no real track, rank
      // chain or placement run behind it to react to.
      if (!saved) return;
      // Auto-tracked matches land here, never through the log form — this is
      // the path that made the reveal-rank prompt reportable in the first
      // place (#184). Only a match on a track with an open run can possibly
      // have finished one; a non-placement review has nothing to confirm.
      if (run) {
        // Refetch, not just rerender: confirming the revealed rank writes a real
        // rank anchor (completePlacementRun), so the chip must stop saying
        // "Placements N/10" and start showing that rank.
        void maybeConfirmPlacementRank({
          account: m.account, role: m.role,
          onDone: () => { store.rerender(); void store.refresh(); },
        });
      } else if (isComp) {
        // No run on this track: the same "should one start?" question the log
        // form asks after a manual save. This is the belt-and-braces catch-up
        // for an auto-tracked match whose `onGameLogged` push was dropped
        // because no window was open (`DashboardWindow.push` is a silent no-op
        // then) — grading it is the next time the track is in front of us.
        //
        // Refetches for the same reason the confirm above does: STARTING a run
        // replaces the track's rank with `Placements N/10`, so the chip has to
        // be told rather than left on the pre-offer snapshot.
        void maybeOfferPlacements(m.account, m.role, () => { store.rerender(); void store.refresh(); });
      }
    });
  };

  const flagsRow = mentalFlagsRow(flags);
  // MatchRow carries no roster, so the teammates load from the match detail.
  const party = partyPicker({ party: m.party, detectedGroupSize: m.groupSize });
  loadPartyContext(party, { matchId: m.matchId, filters: ctx.data.filters });

  // The score/duration fold-in (R4) rides on the same meta line as the rest
  // of the auto-facts header — when GEP reported either, it's another free
  // fact the player would otherwise have to open the match to see.
  const metaExtra = [
    m.finalScore ? m.finalScore : null,
    m.durationMinutes != null ? formatPlayedTime(m.durationMinutes) : null,
  ].filter((s): s is string => s != null).join(' · ');

  const primaryHost = h('span');
  const backHost = h('span');
  let steps: SteppedFields | null = null;
  const advance = (): void => {
    if (!steps?.next()) doSave();
  };
  const paintStepButtons = (): void => {
    render(primaryHost, !steps || steps.isLast()
      ? withKey(button('Save & next', { variant: 'primary', onClick: doSave }), 'S')
      : withKey(button('Next', { variant: 'primary', onClick: advance }), '⏎'));
    render(backHost, steps && !steps.isFirst() ? button('Back', { variant: 'ghost', onClick: () => steps?.back() }) : null);
  };
  steps = steppedFields([
      ...(hasTargetStep ? [{ key: 'targets' as const, label: 'Targets', el: section(practice ? 'What did you work on this game?' : 'Your active targets', h('div', { class: 'stack', style: { gap: '11px' } },
        ...targetEls,
      )) }] : []),
      // Practice mode (#321) reads how you played before how it felt.
      ...(practice
        ? [
            { key: 'performance' as const, label: 'How you played', el: section('◎ How you played', performanceSlider(performance, (v) => { performance = v; })) },
            { key: 'feel' as const, label: 'How it felt', el: section('◎ How it felt', h('div', { class: 'stack', style: { gap: '10px' } }, flagsRow.el, brk!.el)) },
          ]
        : [
            { key: 'feel' as const, label: 'How it felt', el: section('◎ How it felt', flagsRow.el) },
            { key: 'performance' as const, label: 'How you played', el: section('◎ How you played', performanceSlider(performance, (v) => { performance = v; })) },
          ]),
      { key: 'party', label: 'Queued with', el: section('◎ Queued with', party.el) },
      // Competitive only — GEP can't report SR, so the player enters what the game
      // showed. Blank = leave unchanged. The label names the account (R3) — with
      // more than one tracked, "±%" alone doesn't say which track it moves.
      ...(isComp ? [{ key: 'sr' as const, label: run ? 'Predicted rank' : 'Skill rating', el: section(`◎ ${run ? 'Predicted rank' : 'Skill rating'} · ${m.account}`, srSection()) }] : []),
  ], paintStepButtons);
  paintStepButtons();

  const el = card({ variant: 'raised', class: 'review-card' },
    h('div', { class: 'review-card-head' },
      h('span', { class: 'badge badge--auto' }, '⚡ tracked'),
      resultPill(m.result),
      h('span', { style: { fontSize: 'var(--fs-body)', fontWeight: '600' } }, m.map),
      h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-body)' } },
        `· ${m.heroes[0] ?? '—'} · ${roleLabel(m.role)} · ${relTime(m.timestamp)} · ${m.account}${metaExtra ? ` · ${metaExtra}` : ''}`),
      // Not a navigate-the-whole-row click (unlike a Matches row) — the card
      // is full of its own controls, so only this explicit link leaves it.
      inlineLink('Open match ›', {
        class: 'review-open-match',
        style: { marginLeft: 'auto', fontSize: 'var(--fs-body)' },
        title: 'Open this match’s full detail page — scoreboard, per-hero stats, player history',
        onClick: () => ctx.navigate('matchDetail', { matchId: m.matchId }),
      }),
    ),
    // One question at a time (board 04): each always-shown field (default:
    // targets + skill rating) is a step; the rest wait behind "More details"
    // on the last step. Review's own pins, switchable from "Customize steps".
    steps.el,
    h('div', { style: { display: 'flex', gap: '10px', marginTop: '15px', alignItems: 'center' } },
      primaryHost,
      backHost,
      withKey(button('Skip', { variant: 'ghost', onClick: onSkip }), 'N'),
      h('span', { style: { marginLeft: 'auto' } }),
      // Deliberately NOT labelled "Not a real match" — the pending rows above
      // carry that label for a match that never entered history, and this one
      // destroys a recorded game. Same words on one screen for two very
      // different blast radii would teach the wrong reflex.
      // Undo instead of confirm (UX board 10) — the delete toast's Undo restores it.
      menuButton('More actions', [{
        label: 'Delete match',
        title: `Delete your ${m.map} ${m.result.toLowerCase()} from your history — you can undo it`,
        run: () => {
          // Only drop the keyboard hook if it still points at THIS card. It is
          // module-level and last-writer-wins, so a second expanded card would
          // otherwise lose H/P/M/S when this one is deleted.
          if (kbHook?.el === el) kbHook = null;
          void deleteMatch(m, () => {});
        },
      }]),
    ),
  );

  kbHook = {
    el,
    grade: (g) => {
      const list = gradeRows();
      const row = list[focusIdx];
      if (!row) return;
      onKeyEdit();
      row.set(g);
      if (focusIdx < list.length - 1) focusIdx++;
      markFocus();
    },
    save: doSave,
    skip: onSkip,
    next: () => { onKeyEdit(); advance(); },
    toggleFlag: (key) => { onKeyEdit(); flagsRow.toggleFlag(key); },
    ...(chooser ? { toggleFocus: (i: number) => { onKeyEdit(); chooser.toggle(i); } } : {}),
  };
  return el;
}

function section(label: string, body: Node): HTMLElement {
  return h('div', { class: 'review-section' },
    h('div', { class: 'review-section-label' }, label),
    body,
  );
}

/** A measured (⚡) target's auto-grade for this match, shown read-only — no manual control. */
function measuredResultRow(
  t: TargetSummary,
  res: { grade: TargetGrade; value: number } | 'no-stat' | undefined,
): HTMLElement {
  const parsed = parseMeasuredRule(t.rule);
  const unit = parsed ? (parsed.stat === 'KDA' ? 'KDA' : `${parsed.stat}/10`) : '';
  const body = res && res !== 'no-stat'
    ? `⚡ ${gradeLabel(res.grade)} — ${unit} = ${res.value.toLocaleString('en-US')}`
    : '⚡ no stat this match';
  return h('div', { class: 'review-target' },
    h('div', { class: 'row-main', style: { minWidth: '0' } },
      h('div', { style: { fontSize: 'var(--fs-body)' } }, t.name),
      h('div', { class: 'num u-dim', style: { fontSize: 'var(--fs-caption)', marginTop: '2px' } }, t.rule),
    ),
    h('div', { class: 'u-muted', style: { fontSize: 'var(--fs-body)', whiteSpace: 'nowrap' } }, body),
  );
}

/** The collapsed "no stat this match" line for measured targets that had nothing to grade (R4) — one line instead of one dead row per target. */
function measuredNoStatHint(targets: TargetSummary[]): HTMLElement {
  return h('div', { class: 'hint', title: targets.map((t) => t.name).join(', ') },
    `⚡ ${targets.length} measured target${targets.length === 1 ? '' : 's'} can't be graded here — this match has no stats`);
}

/** Self-rated targets a scope hid from this card entirely (R8) — without this a role/hero-restricted target just never showed up here, with nothing on the card saying why. */
function scopeSkipHint(targets: TargetSummary[]): HTMLElement {
  const scopes = [...new Set(targets.map((t) => scopeLabel(t)).filter((s): s is string => s != null))];
  return h('div', { class: 'hint', title: targets.map((t) => t.name).join(', ') },
    `${targets.length} target${targets.length === 1 ? '' : 's'} skipped — scoped to ${scopes.join(', ')}`);
}

function gradeLabel(g: TargetGrade): string {
  return g === 'hit' ? 'Hit' : g === 'partial' ? 'Partial' : 'Missed';
}
