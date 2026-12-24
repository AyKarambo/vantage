/**
 * Players — the browsable directory of everyone you have met, searchable and
 * sortable, scoped by the filter bar.
 *
 * The mirror image of `playerHistory`, which it opens: THIS screen answers "who
 * did I meet in this range?", the drill-down answers "what is my complete record
 * with this person?". The two counts legitimately differ, so both screens say
 * which they show, in the same words, before the user gets there.
 *
 * Sorting, searching and capping all happen on MAIN, over the full matched set
 * (see `core/playerIndex` selectPlayers). The renderer never re-sorts: sorting a
 * capped page would answer "the most recent among your 200 most-played-with",
 * with no visible tell that the row you wanted was cut before the sort ran.
 */
import { h, must, render } from '../dom';
import type { PlayerList, PlayerListRow, PlayerRelation, PlayerSortKey } from '../../../src/shared/contract';
import { bridge } from '../bridge';
import { relTime, RELATION_LABEL } from '../format';
import { button, card, chip, emptyState } from '../components/primitives';
import { dataTable, type Column } from '../components/table';
import { prefs } from '../prefs';
import { wrColor } from '../theme';
import { scopeCaption, viewHead, type ViewContext } from './view';
import { decided, winrateOf } from '../../../src/core/analytics';
import { skeletonLines } from '../components/skeleton';

/** The minimum-games chip steps, mirroring the Heroes screen's idiom. */
const MIN_GAMES_STEPS = [1, 2, 5, 10] as const;
/** Relation chip steps (M6) — "who have I only ever faced" / "who was on my team". */
const RELATION_STEPS: ReadonlyArray<{ value: PlayerRelation; label: string }> = [
  { value: 'any', label: 'Any' },
  { value: 'with', label: 'Played with' },
  { value: 'vs', label: 'Played against' },
];
const SORT_KEYS: readonly PlayerSortKey[] = ['name', 'games', 'with', 'vs', 'lastSeen'];
/** How long typing must pause before a keystroke costs a round trip. */
const SEARCH_DEBOUNCE_MS = 200;

/**
 * View-local state, deliberately module-level.
 *
 * Every other view is a pure function of `ctx`, and this one is not: `render()`
 * is `replaceChildren`, so routing a keystroke through `store.rerender()` would
 * destroy the focused `<input>` and the caret with it. The search box therefore
 * has to own its text and repaint only its own table host — the palette's
 * pattern. The cost is that two Players views could not coexist, which the
 * router makes impossible anyway.
 */
let search = '';
/** The last `ctx.params.search` value already applied to `search` above — so a
 *  seed (M5, from the command palette's "Find player on Players") only ever
 *  overwrites the box ONCE per distinct navigation, never fighting a later
 *  edit or clear the player makes themselves on a background re-render. */
let seededSearchParam: string | undefined;
let payload: PlayerList | null = null;
let payloadKey = '';
/** Monotonic request id; only the newest response may paint. */
let seq = 0;
let debounce: ReturnType<typeof setTimeout> | undefined;

/** The persisted sort, validated — localStorage is untrusted input. */
function restoreSort(): { key: PlayerSortKey; dir: 1 | -1 } {
  const saved = prefs.get('playerSort');
  const key = SORT_KEYS.find((k) => k === saved?.key);
  return key ? { key, dir: saved!.dir === 1 ? 1 : -1 } : { key: 'games', dir: -1 };
}

function minGamesPref(): number {
  const n = prefs.get('minPlayerGames');
  return MIN_GAMES_STEPS.find((s) => s === n) ?? 1;
}

function relationPref(): PlayerRelation {
  const r = prefs.get('playerRelation');
  return RELATION_STEPS.some((s) => s.value === r) ? r! : 'any';
}

/** The header tooltip on both With you/Against you columns (M6) — states the exact sort/sink rule `RANKERS`'s `winrateOf` actually applies, since the column looks like it sorts by win COUNT. */
const WL_SORT_TITLE = 'Sorted by winrate; players with no decided games sink to the bottom';

const wl = (w: { wins: number; losses: number }): HTMLElement => {
  const n = decided(w);
  if (!n) return h('span', { class: 'u-muted', title: 'No decided games on that side.' }, '–');
  return h('span', { style: { color: wrColor(w.wins / n) } },
    `${w.wins}W ${w.losses}L `,
    // M6: the raw W/L above is tinted, but the exact rate the column actually
    // SORTS by ("52%") stayed invisible — a 9W 7L row and an 8W 6L row read
    // as roughly the same colour despite sorting apart.
    h('span', { class: 'u-dim num' }, `· ${Math.round((w.wins / n) * 100)}%`),
  );
};

