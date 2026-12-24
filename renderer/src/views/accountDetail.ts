/**
 * One account: its ranks on the left, everything you can change about the picked
 * one on the right (the same layout as Focus). A detail screen like a match or a
 * target, so Back works from wherever it was opened, and nothing opens on top.
 *
 * Every write is followed by a fresh read rather than a patched local copy; the
 * dashboard is refreshed too, so the sidebar and the rank tile follow.
 */
import { h, render } from '../dom';
import type { AccountSummary, PlacementRunSummary, RankSummary, Role } from '../../../src/shared/contract';
import { TIERS } from '../../../src/core/rank';
import { bridge } from '../bridge';
import { button, card, confirmButton, select } from '../components/primitives';
import { field } from '../components/formField';
import { skeletonLines } from '../components/skeleton';
import { toast } from '../components/toast';
import { games, shortDate } from '../format';
import { ROLE_ORDER, roleStatus } from '../roleStatus';
import { store } from '../store';
import { placementCompleteForm } from '../app/placementComplete';
import { ROLE_NAME, rankAdjustmentForm } from '../app/rankAdjustment';
import { viewHead, type ViewContext } from './view';

const DIVISIONS = [5, 4, 3, 2, 1];
/** The queues every account can play; the 6v6 ones stay folded until they have a rank. */
const MAIN_ROLES: readonly Role[] = ['tank', 'damage', 'support', 'openQ'];

/** What an account is called under its name: its BattleTag, or why it is in the list at all. */
export function accountSubline(a: AccountSummary): string {
  const id = a.kind === 'configured' ? a.battleTag : a.kind === 'unknown' ? 'No captured BattleTag' : 'Detected, no name yet';
  return a.games ? `${id} · ${games(a.games)}` : id;
}

/**
 * The screen as built for one visit. A data refresh re-renders the view with the
 * same params object; handing back the same element keeps a half-typed rank.
 */
let visit: { params: ViewContext['params']; el: HTMLElement; reread: () => void } | null = null;

export function accountDetail(ctx: ViewContext): HTMLElement {
  if (visit?.params === ctx.params) visit.reread();
  else visit = { params: ctx.params, ...build(ctx.params.account ?? '') };
  return visit.el;
}

