/**
 * The in-game quick-log overlay's page — the dashboard bundle loaded with
 * `?overlay=1` into a window Overwolf's overlay package draws over the game
 * (src/main/overlay). It is a between-matches tool: no live data, no routes,
 * just the two forms you'd otherwise alt-tab for — Review for a tracked game
 * that needs your read, Log match for one you add by hand. Log match never opens
 * by itself: the game you just played may not have been recorded yet.
 *
 * It reuses `review()` and `openLogMatch()` as they are. Only what would leak
 * into the dashboard is cut: no navigation and no filter changes (filters
 * persist), and Esc / ✕ hide the overlay through their own channel, never the
 * dashboard's window controls.
 */
import { h, render } from '../dom';
import { bridge } from '../bridge';
import { store } from '../store';
import { gradedThisSession } from '../reviews';
import { button, emptyState } from '../components/primitives';
import { overlayOpen } from '../components/overlay';
import { review } from '../views/review';
import type { ViewContext } from '../views/view';
import { openLogMatch } from './log-match';

export class OverlayApp {
  constructor(private readonly mount: HTMLElement) {
    store.subscribe(() => this.paint());
    void store.refresh();
    // The pipeline may record a game while the overlay is open — keep the inbox current.
    const refresh = (): void => void store.refresh();
    bridge.onGameLogged(refresh);
    bridge.onPendingChanged(refresh);
    bridge.onDataChanged(refresh);
    // Esc closes the overlay, unless a form is open — that handles its own Esc (discard guard).
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !overlayOpen()) bridge.window.hideOverlay();
    });
    this.paint();
  }

  private context(): ViewContext {
    return {
      data: store.get().data!,
      params: {},
      navigate: () => {},
      openLogMatch: () => openLogMatch(this.context()),
      setFilter: () => {},
      refresh: () => void store.refresh(),
    };
  }

  private paint(): void {
    const data = store.get().data;
    const pending = data?.reviewInbox.some((m) => !gradedThisSession.has(m.matchId)) ?? false;
    render(this.mount,
      h('div', { class: 'qlog' },
        h('div', { class: 'qlog-head' },
          h('span', { class: 'qlog-title' }, 'Vantage · Quick log'),
          data ? button('Log a match', { onClick: () => openLogMatch(this.context()) }) : null,
          button('Close (Esc)', { variant: 'ghost', onClick: () => bridge.window.hideOverlay() }),
        ),
        h('div', { class: 'qlog-body' },
          !data ? h('div', { class: 'hint' }, 'Loading…')
            : pending ? review(this.context())
              : emptyState({ title: 'Nothing to review', body: 'Every tracked game is graded. Log a match by hand if you played one Vantage didn’t see.' }),
        ),
      ),
    );
  }
}