/** Keys of the players tagged as friends — refreshed each time the view is built. */
let friendKeys: ReadonlySet<string> = new Set();

function columns(): Array<Column<PlayerListRow>> {
  // `get` is inert here — `onSort` bypasses dataTable's local sorting entirely —
  // but it returns the same quantity `selectPlayers` ranks by (a winrate for the
  // record columns, not a win count), so a future caller that did sort locally
  // would at least get the same order rather than a subtly different one.
  const rate = winrateOf;
  return [
    {
      key: 'name', label: 'Player', get: (r) => r.name,
      render: (r) => h('span', null,
        friendKeys.has(r.key)
          ? h('span', { class: 'friend-star', title: 'Tagged as a friend', style: { marginRight: '5px' } }, '★')
          : null,
        r.name,
        r.ambiguous
          ? h('span', {
              class: 'u-dim',
              style: { marginLeft: '6px' },
              title: 'More than one BattleTag is folded into this name — players are matched by the name before the #.',
            }, '⚠')
          : null,
      ),
    },
    { key: 'games', label: 'Games together', get: (r) => r.games },
    { key: 'with', label: h('span', { title: WL_SORT_TITLE }, RELATION_LABEL.with.long), get: (r) => rate(r.sameTeam), render: (r) => wl(r.sameTeam) },
    { key: 'vs', label: h('span', { title: WL_SORT_TITLE }, RELATION_LABEL.against.long), get: (r) => rate(r.enemyTeam), render: (r) => wl(r.enemyTeam) },
    {
      key: 'lastSeen', label: 'Last seen', get: (r) => r.lastSeen,
      render: (r) => h('span', null,
        relTime(r.lastSeen),
        // M6: the relation of the newest game with a known team — absent when
        // no shared game ever reported one, never a guess.
        r.lastSameTeam != null
          ? h('span', {
              class: 'u-dim', style: { marginLeft: '5px' },
              title: r.lastSameTeam ? 'On your team last time' : 'Against you last time',
            }, r.lastSameTeam ? RELATION_LABEL.with.short : RELATION_LABEL.against.short)
          : null,
      ),
    },
  ];
}

