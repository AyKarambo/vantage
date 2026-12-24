/**
 * The break-reminder on/off + threshold editor, shared by the Mental screen
 * (inline, where the stat lives) and the Settings screen (the canonical
 * settings home). Changes apply immediately and re-render (no toast).
 */
import { h } from '../dom';
import type { BreakReminderSettings } from '../../../src/shared/contract';
import { bridge } from '../bridge';
import { select, settingRow, toggleRow } from './primitives';
import type { ViewContext } from '../views/view';

export function breakReminderEditor(ctx: ViewContext): HTMLElement {
  const r = ctx.data.breakReminder;

  // Applies instantly and re-renders; no toast (settings toasts were distracting).
  const set = (patch: Partial<BreakReminderSettings>): void => {
    void bridge.setBreakReminder({ ...r, ...patch }).then(() => {
      ctx.refresh();
    });
  };

  const thresholdSelect = select(
    [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} loss${n === 1 ? '' : 'es'}` })),
    String(r.afterLosses),
    (v) => set({ afterLosses: Number(v) }),
  );
  thresholdSelect.disabled = !r.enabled;

  return h('div', { class: 'stack' },
    toggleRow({
      label: 'Remind me to take a break',
      // Says what actually happens on trigger — a Windows notification, not anything inside the app (S10).
      hint: 'A Windows notification when you lose several games in a row.',
      on: r.enabled, onChange: () => set({ enabled: !r.enabled }),
    }),
    settingRow('Losses in a row', thresholdSelect),
  );
}
