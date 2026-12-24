import { h, render } from '../../dom';
import type { AccountSummary, PlacementRunSummary, RankSummary } from '../../../../src/shared/contract';
import { bridge } from '../../bridge';
import { button, card, pill } from '../../components/primitives';
import { accountForm, accountSubline } from '../accountDetail';
import { accountRoleSummary } from '../../roleStatus';
import type { ViewContext } from '../view';
import { skeletonLines } from '../../components/skeleton';

/**
 * The last accounts/ranks/placements read the card painted. A Settings
 * re-render (any Coaching toggle refreshes the snapshot) rebuilds this card;
 * repainting from this at once — instead of a one-line "Loading…" stub — keeps
 * the card's height, so the content below it doesn't jump (#339).
 */
let cachedAccounts: { accounts: AccountSummary[]; ranks: RankSummary[]; placements: PlacementRunSummary[] } | null = null;

/**
 * The accounts you log matches against, one row each: who it is and the ranks
 * it holds. Everything you can change is on the account's own screen.
 */
export function accountsCard(ctx: ViewContext): HTMLElement {
  const body = h('div', { class: 'acct-rows' }, skeletonLines('Loading accounts', 4));
  // Readiness already picks a main account (most played, recently active) and
  // down-weights alts against it — this card just SHOWS that pick rather than
  // computing its own (W2). Null when no account leads by the required margin.
  const mainAccount = ctx.data.readiness.mainAccount;

  const reload = (): void => {
    void Promise.all([bridge.listAccounts(), bridge.getRanks(), bridge.getPlacements()])
      .then(([accounts, ranks, placements]) => paint(accounts, ranks, placements));
  };
  const open = (account: string): void => ctx.navigate('accountDetail', { account });

  /** Main first, then games descending, the Unknown bucket always last (W2) — never alphabetical or insertion order. */
  function sortAccounts(accounts: AccountSummary[]): AccountSummary[] {
    return [...accounts].sort((a, b) => {
      if (a.kind === 'unknown' && b.kind !== 'unknown') return 1;
      if (b.kind === 'unknown' && a.kind !== 'unknown') return -1;
      const aMain = a.label === mainAccount, bMain = b.label === mainAccount;
      if (aMain !== bMain) return aMain ? -1 : 1;
      return b.games - a.games;
    });
  }

  function paint(accounts: AccountSummary[], ranks: RankSummary[], placements: PlacementRunSummary[]): void {
    cachedAccounts = { accounts, ranks, placements };
    render(body, ...(accounts.length
      ? sortAccounts(accounts).map((a) => accountRow(a, ranks, placements))
      : [h('div', { class: 'hint' }, 'No accounts yet. Add one so you can pick it when logging a match.')]));
  }

  function accountRow(a: AccountSummary, ranks: RankSummary[], placements: PlacementRunSummary[]): HTMLElement {
    const chips = accountRoleSummary(a.label, ranks, placements);
    return h('button', { class: 'acct-nav', on: { click: () => open(a.label) } },
      h('span', { class: 'acct-nav-name' },
        h('span', { class: 'acct-nav-line' }, a.label,
          a.label === mainAccount
            ? pill('main', 'accent', { title: 'Readiness treats this as your main — most played, recently active. Games on other accounts move that read less.' })
            : null),
        h('span', { class: 'acct-nav-sub' }, accountSubline(a))),
      h('span', { class: 'acct-nav-value acct-role-summary' }, ...(chips.length
        ? chips.map((c) => h('span', { class: `acct-role-chip is-${c.tone}` }, c.text))
        : ['No rank yet'])),
      h('span', { class: 'acct-nav-chev', 'aria-hidden': 'true' }, '›'));
  }

  const addHost = h('div', null);
  const showAdd = (): void => {
    render(addHost, accountForm(null, open));
    addHost.querySelector('input')?.focus();
  };

  if (cachedAccounts) paint(cachedAccounts.accounts, cachedAccounts.ranks, cachedAccounts.placements);
  reload();
  return card({
    title: 'Accounts',
    info: mainAccount
      ? `The accounts you pick from when logging a match. Rank is tracked per role, per account; readiness weighs `
        + `games on your other accounts by how close their rank is to ${mainAccount}'s.`
      : 'The accounts you pick from when logging a match. Rank is tracked per role, per account.',
    actions: button('Add account', { variant: 'soft', onClick: showAdd }),
  }, addHost, body);
}
