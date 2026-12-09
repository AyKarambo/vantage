/**
 * The quick-log card — opens after a game, ~5 taps. Captures the fields the app
 * can't auto-detect and persists a real match to history via the bridge, so it
 * flows into every dashboard stat (including the mental composite, from the
 * flags below). Account / result / role / map are chosen here; hero is
 * optional. Vantage is competitive-only (spec D1), so every manual log is sent
 * as competitive — it also captures the skill-rating % (and, the first time for
 * an account+role, the current rank anchor) and grades any active improvement
 * targets inline.
 */
import { h, render } from '../dom';
import { dateLong, isToday, time, roleLabel, signed, toDatetimeLocal } from '../format';
import { registerShortcut } from '../shortcuts';
import { badge, button, select } from '../components/primitives';
import { dialogHeader } from '../components/dialogHeader';
import { openModal } from '../components/overlay';
import { mapPicker, resolveMapName, notKnownMapHint } from '../components/mapPicker';
import { targetGradeRow, bindTargetGradeKeys, mentalFlagChips, commsToneSwitch } from '../components/reviewControls';
import { resultChooser, bindResultKeys, bindSaveKeys } from '../components/resultChooser';
import { paintHeroChips } from '../components/heroPicker';
import { performanceSlider } from '../components/performanceSlider';
import { focusTargetChooser, type FocusChooser } from '../components/focusTargetChooser';
import { scopeBadge } from '../views/targets/shared';
import { matchInTargetScope } from '../../../src/core/targets';
import { breakChip } from '../components/breakChip';
import { partyPicker, loadPartyContext } from '../components/partyPicker';
import { field, optionalLabel } from '../components/formField';
import { pinnableFields, type PinnableField } from '../components/pinnableFields';
import { srModeToggle, srDeltaInput, rankEntry, placementPicker, suggestedSrDelta, type SrMode } from '../components/srControls';
import { toast } from '../components/toast';
import { discardGuard } from '../components/discardGuard';
import { enableRovingGroups } from '../components/rovingFocus';
import { deleteMatch } from '../matchActions';
import { maybeConfirmPlacementRank } from './placementComplete';
import { maybeOfferPlacements } from './placementOffer';
import { srEntryMode } from '../../../src/core/placements';
import { bridge } from '../bridge';
import { prefs, DEFAULT_SUGGESTED_HEROES } from '../prefs';
import type {
  AccountSummary, MatchMental, PlacementRunSummary, RankEntryPreview, RankSummary, Result, Role, TargetGrade, TargetSummary,
} from '../../../src/shared/contract';
import type { ViewContext } from '../views/view';
import { gradableTargets, practiceOn } from '../proData';
import { QUEUE_SHORT } from '../components/queueChoice';
import { heroRoleOfTrack, type HeroRole } from '../../../src/core/model';
import { queueOfRole, trackOf, type Queue } from '../../../src/core/resolvers/role';

const HERO_ROLE_LABEL: Readonly<Record<HeroRole, string>> = { tank: 'Tank', damage: 'Damage', support: 'Support' };

/** "Played" backfill choices — end-of-game time relative to now, in minutes. */
const PLAYED_OFFSETS: Array<{ label: string; minutes: number }> = [
  { label: 'Just now', minutes: 0 },
  { label: '30m ago', minutes: 30 },
  { label: '1h ago', minutes: 60 },
  { label: '2h ago', minutes: 120 },
];
/**
 * A fifth "Other…" chip (L5) — the four preset offsets alone couldn't honestly
 * place a session logged the next morning, or a game from 3-4 hours back, even
 * though `playedAt` is an accepted, clamped-to-the-past absolute instant.
 * Reveals a `datetime-local` input instead of a relative offset.
 */
const PLAYED_OTHER_LABEL = 'Other…';

interface LogState {
  result: Result;
  role: Role;
  map: string;
  /** Heroes played this match — the card allows several. */
  heroes: Set<string>;
  account: string;
  /** The mental self-report (flags + comms tone), toggled in place by the shared chips/switch. */
  mental: MatchMental;
  /** How SR is entered: nudge the change, or set the current rank directly. */
  srMode: SrMode;
  srDelta: string;
  /** True once the player has typed/wheeled SR, so a result change stops re-presetting it. */
  srEdited: boolean;
  anchorTier: string;
  anchorDivision: number;
  anchorPct: string;
  /**
   * The latest translation of the picked rank into a ±% (or "this would anchor
   * the track"). Set by {@link rankEntry}; `persist` submits what it says rather
   * than deriving anything itself.
   */
  rankPreview?: RankEntryPreview;
  /**
   * Predicted-rank tier/division for an open placement run — shown instead of
   * the ±% entry (the game reports no percentage, and no protection, until
   * the run completes). Unused while the selected track has no open run.
   */
  predTier: string;
  predDivision: number;
  /** Absolute end-of-game timestamp (ms epoch), or null for "Just now" (stamped at save time). */
  playedAt: number | null;
  /** Self-rated performance for this match, 0-100, or undefined if not rated. */
  performance: number | undefined;
}

/** Fields carried into the next form by "Save & next" (same sitting, so heroes usually hold). */
export interface LogCarry {
  heroes?: string[];
  /** The just-saved match's focus choice (#321) — Save & next pre-selects it, since the refetch that would recompute `practice.nextFocus` hasn't landed yet. */
  focusTargetIds?: string[];
  /**
   * The just-saved match's own `playedAt` (L5) — backfilling a whole missed
   * SESSION used to mean re-clicking the same relative-offset chip on every
   * form, each one measured from an ever-later "now". The next form instead
   * preselects this exact instant on the "Other…" chip, for the player to nudge
   * forward by hand. Absent (→ the normal "Just now" default) when the just-
   * saved match wasn't itself backfilled.
   */
  playedAt?: number;
}

