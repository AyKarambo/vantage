/**
 * The practice-focus editor (Settings › Coaching, issue #321): whether Mental
 * and Review lead with your targets, which optional check-in questions are
 * asked, how long a focus choice sticks on Review, and how breaks between
 * games are detected. Applies immediately and re-renders, no toast — same as
 * the other Coaching editors.
 */
import { h } from '../dom';
import type { CoachingSettings } from '../../../src/shared/contract';
import { bridge } from '../bridge';
import { segmented, settingRow, toggleRow } from './primitives';
import type { ViewContext } from '../views/view';

const BREAK_PRESETS = [5, 10, 15, 20, 30];

/** `proFocus: false` hides the Pro-only practice-focus options; break detection and check-in questions stay free. */
export function coachingSettingsEditor(ctx: ViewContext, opts: { proFocus?: boolean } = {}): HTMLElement {
  const proFocus = opts.proFocus ?? true;
  const s = ctx.data.coachingSettings;
  const set = (patch: Partial<CoachingSettings>): void => {
    void bridge.setCoaching({ ...s, ...patch }).then(() => ctx.refresh());
  };
  const question = (key: keyof CoachingSettings['checkInQuestions'], label: string, hint: string): HTMLElement =>
    toggleRow({
      label, hint, on: s.checkInQuestions[key],
      onChange: (on) => set({ checkInQuestions: { ...s.checkInQuestions, [key]: on } }),
    });

  return h('div', { class: 'stack' },
    ...(proFocus ? [
      settingRow('Lead with my targets', segmented({
        options: [
          { value: 'auto', label: 'Auto' },
          { value: 'on', label: 'Always' },
          { value: 'off', label: 'Never' },
        ],
        value: s.practiceFocus,
        onChange: (practiceFocus) => set({ practiceFocus }),
      }), 'Mental and Review start with “did I do what I planned?”. Auto: while you have active targets.'),
      // Training session mode (issue #342): the switch itself lives in the
      // sidebar / Matches header; only its opt-in auto-reset is a setting.
      toggleRow({
        label: 'Leave Training when a new session starts',
        hint: 'Off: Training stays on until you switch it off.',
        on: s.trainingAutoReset,
        onChange: (trainingAutoReset) => set({ trainingAutoReset }),
      }),
      settingRow('Keep a chosen target for', segmented({
        options: [
          { value: 'game', label: 'this game' },
          { value: 'sitting', label: 'this session' },
          { value: 'sticky', label: 'until I change it' },
        ],
        value: s.focusStickiness,
        onChange: (focusStickiness) => set({ focusStickiness }),
      })),
    ] : []),
    settingRow('Breaks between games', segmented({
      options: [{ value: 'auto', label: 'Detect them' }, { value: 'manual', label: 'I mark them' }],
      value: s.breakDetection,
      onChange: (breakDetection) => set({ breakDetection }),
    })),
    s.breakDetection === 'auto'
      ? settingRow('A break is a pause of at least', segmented({
          options: BREAK_PRESETS.map((m) => ({ value: String(m), label: `${m} min` })),
          value: String(s.breakMinutes),
          onChange: (v) => set({ breakMinutes: Number(v) }),
        }))
      : null,
    question('sleep', 'Ask about sleep', 'Poor, OK or good — before a session.'),
    question('energy', 'Ask about energy', 'Foggy, OK or sharp.'),
    question('ate', 'Ask if you ate properly', 'Yes or no. None of these change your Readiness score.'),
  );
}