function build(account: string): { el: HTMLElement; reread: () => void } {
  const listHost = h('div', { class: 'split-list' }, skeletonLines('Loading account', 4));
  const detailHost = h('div', { class: 'split-detail', tabIndex: -1 });
  const headHost = h('div', null, viewHead(account, 'Ranks, placements and name'));
  const el = h('div', { class: 'view' }, headHost,
    card({ class: 'split-card' }, h('div', { class: 'split' }, listHost, detailHost)));

  let summary: AccountSummary | undefined;
  let ranks: RankSummary[] = [];
  let runs: PlacementRunSummary[] = [];
  let picked: Role | 'name' | 'delete' | null = null;
  /** The role page on the right and the status it was painted with; null while a step, name or delete page is up. */
  let shownRole: { role: Role; status: string; edited: boolean } | null = null;

  /** Fill the right side with a step of the picked entry, and move focus there: the clicked button is gone. */
  const step = (title: string, back: () => void, ...content: Array<Node | null>): void => {
    show(title, null, ...content);
    detailHost.prepend(h('button', { class: 'wiki-back acct-back', on: { click: back } }, '‹ Back'));
    detailHost.focus();
  };
  const show = (title: string, sub: string | null, ...content: Array<Node | null>): void => {
    shownRole = null;
    render(detailHost, h('div', { class: 'stack', style: { gap: '22px' } },
      h('div', null, h('div', { class: 'split-title' }, title), sub ? h('div', { class: 'u-dim' }, sub) : null),
      ...content));
  };

  const load = (): Promise<void> =>
    Promise.all([bridge.listAccounts(), bridge.getRanks(), bridge.getPlacements()]).then(([accounts, r, p]) => {
      summary = accounts.find((a) => a.label === account);
      ranks = r.filter((x) => x.account === account);
      runs = p.filter((x) => x.account === account);
      if (summary) render(headHost, viewHead(account, accountSubline(summary)));
    });
  /** Read fresh, then show `next`; a failed read says so instead of showing old numbers. */
  const loadThen = (next: () => void): void => {
    void load().then(() => {
      next();
      paintList();
      // The button that was pressed is gone after a write.
      if (document.activeElement === document.body) detailHost.focus({ preventScroll: true });
    }, () => {
      render(listHost);
      show('Could not read this account', null, h('div', { class: 'hint' }, 'Go back and open it again.'));
    });
  };
  // The refresh re-renders this screen, which re-reads the list on its own.
  const wroteThen = (next: () => void): void => { void store.refresh(); loadThen(next); };

  /** After a rename or removal this account no longer exists under its label. */
  const leave = (): void => { if (!store.goBack()) store.setView('settings'); };

  const runOf = (role: Role): PlacementRunSummary | undefined => runs.find((r) => r.role === role);
  const rankOf = (role: Role): RankSummary | undefined => ranks.find((r) => r.role === role);
  const statusOf = (role: Role): string => {
    const run = runOf(role);
    return roleStatus(rankOf(role), run && !run.completed ? run : undefined).text;
  };

  const tracked = (): Role[] => ROLE_ORDER.filter((role) => rankOf(role) || runOf(role));

  function paintList(): void {
    const known = tracked();
    const shown = known.length ? known : MAIN_ROLES;
    const others = ROLE_ORDER.filter((role) => !shown.includes(role));
    const row = (key: typeof picked, name: string, value: string, open: () => void, cls = ''): HTMLElement => {
      const on = key === picked;
      return h('button', {
        class: `split-row acct-row${on ? ' is-on' : ''}${cls}`, 'aria-pressed': String(on), 'data-key': key,
        on: { click: () => { open(); paintList(); listHost.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus(); } },
      }, h('span', { class: 'split-row-name' }, name), h('span', { class: 'u-muted' }, value));
    };
    const roleRow = (role: Role): HTMLElement => row(role, ROLE_NAME[role], statusOf(role), () => rolePage(role));
    const a = summary;
    render(listHost,
      ...shown.map(roleRow),
      h('details', { class: 'fold acct-more', open: others.some((role) => role === picked) || !!listHost.querySelector('details[open]') },
        h('summary', null, 'Other roles'), ...others.map(roleRow)),
      a ? h('div', { class: 'acct-manage' },
        a.kind === 'unknown' ? null : row('name', a.kind === 'configured' ? 'Name and BattleTag' : 'Give it a name', '', namePage),
        a.kind === 'configured' ? null : row('delete', `Delete ${matches(a.games)}`, '', () => deletePage(a), ' is-danger')) : null);
  }

  function rolePage(role: Role): void {
    picked = role;
    const rank = rankOf(role);
    const run = runOf(role);
    const openRun = run && !run.completed ? run : undefined;
    show(ROLE_NAME[role], statusOf(role),
      openRun ? null : section(rank ? 'Correct your rank' : 'Set your rank', rankForm(role, rank)),
      section('Placements', ...placementActions(role, run)),
      // A refund only moves a rank that exists, so an open run has nothing to offer it on.
      rank && !openRun
        ? section('Cheater refund', action('Add a refund', 'Overwatch banned a cheater from one of your matches and gave back rank %.', () => refundPage(role)))
        : null,
    );
    shownRole = { role, status: statusOf(role), edited: false };
  }

  /** Set or replace the rank logged matches move from, seeded with the one tracked now. */
  function rankForm(role: Role, rank: RankSummary | undefined): HTMLElement {
    const state = { tier: rank?.tier ?? 'Gold', division: rank?.division ?? 3, pct: rank ? String(Math.round(rank.progressPct)) : '' };
    return h('div', { class: 'stack', style: { gap: '12px' }, on: { input: () => { if (shownRole) shownRole.edited = true; } } },
      h('div', { class: 'acct-rank-form' },
        field('Tier', select(TIERS.map((t) => ({ value: t, label: t })), state.tier, (v) => (state.tier = v))),
        field('Division', select(DIVISIONS.map((d) => ({ value: String(d), label: String(d) })), String(state.division), (v) => (state.division = Number(v)))),
        field('% into it', h('input', {
          class: 'vt-input num', type: 'number', step: '1', value: state.pct, placeholder: '0',
          'aria-label': '% into the division',
          on: { input: (e) => (state.pct = (e.target as HTMLInputElement).value) },
        }))),
      h('div', { class: 'hint' }, 'Your matches move it from here. Use a negative % while the game protects your rank.'),
      h('div', null, button('Save rank', {
        variant: 'primary',
        onClick: () => void bridge.setRankAnchor({ account, role, tier: state.tier, division: state.division, progressPct: Number(state.pct) || 0 })
          .then(() => { toast(`Rank saved for ${ROLE_NAME[role]}.`); wroteThen(() => rolePage(role)); }),
      })),
    );
  }

  /** Exactly the placement controls this track's state allows. */
  function placementActions(role: Role, run: PlacementRunSummary | undefined): Node[] {
    const back = (): void => rolePage(role);
    const reset = (): Promise<unknown> => bridge.resetPlacementRun({ account, role });
    const cancel = (): Promise<unknown> => bridge.cancelPlacementRun({ account, role });
    const guarded = (label: string, confirmLabel: string, hint: string, confirmTitle: string, write: () => Promise<unknown>): HTMLElement =>
      actionLine(hint, confirmButton({
        label, confirmLabel, confirmTitle, variant: 'ghost',
        onConfirm: (disarm) => void write().then(() => wroteThen(back)).catch(() => disarm()),
      }));

    if (!run) {
      return [
        action('Start now', 'Your next 10 competitive matches count as placements.',
          () => void bridge.startPlacementRun({ account, role }).then(() => started(role))),
        action('Start from an earlier match…', 'For when you had already begun.', () => backdatePage(role, false)),
      ];
    }
    if (!run.completed) {
      return [
        run.awaitingRank
          ? h('div', null, button('Confirm revealed rank', { variant: 'primary', onClick: () => revealPage(role) }))
          : action('Finish early', 'Enter the rank Overwatch shows you now.', () => revealPage(role)),
        action('Change start match…', 'For a run that began too late or on the wrong game.', () => backdatePage(role, true)),
        guarded('Start over', 'Count again from match 1?', 'Counts the same matches again from the run’s first one.',
          'Restarts the run from its own first match. Can’t be undone.', reset),
        guarded('Cancel run', 'Remove this run?', 'The matches count as normal games again and your old rank comes back.',
          'Removes this run and restores the rank from before it. Can’t be undone.', cancel),
      ];
    }
    return [
      run.drifted
        ? action('Recount', 'The matches this run counted have changed since it finished.',
            () => void bridge.recountPlacementRun({ account, role }).then(() => wroteThen(back)))
        : null,
      guarded('Redo placements', 'Undo the confirmed rank?', 'Opens the run again, for when the result was wrong.',
        'Undoes the confirmed rank and reopens this run from match 1. Can’t be undone.', reset),
      guarded('Remove placements', 'Undo the confirmed rank?', 'For when these matches were never placements.',
        'Undoes the confirmed rank and removes this run; its matches count as normal games again. Can’t be undone.', cancel),
    ].filter((n) => n !== null);
  }

  /** A run started on already-played matches can be complete at once, so ask for the rank right away. */
  function started(role: Role): void {
    wroteThen(() => (runOf(role)?.awaitingRank ? revealPage(role) : rolePage(role)));
  }

  /**
   * Pick the logged match that was placement 1. The list comes from the dashboard
   * snapshot: a run can only start from a match recent enough to be in view anyway.
   */
  function backdatePage(role: Role, replacesRun: boolean): void {
    const rows = (store.get().data?.matches ?? [])
      .filter((m) => m.account === account && m.role === role)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 15);
    step('Which match was your first placement?', () => rolePage(role),
      h('div', { class: 'hint' }, replacesRun
        ? 'This moves the start of the run you have. Predicted ranks you entered stay on their matches.'
        : 'That match and every later one count toward the run. Cancelling the run brings your old rank back.'),
      rows.length
        ? h('div', { class: 'acct-rows' }, ...rows.map((m) => matchRow(m.map, `${m.result} · ${shortDate(m.timestamp)}`,
            () => void bridge.startPlacementRun({ account, role, fromMatchId: m.matchId }).then(() => started(role)))))
        : null,
      h('div', { class: 'hint' }, rows.length
        ? 'Match missing? Set the time range at the top of the dashboard to a longer one.'
        : 'No matches here for this role in the time range set on the dashboard.'),
    );
  }

  function revealPage(role: Role): void {
    const suggestion = runOf(role)?.latestPrediction;
    step(`Your new ${ROLE_NAME[role]} rank`, () => rolePage(role),
      placementCompleteForm({
        account, role, ...(suggestion ? { suggestion } : {}),
        onDone: () => wroteThen(() => rolePage(role)),
        onCancel: () => rolePage(role),
      }));
  }

  function refundPage(role: Role): void {
    const back = (): void => loadThen(() => rolePage(role));
    step(`Cheater refund for ${ROLE_NAME[role]}`, back, rankAdjustmentForm({ account, role, lockTrack: true }, back));
  }

  function namePage(): void {
    const a = summary;
    if (!a) return;
    picked = 'name';
    show(a.kind === 'configured' ? 'Name and BattleTag' : 'Give it a name', null,
      accountForm(a, leave),
      a.kind === 'configured'
        ? section('Remove', action('Forget name', 'Its matches stay and show under the BattleTag again.', () => forget(a)))
        : null,
    );
  }

  /** Undo instead of a confirm: putting the name back is one save. */
  function forget(a: AccountSummary): void {
    void bridge.deleteAccount(a.battleTag).then(() => {
      leave();
      void store.refresh();
      toast(`Forgot the name “${a.label}”.`, {
        action: { label: 'Undo', run: () => void bridge.saveAccount({ battleTag: a.battleTag, label: a.label }).then(() => { void store.refresh(); }) },
      });
    });
  }

  /** The one step here that can't be undone, so it says what goes before it asks. */
  function deletePage(a: AccountSummary): void {
    const from = a.kind === 'unknown' ? 'without a captured BattleTag' : `played on ${a.label}`;
    picked = 'delete';
    show(`Delete ${matches(a.games)}?`, null,
      h('div', null, `This deletes every match ${from} and the ranks set for it. It can’t be undone.`),
      h('div', null,
        button(`Delete ${matches(a.games)}`, {
          variant: 'danger',
          onClick: () => void bridge.deleteDetectedAccount(a.battleTag).then(() => {
            leave();
            // Never leave the dashboard filtered to an account that is gone.
            if (store.get().filters.account === a.battleTag) store.setFilters({ account: 'all' });
            else void store.refresh();
          }),
        })));
  }

  // Start on the first track that wants an answer, else the first one there is.
  loadThen(() => rolePage(runs.find((r) => r.awaitingRank)?.role ?? tracked()[0] ?? MAIN_ROLES[0]));
  // A match landed or an Undo ran: the page on the right must not keep the old rank, or saving
  // it would write that back. What the player is typing stays.
  const reread = (): void => {
    void load().then(() => {
      if (shownRole && !shownRole.edited && statusOf(shownRole.role) !== shownRole.status) rolePage(shownRole.role);
      paintList();
    }, () => {});
  };
  return { el, reread };
}