// Cheatsheet entries only — the dialog binds these keys itself (the global
// dispatcher never fires over an open overlay), so `when` keeps them inert.
const never = (): boolean => false;
registerShortcut({ combo: 'w', description: 'Result: Win, then jump to Map (in the log / edit dialogs)', group: 'Log match', when: never, run: () => {} });
registerShortcut({ combo: 'l', description: 'Result: Loss, then jump to Map (in the log / edit dialogs)', group: 'Log match', when: never, run: () => {} });
registerShortcut({ combo: 'd', description: 'Result: Draw, then jump to Map (in the log / edit dialogs)', group: 'Log match', when: never, run: () => {} });
registerShortcut({ combo: 'escape', description: 'Close the log / edit dialog (asks first if you changed anything)', group: 'Log match', when: never, run: () => {} });
registerShortcut({ combo: 'arrowright', description: 'Move within a button group: role, heroes, flags, grades (in the log / edit dialogs)', group: 'Log match', when: never, run: () => {} });
registerShortcut({ combo: 'enter', description: 'Save the match (in the log / edit dialogs)', group: 'Log match', when: never, run: () => {} });
registerShortcut({ combo: 'ctrl+enter', description: 'Save & log another (log dialog) · save (edit dialog)', group: 'Log match', when: never, run: () => {} });
registerShortcut({ combo: 'h', description: 'Grade a focused target: Hit (in the log / edit dialogs)', group: 'Log match', when: never, run: () => {} });
registerShortcut({ combo: 'p', description: 'Grade a focused target: Partial (in the log / edit dialogs)', group: 'Log match', when: never, run: () => {} });
registerShortcut({ combo: 'm', description: 'Grade a focused target: Missed (in the log / edit dialogs)', group: 'Log match', when: never, run: () => {} });

/**
 * Serialize the chip/switch-driven mental state into the optional per-match
 * self-report: only truthy flags and a set comms tone go out (a toggled-off
 * chip leaves a `false` behind in the working object), and an untouched report
 * stays `undefined` so nothing is logged for it.
 */
function mentalFrom(mental: MatchMental): MatchMental | undefined {
  const m: MatchMental = {};
  if (mental.tilt) m.tilt = true;
  if (mental.toxicMates) m.toxicMates = true;
  if (mental.leaverMyTeam) m.leaverMyTeam = true;
  if (mental.leaverEnemyTeam) m.leaverEnemyTeam = true;
  if (mental.comms) m.comms = mental.comms;
  return Object.keys(m).length ? m : undefined;
}

export function openLogMatch(ctx: ViewContext, carry?: LogCarry): void {
  // Accounts + current ranks decide the picker options and whether the first-time
  // rank anchor is still needed; most-played heroes seed the hero-picker shortlist.
  // All fetched before building the form.
  //
  // Placement runs are fetched here rather than read off `ctx.data`, which is a
  // FROZEN snapshot taken when the ViewContext was minted (see shell.ts's
  // `context()`). "Save & next" re-opens this form with the very same ctx, so a
  // snapshot read would have every form in a placement chain seeing the counter
  // it had at the first match — the run would never reach its target and the
  // reveal-rank confirmation would never fire.
  void Promise.all([
    bridge.listAccounts(), bridge.getRanks(), bridge.mostPlayedHeroes(), bridge.getPlacements(),
  ]).then(
    ([accounts, ranks, mostPlayed, placements]) => {
      openModal((close) => buildForm(ctx, close, accounts, ranks, mostPlayed, placements, carry), {
        panelClass: 'modal-card--wide',
        // #340: a stray click beside the card used to throw the whole form
        // away. The form's own discard guard owns ✕ / Cancel / Escape instead.
        dismissOnBackdrop: false,
        dismissOnEscape: false,
      });
    },
  );
}

