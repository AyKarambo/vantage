import { h, render } from '../../dom';
import { card, segmented, settingRow, toggleRow } from '../../components/primitives';
import { inlineLink } from '../../components/inlineLink';
import { breakReminderEditor } from '../../components/breakReminderEditor';
import { readinessSettingsEditor } from '../../components/readinessSettingsEditor';
import { stalenessEditor } from '../../components/stalenessEditor';
import { sessionSettingsEditor } from '../../components/sessionSettingsEditor';
import { coachingSettingsEditor } from '../../components/coachingSettingsEditor';
import { gradingSettingsEditor } from '../../components/gradingSettingsEditor';
import { getWinrateScheme, setWinrateScheme } from '../../theme';
import { WINRATE_SCHEME_OPTIONS, type WinrateScheme } from '../../winrateScheme';
import { getDensity, setDensity, DENSITY_OPTIONS, type Density } from '../../density';
import { prefs, DEFAULT_SUGGESTED_HEROES, clampSuggestedHeroCount, LOG_FIELD_LABELS, pinnedLogFields, setLogFieldPinned, type LogFieldKey, type PinSurface } from '../../prefs';
import { store, type SettingsSection, type ViewId } from '../../store';
import type { ViewContext } from '../view';
import { proCard } from './pro';
import { accountsCard } from './accounts';
import { appBehaviorCard } from './appBehavior';
import { diagnosticsCard } from './diagnostics';
import { dataLocationCard } from './dataLocation';
import { importCard } from './importCard';
import { masterDataTab } from './masterData';

/** One heading with its rows, plus a jump to the screen the rows change. */
function group(ctx: ViewContext, title: string, rows: HTMLElement, jump?: { label: string; view: ViewId }): HTMLElement {
  return h('div', { class: 'setting-group' },
    h('div', { class: 'setting-group-head' }, title,
      jump ? inlineLink(jump.label, { onClick: () => ctx.navigate(jump.view) }) : null),
    rows);
}

/**
 * Quick Log preferences: how many "most played" heroes the Log Match hero
 * picker shortlists before falling back to search. Client-side only (no
 * bridge round-trip) — the card re-reads the live value each time it opens.
 */
function quickLogCard(ctx: ViewContext): HTMLElement {
  const value = prefs.get('suggestedHeroCount') ?? DEFAULT_SUGGESTED_HEROES;
  const input = h('input', {
    class: 'vt-input mono', type: 'number', min: '3', max: '15', step: '1',
    value: String(value),
    style: { width: '70px' },
  }) as HTMLInputElement;
  input.addEventListener('change', () => {
    const n = clampSuggestedHeroCount(Number(input.value) || DEFAULT_SUGGESTED_HEROES);
    input.value = String(n);
    prefs.set('suggestedHeroCount', n);
  });
  // "Always show": which optional fields Log match shows up front, and which
  // ones Review asks as a step of their own — the rest wait behind "More details".
  // Review's list is the same setting as "Customize steps" on the Review card.
  const keys = (Object.keys(LOG_FIELD_LABELS) as LogFieldKey[]).filter((k) => k !== 'targets' || ctx.data.pro.full);
  const pinsList = (surface: PinSurface): HTMLElement => {
    const host = h('div', { class: 'stack', style: { gap: '8px' } });
    const paint = (): void => {
      const pinned = pinnedLogFields(surface);
      render(host, ...keys.map((k) => toggleRow({
        label: LOG_FIELD_LABELS[k], on: pinned.has(k), onChange: (on) => { setLogFieldPinned(k, on, surface); paint(); },
      })));
    };
    paint();
    return host;
  };
  return card({ title: 'Quick Log' },
    group(ctx, 'Hero picker', settingRow('Most-played heroes to suggest', input)),
    group(ctx, 'Always show in Log match', pinsList('log')),
    group(ctx, 'Steps in Review', pinsList('review'), { label: 'Open Review →', view: 'review' }),
    h('div', { class: 'hint', style: { marginTop: '14px' } }, 'Everything switched off waits behind “More details”.'),
  );
}

function coachingCard(ctx: ViewContext): HTMLElement {
  const full = ctx.data.pro.full;
  // Mental is Pro (#337): no jump into a lock page from a free setting.
  const toMental = full ? { label: 'Open Mental →', view: 'mental' as const } : undefined;
  return card({ title: 'Coaching' },
    group(ctx, full ? 'Practice and check-ins' : 'Check-ins and breaks', coachingSettingsEditor(ctx, { proFocus: full }), toMental),
    group(ctx, 'Losing streaks', breakReminderEditor(ctx)),
    full ? group(ctx, 'Readiness', readinessSettingsEditor(ctx), { label: 'Open Readiness →', view: 'readiness' }) : null,
    full ? group(ctx, 'Targets', h('div', { class: 'stack' }, stalenessEditor(ctx), gradingSettingsEditor(ctx)), { label: 'Open Targets →', view: 'targets' }) : null,
    group(ctx, 'Sessions', sessionSettingsEditor(ctx)),
  );
}

function appearanceCard(): HTMLElement {
  return card({ title: 'Appearance' },
    h('div', { class: 'stack' },
      settingRow('Win and loss colours', segmented<WinrateScheme>({
        options: [...WINRATE_SCHEME_OPTIONS],
        value: getWinrateScheme(),
        onChange: (scheme) => {
          setWinrateScheme(scheme);
          store.rerender();
        },
      }), 'Colorblind uses blue and orange.'),
      settingRow('Density', segmented<Density>({
        options: [...DENSITY_OPTIONS],
        value: getDensity(),
        onChange: (density) => setDensity(density),
      }), 'Compact fits more rows on the screen.'),
    ));
}

/** Every Settings category in rail order, each with the card it shows. */
export function settingsSections(ctx: ViewContext): Array<{ key: SettingsSection; label: string; el: HTMLElement }> {
  return [
    { key: 'accounts', label: 'Accounts', el: accountsCard(ctx) },
    { key: 'quickLog', label: 'Quick Log', el: quickLogCard(ctx) },
    { key: 'coaching', label: 'Coaching', el: coachingCard(ctx) },
    { key: 'appBehavior', label: 'App behavior', el: appBehaviorCard(ctx) },
    { key: 'appearance', label: 'Appearance', el: appearanceCard() },
    { key: 'masterData', label: 'Heroes, maps, seasons', el: masterDataTab(ctx) },
    { key: 'dataStorage', label: 'Data storage', el: dataLocationCard() },
    { key: 'import', label: 'Backup & import', el: importCard() },
    { key: 'diagnostics', label: 'Diagnostics', el: diagnosticsCard() },
    { key: 'pro', label: 'Vantage Pro', el: proCard(ctx) },
  ];
}