/** BattleTag and display name, to add an account or change one. A detected account's BattleTag is fixed: its history is filed under it. */
export function accountForm(a: AccountSummary | null, onSaved: (label: string) => void): HTMLElement {
  const tag = h('input', { class: 'vt-input', type: 'text', value: a?.battleTag ?? '', placeholder: 'You#1234', 'aria-label': 'BattleTag' }) as HTMLInputElement;
  const name = h('input', { class: 'vt-input', type: 'text', value: a?.kind === 'configured' ? a.label : '', 'aria-label': 'Display name' }) as HTMLInputElement;
  const save = (): void => {
    const battleTag = tag.value.trim();
    if (!battleTag) { tag.focus(); return; }
    const label = name.value.trim() || battleTag;
    void bridge.saveAccount({ battleTag, label, ...(a?.kind === 'configured' ? { previousBattleTag: a.battleTag } : {}) }).then(() => {
      toast(`Saved ${label}.`);
      onSaved(label);
      void store.refresh();
    });
  };
  return h('div', {
    class: 'acct-form',
    on: { keydown: (e) => { if ((e as KeyboardEvent).key === 'Enter' && e.target instanceof HTMLInputElement) save(); } },
  },
    a?.kind === 'unlabeled' ? null : field('BattleTag', tag),
    field('Display name (optional)', name),
    button(a ? 'Save' : 'Add account', { variant: 'primary', onClick: save }));
}

const matches = (n: number): string => `${n} ${n === 1 ? 'match' : 'matches'}`;

function section(title: string, ...content: Node[]): HTMLElement {
  return h('div', { class: 'stack', style: { gap: '10px' } }, h('div', { class: 'field-label' }, title), ...content);
}

function matchRow(name: string, value: string, run: () => void): HTMLElement {
  return h('button', { class: 'split-row acct-row', on: { click: run } },
    h('span', { class: 'split-row-name' }, name), h('span', { class: 'u-muted' }, value));
}

function action(label: string, hint: string, run: () => void): HTMLElement {
  return actionLine(hint, button(label, { variant: 'ghost', onClick: run }));
}

function actionLine(hint: string, control: HTMLElement): HTMLElement {
  return h('div', { class: 'acct-action' }, h('div', { class: 'hint' }, hint), control);
}