export function players(ctx: ViewContext): HTMLElement {
  if (ctx.params.search != null && ctx.params.search !== seededSearchParam) {
    seededSearchParam = ctx.params.search;
    search = ctx.params.search;
  }

  // A pending keystroke belongs to the view instance that scheduled it. Without
  // this, its `load()` still bumps the shared `seq` after the new instance has
  // started its own request, so the new response is discarded as superseded and
  // the screen stays on "Loading players…" until something else triggers a load.
  if (debounce) { clearTimeout(debounce); debounce = undefined; }

  // The shell rebuilds the whole view on every new snapshot — a background
  // refresh, a tracked match, the window-focus refetch — which replaces the
  // input node and drops the caret mid-typing. The factory runs BEFORE
  // `replaceChildren`, so the outgoing input is still the active element here:
  // read its caret now and restore it once the new node is mounted.
  const outgoing = document.activeElement;
  const hadFocus = outgoing instanceof HTMLInputElement && outgoing.classList.contains('search-input');
  const caret = hadFocus ? outgoing.selectionStart : null;

  const host = h('div', { class: 'view view--fill' });
  // A flex column like the card around it, so `.view--fill .table-wrap` can
  // shrink to the space left and scroll — as a plain block it took the table's
  // full height and the card's overflow:hidden cut off the last rows.
  const tableHost = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: '0' } },
    skeletonLines('Loading players', 8));
  const footNote = h('div', { class: 'hint', style: { marginTop: '8px' } });
  let sort = restoreSort();
  let minGames = minGamesPref();
  let relation = relationPref();

  const searchInput = h('input', {
    class: 'search-input',
    type: 'search',
    placeholder: 'Search a player…',
    value: search,
    'aria-label': 'Search players by name',
  }) as HTMLInputElement;
  searchInput.addEventListener('input', () => {
    search = searchInput.value;
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => void load(), SEARCH_DEBOUNCE_MS);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (debounce) clearTimeout(debounce);
    void load();
  });

  const chipRow = h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } });
  function paintChips(): void {
    render(chipRow,
      h('span', { class: 'u-dim', style: { fontSize: 'var(--fs-caption)' } }, 'min. games'),
      ...MIN_GAMES_STEPS.map((n) => chip(`${n}+`, minGames === n, () => {
        minGames = n;
        prefs.set('minPlayerGames', n);
        paintChips();
        void load();
      })),
    );
  }
  paintChips();

  // M6: "who have I only ever faced" / "who was on my team" — filters d.matches
  // server-side (selectPlayers), same round-trip as min. games, not a client
  // narrowing of the already-capped page.
  const relationChipRow = h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } });
  function paintRelationChips(): void {
    render(relationChipRow,
      ...RELATION_STEPS.map((s) => chip(s.label, relation === s.value, () => {
        relation = s.value;
        prefs.set('playerRelation', s.value);
        paintRelationChips();
        void load();
      })),
    );
  }
  paintRelationChips();

  const head = viewHead('Players', 'Loading…', h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' } }, relationChipRow, chipRow, searchInput));
  const scopeNote = h('div', { class: 'hint', style: { margin: '0 0 12px' } });

  render(host, head, scopeNote, card({ class: 'card--flush', style: { padding: '4px 10px 10px' } }, tableHost, footNote));

  // Friend stars are decoration on rows main already ranked: repaint, never refetch.
  void bridge.friends().then((f) => {
    friendKeys = new Set(f.map((x) => x.key));
    // Only a payload that already answers THIS view's request — repainting a
    // cached list from another filter scope would undo load()'s dimming.
    if (payload && payloadKey === requestKey() && host.isConnected) paint(payload);
  });

  /**
   * Everything that changes what the list should contain. `generatedAt` is in
   * the key so a newly tracked match forces a refetch, while navigating away and
   * back on the same snapshot costs nothing.
   */
  const requestKey = (): string =>
    JSON.stringify([ctx.data.generatedAt, ctx.data.filters, search, minGames, relation, sort.key, sort.dir]);

  async function load(): Promise<void> {
    const key = requestKey();
    const mine = ++seq;
    if (payload && payloadKey === key) { paint(payload); return; }
    // Dim rather than blank: typing must never flash an empty table.
    tableHost.style.opacity = payload ? '0.55' : '1';
    try {
      const p = await bridge.playerList({
        filters: ctx.data.filters, search, minGames, relation, sort: sort.key, dir: sort.dir,
      });
      if (mine !== seq || !host.isConnected) return;
      payload = p;
      payloadKey = key;
      paint(p);
    } catch {
      if (mine !== seq || !host.isConnected) return;
      tableHost.style.opacity = '1';
      render(footNote, h('button', {
        class: 'stale-link',
        on: { click: () => void load() },
      }, "⚠ Couldn't refresh the player list — retry"));
    }
  }

  function paint(p: PlayerList): void {
    tableHost.style.opacity = '1';
    const scope = scopeCaption(p.scope, ctx.data.options.seasons);
    must('.view-sub', head).textContent =
      `${p.totalInScope.toLocaleString()} ${p.totalInScope === 1 ? 'player' : 'players'} met in this filter scope · ${scope}`;
    // The scope (role/season/account) is already stated once in the subtitle
    // above ('N players met in this filter scope · {scope}') — restating it
    // here too was the exact repetition K7 flagged; this note now says only
    // the one thing the subtitle doesn't.
    render(scopeNote,
      'Opening a player shows their complete all-time record, which the filters never touch.',
      // M6: the per-row ⚠ only ever explained itself on hover — named here
      // too, once, whenever at least one visible row actually carries it.
      p.rows.some((r) => r.ambiguous)
        ? h('span', null, '  ', h('span', { class: 'u-dim' }, '⚠'), ' = more than one BattleTag shares this name.')
        : null,
    );

    const empty = emptyBranch(p);
    if (empty) {
      render(tableHost, empty);
      render(footNote);
      return;
    }

    render(tableHost, dataTable({
      columns: columns(),
      rows: p.rows,
      // From the ECHO, never local state — the arrow cannot point at a column
      // the rows are not actually ordered by, not even for one frame.
      initialSort: { key: p.sort, dir: p.dir },
      onSort: (next) => {
        sort = { key: SORT_KEYS.find((k) => k === next.key) ?? 'games', dir: next.dir };
        prefs.set('playerSort', sort);
        void load();
      },
      onRowClick: (row) => ctx.navigate('playerHistory', { playerName: row.name }),
    }));
    render(footNote, h('span', null, p.matched > p.rows.length
      ? `Showing the top ${p.rows.length} of ${p.matched.toLocaleString()} matching players. The search, `
        + `the minimum and the sorting all run over all ${p.matched.toLocaleString()} — this is the real `
        + `top ${p.rows.length}, not the first ${p.rows.length}.`
      : `All ${p.matched.toLocaleString()} matching ${p.matched === 1 ? 'player' : 'players'} shown.`));
  }

  /**
   * The empty states, in order of what the user can do about them. Rendered into
   * `tableHost` only, so the search box and chips stay mounted and focused.
   */
  function emptyBranch(p: PlayerList): HTMLElement | null {
    if (p.rows.length) return null;
    const wrap = (...kids: Array<Node | string | null>): HTMLElement =>
      h('div', { style: { padding: '18px 4px' } }, ...kids);

    if (!ctx.data.hasRealHistory && !ctx.data.isSample) {
      return wrap(
        emptyState('No matches tracked yet.'),
        h('div', { class: 'hint', style: { margin: '8px 0' } },
          'Player names come from the scoreboard the game shows at the end of a match, so they appear '
          + 'once Vantage has tracked a live game.'),
        button('Log a match', { variant: 'soft', onClick: () => ctx.openLogMatch() }),
      );
    }
    if (p.scannedGames === 0) {
      return wrap(
        emptyState('No games in this filter scope.'),
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px' } },
          ctx.data.filters.days !== 'all'
            ? button('Show all time', { variant: 'soft', onClick: () => ctx.setFilter({ days: 'all' }) })
            : null,
          button('Reset filters', { variant: 'ghost', onClick: () => ctx.setFilter({ role: 'all', days: 'all' }) }),
        ),
      );
    }
    if (p.gamesWithRoster === 0) {
      // Must never read as "you've met nobody" — and there is nothing to click.
      return wrap(
        emptyState(`No player names in these ${p.scannedGames.toLocaleString()} games.`),
        h('div', { class: 'hint', style: { marginTop: '8px' } },
          'Rosters come from the live game feed — hand-logged matches, imports and older captures '
          + "don't carry one. Newly tracked matches will fill this in."),
      );
    }
    if (p.totalInScope === 0) {
      return wrap(emptyState('The games in this scope reported a scoreboard with no player names.'));
    }
    if (!p.appliedSearch) {
      return wrap(
        emptyState(`No player has ${p.appliedMinGames}+ games with you in this scope — `
          + `${p.totalInScope.toLocaleString()} met in total.`
          + (p.appliedRelation !== 'any' ? ` The "${RELATION_STEPS.find((s) => s.value === p.appliedRelation)!.label}" filter is also applied.` : '')),
        h('div', { style: { marginTop: '10px', display: 'flex', gap: '8px' } },
          button('Show 1+', {
            variant: 'soft',
            onClick: () => { minGames = 1; prefs.set('minPlayerGames', 1); paintChips(); void load(); },
          }),
          p.appliedRelation !== 'any'
            ? button('Show any relation', { variant: 'ghost', onClick: () => { relation = 'any'; prefs.set('playerRelation', 'any'); paintRelationChips(); void load(); } })
            : null,
        ),
      );
    }
    return wrap(
      emptyState(`No player matching “${p.appliedSearch}” in this scope.`
        + (p.appliedMinGames > 1 ? ` The ${p.appliedMinGames}+ minimum is also applied.` : '')
        + (p.appliedRelation !== 'any' ? ` The "${RELATION_STEPS.find((s) => s.value === p.appliedRelation)!.label}" filter is also applied.` : '')),
      h('div', { class: 'hint', style: { margin: '8px 0' } },
        'Search matches the name before the # — Nova#1111 and Nova#2222 are the same player here.'),
      h('div', { style: { display: 'flex', gap: '8px' } },
        button('Clear search', {
          variant: 'soft',
          onClick: () => { search = ''; searchInput.value = ''; void load(); },
        }),
        p.appliedMinGames > 1
          ? button('Show 1+', {
              variant: 'ghost',
              onClick: () => { minGames = 1; prefs.set('minPlayerGames', 1); paintChips(); void load(); },
            })
          : null,
        p.appliedRelation !== 'any'
          ? button('Show any relation', {
              variant: 'ghost',
              onClick: () => { relation = 'any'; prefs.set('playerRelation', 'any'); paintRelationChips(); void load(); },
            })
          : null,
        // Never say "you've never met them" — they may well be outside the scope.
        ctx.data.filters.days !== 'all' || ctx.data.filters.role !== 'all'
          ? button('Search all time', {
              variant: 'ghost',
              onClick: () => ctx.setFilter({ role: 'all', days: 'all' }),
            })
          : null,
      ),
    );
  }

  // After the shell mounts this tree (the factory returns first, `render`
  // replaces the children right after), put the caret back where it was.
  if (hadFocus) {
    setTimeout(() => {
      if (!host.isConnected) return;
      searchInput.focus();
      const at = caret ?? searchInput.value.length;
      searchInput.setSelectionRange(at, at);
    }, 0);
  }

  void load();
  return host;
}