function buildForm(
  ctx: ViewContext,
  close: () => void,
  accounts: AccountSummary[],
  ranks: RankSummary[],
  mostPlayed: Record<string, Partial<Record<Role, string[]>>>,
  placements: PlacementRunSummary[],
  carry?: LogCarry,
): HTMLElement {
  const accountOptions = accounts.length
    ? accounts.map((a) => ({ value: a.label, label: a.label }))
    : [{ value: 'You', label: 'You' }];
  const prefill = prefs.get('logPrefill');
  // Prefill Account/Role from the active dashboard filter when it names a specific
  // value — logging while scoped to an account/role should target it — otherwise
  // fall back to the last-logged values.
  const { account: filterAccount, role: filterRole } = ctx.data.filters;
  const seededAccount = filterAccount !== 'all' ? accountOptions.find((o) => o.value === filterAccount)?.value : undefined;
  const defaultAccount = seededAccount ?? accountOptions.find((o) => o.value === prefill?.account)?.value ?? accountOptions[0].value;
  const seeded = (filterRole !== 'all' ? filterRole : undefined) ?? prefill?.role ?? 'damage';
  // Re-derived through queue + hero role so an id the form can't show (the
  // pre-split `roleQ6` in an old prefill) lands on a real track instead.
  const initialRole: Role = trackOf(queueOfRole(seeded as Role), heroRoleOfTrack(seeded as Role) ?? 'damage');

  const hasAnchor = (account: string, role: Role): boolean =>
    ranks.some((r) => r.account === account && r.role === role);

  // A track is "in an open run" when `placements` carries an uncompleted summary
  // for it — that's when this form must swap the normal SR entry for the
  // tier/division-only placementPicker (see paintRank/persist). Deliberately the
  // list fetched in openLogMatch, NOT ctx.data.placements: see the note there.
  const openRun = (account: string, role: Role): PlacementRunSummary | undefined =>
    placements.find((p) => p.account === account && p.role === role && !p.completed);

  /**
   * Seed the predicted-rank tier/division for an (account, role): the open
   * run's own latest prediction when it has one (carries the last entry
   * forward), else the track's currently recorded rank, else the hardcoded
   * Gold/3 default — mirrors seedAnchorFromRanks below.
   */
  const predictionFor = (account: string, role: Role): { tier: string; division: number } => {
    const pred = openRun(account, role)?.latestPrediction;
    if (pred) return { tier: pred.tier, division: pred.division };
    const r = ranks.find((x) => x.account === account && x.role === role);
    return r ? { tier: r.tier, division: r.division } : { tier: 'Gold', division: 3 };
  };
  const initialPrediction = predictionFor(defaultAccount, initialRole);

  const state: LogState = {
    result: 'Win',
    role: initialRole,
    map: '',
    heroes: new Set<string>(carry?.heroes ?? []),
    account: defaultAccount,
    mental: {},
    // No anchor yet for this account+role → open in "Set current rank" so the
    // starting rank gets established there (replacing the old one-time-setup
    // block); otherwise default to nudging the change.
    srMode: hasAnchor(defaultAccount, initialRole) ? 'change' : 'set-current',
    srDelta: suggestedSrDelta('Win'),
    srEdited: false,
    anchorTier: 'Gold',
    anchorDivision: 3,
    anchorPct: '',
    predTier: initialPrediction.tier,
    predDivision: initialPrediction.division,
    playedAt: carry?.playedAt ?? null,
    performance: undefined,
  };

  const grades: Record<string, TargetGrade> = {};
  const activeTargets = gradableTargets(ctx.data);
  // Set once the targets block exists; role / hero / map changes call it to re-scope the targets.
  let repaintTargets = (): void => {};

  // Free-typed map text resolves case-insensitively onto the known map list
  // (spec AC 22 — inactive maps stay loggable); see resolveMapName.
  const resolveMap = (): string | null => resolveMapName(state.map, ctx.data.masterData.maps);

  // The map combobox is strict (see mapField below): its committed value can
  // only ever be an exact known map name or empty. Save stays disabled the
  // whole time it's empty, rather than only erroring after a submit attempt.
  // Board 05: a greyed-out Save says why and stays clickable — a click (or
  // Enter) jumps to the map instead of doing nothing.
  const saveButtons: HTMLButtonElement[] = [];
  const saveBlockedNote = h('div', { class: 'log-save-note', 'aria-live': 'polite' });
  const updateSaveEnabled = (): void => {
    const blocked = resolveMap() == null;
    for (const b of saveButtons) {
      b.classList.toggle('is-blocked', blocked);
      b.setAttribute('aria-disabled', blocked ? 'true' : 'false');
    }
    saveBlockedNote.textContent = blocked ? 'Pick a map to save' : '';
  };

  // Guards against duplicate submits from this form (Enter auto-repeat, double
  // Enter/click before the first save resolves) — matchId is time-derived, so
  // dedupe downstream can't catch a double-fire here.
  let saving = false;

  /**
   * Set by persist() when the just-logged match landed on a track with an open
   * placement run — the caller then asks whether that run is now finished and
   * needs its revealed rank, AFTER its own close/refresh. Never opened from
   * inside persist() itself: this modal would still be open (or mid-close) at
   * that point, and a modal can't nest inside one that's closing.
   *
   * Deliberately NOT "is this the 10th match?" — that question is answered by
   * maybeConfirmPlacementRank against the store, which knows what the write
   * actually did. Counting locally is what made the prompt miss every path
   * other than this form (see #184).
   */
  let placementTrackFor: { account: string; role: Role } | undefined;
  /** Same contract as above, for the "should this track start placements?" offer. */
  let placementOfferFor: { account: string; role: Role } | undefined;

  // Returns false when validation failed, a save is already in flight, or the
  // save itself failed (form stays open, error/toast shown inline).
  const persist = async (): Promise<boolean> => {
    if (saving) return false;
    placementTrackFor = undefined;
    placementOfferFor = undefined;
    const map = resolveMap();
    if (!map) {
      mapError.textContent = notKnownMapHint(state.map);
      mapError.classList.remove('hidden');
      mapField.querySelector('input')?.focus();
      return false;
    }
    state.map = map;
    saving = true;
    try {
      // A placement run pre-empts the normal SR entry only while it is still
      // COUNTING: during placements the game reports no ±% and there's no
      // revealed rank to anchor, so the match carries a predicted rank instead
      // (set below, once it has a matchId). Once the run has counted its ten,
      // Overwatch has revealed the rank and gone back to showing ±% — so a match
      // logged then is an ordinary game and must record its real ±%, or the
      // number is lost for good (suppression masks a stored value; it cannot
      // invent one). See core/placements/entryMode.
      const run = openRun(state.account, state.role);
      const mode = srEntryMode(run);
      // "Set current rank" is an input aid, not a second kind of record: the
      // picker already translated the entered rank into a ±% (rankEntry →
      // rankEntryPreview), so the match carries a plain srDelta either way. The
      // one exception is a track with no anchor yet — nothing to measure against,
      // so that entry establishes the anchor instead.
      //
      // Gated on 'full', never merely on "not a placement match": that aid
      // measures against the track's LIVE anchor, which while a run is open is
      // still the pre-run one. A player entering the rank the game just revealed
      // would have the entire season-reset gap stored as one match's ±%.
      const setCurrent = mode === 'full' && state.srMode === 'set-current';
      const anchoring = setCurrent && state.rankPreview?.anchored === false;
      // Vantage is competitive-only (spec D1) — manual logs always report as such.
      const srDelta = mode === 'placement' || anchoring
        ? undefined
        : setCurrent
          ? (state.rankPreview?.anchored ? state.rankPreview.srDelta : undefined)
          : (state.srDelta.trim() !== '' ? Number(state.srDelta) : undefined);
      const focusTargetIds = chooser?.focusIds();
      const { matchId } = await bridge.logMatch({
        result: state.result,
        role: state.role,
        map,
        heroes: [...state.heroes],
        gameType: 'Competitive',
        mental: mentalFrom(state.mental),
        account: state.account,
        ...(srDelta != null && Number.isFinite(srDelta) ? { srDelta } : {}),
        ...(state.performance != null ? { performance: state.performance } : {}),
        ...(Object.keys(grades).length ? { grades } : {}),
        ...(focusTargetIds !== undefined ? { focusTargetIds } : {}),
        ...(brk?.changed() ? { breakBefore: brk.value() } : {}),
        ...(state.playedAt != null ? { playedAt: state.playedAt } : {}),
        ...(party.value() ? { party: party.value() } : {}),
      });
      // Anchoring only happens for a track that has none yet — the first rank
      // you enter defines where tracking starts (a negative % is preserved as a
      // rank-protection carry). An anchored track never re-anchors from here;
      // its entry became the srDelta above.
      if (anchoring) {
        await bridge.setRankAnchor({
          account: state.account,
          role: state.role,
          tier: state.anchorTier,
          division: state.anchorDivision,
          progressPct: Number(state.anchorPct) || 0,
        });
      }
      // Placements: record this match's predicted rank against the run now
      // that it has a matchId — the single source the run's progress card and
      // predicted-rank display read from. Only for a counted match: runProgress
      // reads predictions off the counted ten, so a prediction written for the
      // eleventh could never be read back.
      if (mode === 'placement') {
        await bridge.setPlacementPrediction({
          account: state.account,
          role: state.role,
          matchId,
          prediction: { tier: state.predTier, division: state.predDivision },
        });
      }
      // Keyed on the RUN, not the mode: a match logged after the target still
      // wants the reveal-rank prompt (that run is exactly the one waiting on an
      // answer). The caller asks the store whether one is due.
      if (run) {
        placementTrackFor = { account: state.account, role: state.role };
      } else {
        // No run on this track — this is the moment to ask whether one should
        // start. Only ever after a match, and only for the track just played:
        // a ladder reset touches every anchored role, but asking about all of
        // them up front would pester the player about roles they may not queue
        // all season. Main decides whether an offer is actually due.
        placementOfferFor = { account: state.account, role: state.role };
      }
      prefs.set('logPrefill', { role: state.role, account: state.account });
      // L3: names what was actually stored (account/role/±%), not just the
      // result and map — a mis-logged game used to cost Matches → row → ⋯ →
      // Delete → confirm to fix. Undo is omitted when this save also anchored
      // a rank or wrote a placement prediction (anchoring/mode==='placement'),
      // since deleteMatch only unwinds the match record itself.
      const srText = srDelta != null && Number.isFinite(srDelta) ? ` · ${signed(Math.round(srDelta))}%` : '';
      const canUndo = !anchoring && mode !== 'placement';
      toast(
        `Match logged — ${state.result} · ${map} · ${state.account} ${roleLabel(state.role)}${srText}`,
        canUndo ? { action: { label: 'Undo', run: () => void deleteMatch({ matchId, map }, () => {}) } } : undefined,
      );
    } catch {
      toast('Save failed — nothing was logged. Try again.');
      return false;
    } finally {
      saving = false;
    }
    // No explicit refresh here (W8): `bridge.logMatch` already wrote through
    // `matchPipeline.recordGame`, which pushes `onGameLogged` — the shell's
    // one subscription to that push refetches the dashboard on its own. An
    // explicit `ctx.refresh()` here used to race it, paying for a second full
    // dashboard read on every single logged match.
    return true;
  };

  const timeBadgeHost = h('span');
  const paintTime = (): void => {
    // A backfill across midnight used to show only hh:mm with no date cue at
    // all (L5) — the badge now names the day too once the instant isn't today.
    const ts = state.playedAt ?? Date.now();
    const when = isToday(ts) ? time(ts) : `${dateLong(ts)} · ${time(ts)}`;
    render(timeBadgeHost, badge(`◎ logged by hand · ${when}`, 'manual'));
  };
  paintTime();

  // L2: a compact select in the header, not a full labeled field in the left
  // column — Account is rarely changed (most sessions stay on one), so it no
  // longer sits between the fields touched on every log.
  const accountSelect = select(accountOptions, state.account, (v) => {
    // Account scopes both the rank (per account+role) and the hero-picker
    // shortlist (per-account most-played) — repaint both. Re-seed the
    // Set-current rank picker too, if it's the active mode, so it reflects
    // the new account.
    state.account = v;
    if (state.srMode === 'set-current') seedAnchorFromRanks();
    seedPrediction();
    paintRank();
    paintHeroes();
  });
  accountSelect.classList.add('log-header-account');

  // L2: sticky (top: 0 within the scrolling .modal-card) so it — and the Save
  // row's sticky footer, below — stay visible on a card taller than the
  // window, instead of the whole card scrolling as one block with the header
  // and the Save/Save & next row both off-screen at once. Shared with the
  // match editor's own header (L5, dialogHeader).
  const header = dialogHeader({
    title: 'Log match',
    extra: [accountSelect],
    badge: timeBadgeHost,
    onClose: () => requestClose(),
  });
  // Bound to the discard guard once the form exists (below).
  let requestClose = (): void => close();

  const resultRow = resultChooser({
    value: state.result,
    keys: true,
    onChange: (v) => {
      state.result = v;
      // Re-preset the SR delta from the result, but only while the player hasn't
      // touched it — a manual value must survive a result change.
      if (!state.srEdited) state.srDelta = suggestedSrDelta(state.result);
      paintRank();
    },
  });

  const mapError = h('div', { class: 'hint hidden', style: { color: 'var(--loss-text, #d18a84)', marginTop: '4px' } });
  const mapField = field('Map',
    mapPicker({
      value: state.map,
      maps: ctx.data.masterData.maps,
      recentMaps: ctx.data.matches.map((m) => m.map),
      onChange: (v) => { state.map = v; mapError.classList.add('hidden'); updateSaveEnabled(); repaintTargets(); },
      // L4: the same hint a failed Save attempt already showed, but the
      // moment the field can't resolve — not silently blanked with Save
      // just disabled and no explanation.
      onInvalid: (typed) => {
        mapError.textContent = notKnownMapHint(typed);
        mapError.classList.remove('hidden');
      },
    }),
  );
  mapField.append(mapError);

  // Queue, then the role played in it: together they pick the track (rank is
  // tracked per track) — Open Queue is one track whatever the role, so its Role
  // row hides. The track decides the hero filter too — repaint both, and re-seed
  // the Set-current rank picker for the new track if it's active.
  let queue = queueOfRole(state.role);
  let heroRole: HeroRole = heroRoleOfTrack(state.role) ?? 'damage';
  const queueLabels = Object.keys(QUEUE_SHORT) as Queue[];
  const heroLabels = Object.keys(HERO_ROLE_LABEL) as HeroRole[];
  const roleSegment = choiceSegment(heroLabels.map((r) => HERO_ROLE_LABEL[r]), HERO_ROLE_LABEL[heroRole], (v) => {
      heroRole = heroLabels.find((r) => HERO_ROLE_LABEL[r] === v) ?? heroRole;
      onTrackChange();
    });
  const roleField = field(optionalLabel('Role', '— follows the hero you pick'), roleSegment);
  const queueField = field('Queue',
    choiceSegment(queueLabels.map((q) => QUEUE_SHORT[q]), QUEUE_SHORT[queue], (v) => {
      queue = queueLabels.find((q) => QUEUE_SHORT[q] === v) ?? queue;
      onTrackChange();
    }),
  );
  roleField.hidden = queue === 'open';
  const onTrackChange = (): void => {
    state.role = trackOf(queue, heroRole);
    roleField.hidden = queue === 'open';
    if (state.srMode === 'set-current') seedAnchorFromRanks();
    seedPrediction();
    paintRank();
    paintHeroes();
    repaintTargets();
  };

  // "Other…" (L5): a `datetime-local` input, max=now, for the sessions the four
  // relative-offset chips can't honestly reach — logged the next morning, or a
  // game from 3-4 hours back. Hidden until "Other…" is the active chip.
  const playedOtherInput = h('input', {
    type: 'datetime-local',
    class: `vt-input${carry?.playedAt == null ? ' hidden' : ''}`,
    style: { marginTop: '8px' },
    max: toDatetimeLocal(Date.now()),
    value: carry?.playedAt != null ? toDatetimeLocal(carry.playedAt) : '',
  }) as HTMLInputElement;
  playedOtherInput.addEventListener('change', () => {
    if (!playedOtherInput.value) return;
    const ms = new Date(playedOtherInput.value).getTime();
    if (Number.isNaN(ms)) return;
    state.playedAt = Math.min(ms, Date.now());
    paintTime();
  });
  const playedChipsHost = h('div', { class: 'played-chips' });
  const paintPlayedChips = (active: string): void => {
    render(playedChipsHost, choiceSegment(
      [...PLAYED_OFFSETS.map((o) => o.label), PLAYED_OTHER_LABEL], active, (v) => {
        if (v === PLAYED_OTHER_LABEL) {
          // Seed the input from wherever "now" is understood to be right now
          // (an already-chosen backfill instant, or the live moment) rather
          // than defaulting it blank.
          state.playedAt = state.playedAt ?? Date.now();
          playedOtherInput.value = toDatetimeLocal(state.playedAt);
          playedOtherInput.classList.remove('hidden');
          paintTime();
          return;
        }
        playedOtherInput.classList.add('hidden');
        // Snapshot the absolute timestamp at click time — "Just now" stays null so
        // both the badge and the eventual save reflect the moment actually chosen,
        // not a live-recomputed offset that would drift while the form sits open.
        const minutes = PLAYED_OFFSETS.find((o) => o.label === v)?.minutes ?? 0;
        state.playedAt = minutes > 0 ? Date.now() - minutes * 60_000 : null;
        paintTime();
      },
    ));
  };
  paintPlayedChips(carry?.playedAt != null ? PLAYED_OTHER_LABEL : PLAYED_OFFSETS[0].label);
  const playedField = field(
    optionalLabel('Played', '— backfill a game you forgot to log'),
    h('div', null, playedChipsHost, playedOtherInput),
  );

  // Multi-hero picker: a role-filtered chip grid (union with anything already
  // picked, so switching role keeps off-role picks visible/removable). Toggling
  // a chip flips its `is-on` in place; only a role change repaints the grid.
  const heroHost = h('div');
  const paintHeroes = (): void => {
    const limit = prefs.get('suggestedHeroCount') ?? DEFAULT_SUGGESTED_HEROES;
    const shortlist = mostPlayed[state.account]?.[state.role] ?? [];
    paintHeroChips(heroHost, state.heroes, state.role, ctx.data.masterData.heroes, { shortlist, shortlistLimit: limit, search: true, searchAllRoles: true });
  };
  paintHeroes();
  // A chip toggles `state.heroes` itself on click; this bubble-phase listener only re-scopes the targets.
  heroHost.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button.chip')) repaintTargets();
  });
  // …and so does a hero picked from the search box with Enter (#340).
  heroHost.addEventListener('heroes-changed', () => repaintTargets());
  // Board 05: the hero decides the role. When everything picked belongs to
  // one other role, switch to it (the search reaches every role for this).
  const followHeroRole = (): void => {
    const roles = new Set([...state.heroes].map((n) => ctx.data.masterData.heroes.find((x) => x.name === n)?.role));
    const [only] = roles;
    if (roles.size !== 1 || !only || only === heroRole) return;
    heroRole = only;
    for (const b of roleSegment.querySelectorAll('.segmented-opt')) {
      b.classList.toggle('is-active', b.textContent === HERO_ROLE_LABEL[only]);
    }
    onTrackChange();
  };
  heroHost.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button.chip')) followHeroRole();
  });
  heroHost.addEventListener('heroes-changed', followHeroRole);
  const heroField = field(optionalLabel('Heroes', '— tap all you played'), heroHost);

  /**
   * Seed tier/division/% from the account+role's existing recorded rank when
   * entering Set-current mode (mirrors Settings' openSetRank prefill) — there's
   * nothing to prefill when no anchor exists yet, so the hardcoded Gold/3/blank
   * defaults stand.
   */
  const seedAnchorFromRanks = (): void => {
    const r = ranks.find((x) => x.account === state.account && x.role === state.role);
    if (!r) return;
    state.anchorTier = r.tier;
    state.anchorDivision = r.division;
    state.anchorPct = String(Math.round(r.progressPct));
  };

  /** Re-seed predTier/predDivision via {@link predictionFor} for the current account+role. */
  const seedPrediction = (): void => {
    const p = predictionFor(state.account, state.role);
    state.predTier = p.tier;
    state.predDivision = p.division;
  };

  // Rank block: SR every match, plus the one-time anchor. Everything is
  // competitive now (spec D1), so this always shows — it re-paints when
  // account/role/mode/result change, since those decide what it renders.
  const rankHost = h('div');
  const paintRank = (): void => {
    // A run that is still COUNTING pre-empts the whole SR block: the game shows
    // no ±%, no rank protection, and there's nothing to toggle between "change"
    // and "set current" during placements — only a predicted rank per match.
    const run = openRun(state.account, state.role);
    const mode = srEntryMode(run);
    if (mode === 'placement' && run) {
      render(rankHost,
        field(optionalLabel('Predicted rank', '— placements show no ±%'), placementPicker({
          tier: state.predTier,
          division: state.predDivision,
          onTier: (v) => (state.predTier = v),
          onDivision: (v) => (state.predDivision = v),
        })),
        h('div', { class: 'hint', style: { marginTop: '4px' } },
          `Placements (${run.counted}/${run.target}) for ${roleLabel(state.role)} on ${state.account} — the game shows a predicted rank after each match, no ±% and no rank protection.`));
      return;
    }
    // The run counted out but its rank isn't confirmed yet. The game HAS
    // revealed it and is showing ±% again, so take the number — but not via
    // "set current rank", which would measure against the stale pre-run anchor.
    if (mode === 'delta-only') {
      render(rankHost,
        field(optionalLabel('Skill rating', '— the ± the game showed'),
          srDeltaInput(state.srDelta, (v) => { state.srDelta = v; })),
        h('div', { class: 'hint', style: { marginTop: '4px' } },
          'Placements are done on this track — confirm the rank Overwatch revealed and this ±% starts counting from it.'));
      return;
    }

    const toggleRow = field(
      optionalLabel('Skill rating', '— nudge the change or set your rank'),
      srModeToggle(state.srMode, (v) => {
        state.srMode = v;
        if (v === 'set-current') seedAnchorFromRanks();
        paintRank();
      }),
    );

    if (state.srMode === 'set-current') {
      render(rankHost, toggleRow,
        field(optionalLabel('Rank after this match', '— negative % means in rank protection'), rankEntry({
          account: state.account,
          role: state.role,
          // The match's own instant, so the change is measured from the rank
          // held just before it — "Just now" resolves at save time, and now is
          // the closest honest stand-in while the form is open.
          timestamp: state.playedAt ?? Date.now(),
          tier: state.anchorTier,
          division: state.anchorDivision,
          pct: state.anchorPct,
          onTier: (v) => (state.anchorTier = v),
          onDivision: (v) => (state.anchorDivision = v),
          onPct: (v) => (state.anchorPct = v),
          onResolved: (p) => (state.rankPreview = p),
        })));
      return;
    }

    const srField = field(optionalLabel('Skill rating change (%)'),
      srDeltaInput(state.srDelta, (v) => { state.srDelta = v; state.srEdited = true; }));
    const hint = hasAnchor(state.account, state.role)
      ? `Rank tracked for ${roleLabel(state.role)} on ${state.account} — the % above moves it.`
      : `No rank tracked for ${roleLabel(state.role)} on ${state.account} yet — switch to “Set current rank” to set your starting rank.`;
    render(rankHost, toggleRow, srField,
      h('div', { class: 'hint', style: { marginTop: '6px' } }, hint));
  };
  paintRank();

  // Flags + comms: the shared chip row and three-state comms switch (also used
  // by the editor and Review), toggling the mental self-report in place.
  const flagsBlock = field(
    optionalLabel('Flags', "— manual, the game doesn't report these"),
    mentalFlagChips(state.mental),
  );
  const commsBlock = field(optionalLabel('Comms', '— how team comms felt'),
    commsToneSwitch(state.mental));

  // L5: kept as a stable field (a "No active targets" hint, matching the
  // editor's own copy) rather than dropped outright when there are none —
  // the form no longer reflows around whether targets happen to exist.
  // Practice mode (#321): the same "What did you work on this game?" chooser
  // Review uses — only the chosen self-rated targets get graded (measured
  // ones grade themselves from stats), plus the break mark.
  const practice = practiceOn(ctx.data);
  // Role / hero / map-scoped targets follow the form, like Review: a Genji
  // target isn't on offer for a Sojourn game. Heroes and map only narrow once
  // picked, so a scoped target doesn't vanish before you've said who you played.
  const inScope = (t: TargetSummary): boolean => matchInTargetScope(
    { role: state.role, heroes: [...state.heroes], map: state.map },
    { ...t, heroScope: state.heroes.size ? t.heroScope : undefined, mapScope: state.map ? t.mapScope : undefined },
  );
  let chooser: FocusChooser | null = null;
  let targetRows: Array<{ el: HTMLElement; set: (g: TargetGrade) => void }> = [];
  let initialFocus = carry?.focusTargetIds ?? ctx.data.practice.nextFocus;
  let initialNothing = carry?.focusTargetIds ? carry.focusTargetIds.length === 0 : !!ctx.data.practice.nextNothing;
  const targetsHost = h('div', { class: 'stack', style: { gap: '10px' } });
  const paintTargets = (): void => {
    const shown = activeTargets.filter(inScope);
    // A target that left the scope takes its grade with it.
    for (const id of Object.keys(grades)) if (!shown.some((t) => t.id === id)) delete grades[id];
    if (chooser) {
      const current = chooser.focusIds();
      if (current) { initialFocus = current; initialNothing = current.length === 0; }
    }
    const selfTargets = shown.filter((t) => t.mode !== 'measured');
    chooser = practice && selfTargets.length
      ? focusTargetChooser({
          targets: selfTargets,
          initial: initialFocus,
          initialNothing,
          grades,
          stickiness: ctx.data.coachingSettings.focusStickiness,
          onStickiness: (focusStickiness) => {
            ctx.data.coachingSettings.focusStickiness = focusStickiness;
            void bridge.setCoaching({ ...ctx.data.coachingSettings, focusStickiness });
          },
          scopeBadge,
        })
      : null;
    targetRows = chooser ? [] : shown.map((t) => targetGradeRow(t, grades[t.id], (g) => { grades[t.id] = g; }, scopeBadge(t)));
    const hidden = activeTargets.length - shown.length;
    render(targetsHost,
      ...(chooser
        ? [chooser.el]
        : targetRows.length
          ? targetRows.map((r) => r.el)
          : [h('div', { class: 'hint' }, activeTargets.length
              ? 'None of your active targets apply to this role / these heroes.'
              : 'No active targets — add some on the Targets page.')]),
      hidden && (chooser || targetRows.length)
        ? h('div', { class: 'hint' }, `${hidden} target${hidden === 1 ? '' : 's'} hidden — scoped to another role, hero or map`)
        : null,
    );
  };
  paintTargets();
  repaintTargets = paintTargets;
  // Only when breaks are marked by hand: a freshly logged game has no
  // previous-game gap to seed the chip from, so in automatic mode the
  // detection itself decides (and the chip would just contradict it).
  const brk = practice && ctx.data.coachingSettings.breakDetection === 'manual' ? breakChip(false) : null;
  const targetsBlock = field(
    optionalLabel(practice ? 'What did you work on?' : 'Targets', '— grade now or later on Review'),
    h('div', { class: 'stack', style: { gap: '10px' } }, targetsHost, brk ? brk.el : null),
  );

  const saveAndClose = (): void => {
    void persist().then((ok) => {
      if (!ok) return;
      close();
      // Opened AFTER this form's own close (never nested inside a modal
      // that's mid-close), and only when the run actually finished.
      if (placementTrackFor) {
        void maybeConfirmPlacementRank({ ...placementTrackFor, onDone: () => ctx.refresh() });
      } else if (placementOfferFor) {
        void maybeOfferPlacements(placementOfferFor.account, placementOfferFor.role, () => ctx.refresh());
      }
    });
  };
  const saveAndNext = (): void => {
    void persist().then((ok) => {
      if (!ok) return;
      close();
      // Same sitting → the heroes usually hold; map/result never do. A backfilled
      // instant carries forward too (L5) — a missed SESSION shouldn't mean
      // re-clicking the same relative chip, each measured from an ever-later
      // "now", on every single form; "Just now" (null) carries nothing, since
      // there's no backfill happening to preselect a starting point for.
      const focus = chooser?.focusIds();
      const openNext = (): void => openLogMatch(ctx, {
        heroes: [...state.heroes],
        ...(focus && ctx.data.coachingSettings.focusStickiness !== 'game' ? { focusTargetIds: focus } : {}),
        ...(state.playedAt != null ? { playedAt: state.playedAt } : {}),
      });
      // A completing match gets the reveal-rank confirmation first rather
      // than stacking a second modal under/over it — "next" chains onto its
      // confirm. A Cancel here means "I'll finish this later", so it stays
      // that way instead of silently popping the next log form regardless.
      // When the run ISN'T finished, nothing is asked and "next" proceeds —
      // hence the same shown/not-shown chaining the offer branch below uses.
      if (placementTrackFor) {
        void maybeConfirmPlacementRank({
          ...placementTrackFor,
          onDone: () => { ctx.refresh(); openNext(); },
        }).then((shown) => { if (!shown) openNext(); });
      } else if (placementOfferFor) {
        // Same one-modal-at-a-time rule as the completion dialog: decide the
        // offer first, then chain the next log form off its outcome.
        const { account, role } = placementOfferFor;
        void maybeOfferPlacements(account, role, () => { ctx.refresh(); openNext(); })
          .then((shown) => { if (!shown) openNext(); });
      } else {
        openNext();
      }
    });
  };

  const saveBtn = button('Save ⏎', { variant: 'primary', class: 'btn--block', onClick: saveAndClose });
  // Ctrl+⏎, not the macOS ⌃⏎ glyph — Vantage is Windows-only, and every other
  // shortcut hint in the app already spells it "Ctrl" (L2).
  const saveNextBtn = button('Save & next  Ctrl ⏎', { title: 'Save and log another (Ctrl+Enter)', onClick: saveAndNext });
  saveButtons.push(saveBtn, saveNextBtn);
  updateSaveEnabled();
  // L2: its own sticky footer (bottom: 0 within the scrolling .modal-card),
  // not the last thing in the padded, scrolling body — Save/Save & next used
  // to end up below the fold on a card taller than the window, and a player
  // who didn't know Enter saves had to scroll every single time.
  // #340: an explicit Cancel beside Save, since the backdrop no longer closes.
  const cancelBtn = button('Cancel', { variant: 'ghost', onClick: () => requestClose() });
  const footerContent = h('div', { style: { display: 'flex', gap: '10px', flex: '1', alignItems: 'flex-start' } },
    h('div', { class: 'log-save-wrap' }, saveBtn, saveBlockedNote), saveNextBtn, cancelBtn);
  const actions = h('div', {
    style: {
      display: 'flex', gap: '10px', padding: '14px 20px', borderTop: '1px solid var(--border)',
      position: 'sticky', bottom: '0', background: 'var(--card)', zIndex: '2',
    },
  }, footerContent);

  // A hand-logged match has no roster: names are typed (friends suggest) or Solo.
  const party = partyPicker();
  loadPartyContext(party);
  const partyBlock = field(optionalLabel('Queued with', '— who was in your group?'), party.el);

  const performanceBlock = field(
    optionalLabel('Performance', '— how did you play?'),
    performanceSlider(state.performance, (v) => { state.performance = v; }),
  );

  // Two columns: the match facts (what happened) on the left, the manual
  // self-report (rank, how it felt / how you played) on the right — keeps the card
  // short. Collapses to one column on a narrow viewport (see .log-grid CSS).
  // L2: left is now Result → Map → Role → Heroes → Skill rating — the fields
  // touched on every log — with the rarely-changed Account moved to the
  // header and the backfill-only Played moved to the right column below
  // Targets, out of the way of the common path.
  // tabindex -1: focusable via script (for the mount-time focus below) but not
  // part of the natural Tab order.
  // Right column: the optional fields — the ones the player pinned (default:
  // skill rating + targets) in view, the rest behind "More details".
  const optional: PinnableField[] = [
    { key: 'sr', label: 'Skill rating', el: rankHost },
    ...(ctx.data.pro.full ? [{ key: 'targets' as const, label: 'Targets', el: targetsBlock }] : []),
    { key: 'performance', label: 'How you played', el: performanceBlock },
    { key: 'feel', label: 'Comms & flags', el: h('div', { class: 'stack', style: { gap: '16px' } }, commsBlock, flagsBlock) },
    { key: 'party', label: 'Queued with', el: partyBlock },
  ];
  const body = h('div', { style: { padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' } },
    h('div', { class: 'log-grid' },
      h('div', { class: 'log-col' },
        field('Result', resultRow), mapField, queueField, roleField, heroField),
      h('div', { class: 'log-col' }, pinnableFields(optional, [playedField])),
    ),
  );
  const form = h('div', { tabindex: '-1', style: { outline: 'none' } }, header, body, actions);

  // #340: ✕ / Cancel / Escape close an untouched form at once and ask before
  // throwing away a touched one (inline, in the footer).
  const guard = discardGuard({ root: form, body, footerContent, close, noun: 'this match' });
  actions.append(guard.confirmEl);
  requestClose = guard.request;

  // Keyboard flow: W/L/D pick the result when not typing (shared binding) and
  // jump on to the map (#340); Enter saves, Ctrl+Enter saves & logs another
  // (shared with the match editor, L5 — see bindSaveKeys). Button groups are
  // one Tab stop each, ←/→ inside (rovingFocus).
  const mapInput = mapField.querySelector('input');
  bindResultKeys(form, resultRow, () => mapInput?.focus());
  bindSaveKeys(form, { save: saveAndClose, saveAndNext });
  bindTargetGradeKeys(form, () => (chooser ? chooser.rows() : targetRows));
  enableRovingGroups(form);

  // Nothing moves focus into the dialog by default, which leaves W/L/D dead and
  // (worse) leaves focus on the opener button, so a stray Enter re-clicks it and
  // stacks a second dialog. openModal appends the form after buildForm returns,
  // so defer the focus to the next frame once it's actually in the DOM. #340:
  // it lands on the selected result, the first stop of the Tab order.
  requestAnimationFrame(() => (resultRow.querySelector<HTMLElement>('button.is-active') ?? form).focus());

  return form;
}

// --- little local builders --------------------------------------------------

/** Compact segmented choice (Role, Mode). */
function choiceSegment(options: string[], initial: string, onPick: (value: string) => void): HTMLElement {
  const seg = h('div', { class: 'segmented segmented--fill' });
  const buttons = options.map((opt) => {
    const btn = h('button', { class: `segmented-opt${opt === initial ? ' is-active' : ''}` }, opt);
    btn.addEventListener('click', () => {
      for (const b of buttons) b.classList.remove('is-active');
      btn.classList.add('is-active');
      onPick(opt);
    });
    return btn;
  });
  seg.append(...buttons);
  return seg;
}
