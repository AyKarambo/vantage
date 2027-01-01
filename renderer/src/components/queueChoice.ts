/**
 * The queue a match was played in (5v5 RQ, 6v6 RQ, Open Queue) and whether to
 * keep that choice for the sitting — shared by Review's held-match rows
 * and the match editor, so both ask the same way. Remembering stores the queue
 * until the session ends; matches GEP can't place are tracked with it.
 */
import { h } from '../dom';
import type { Queue } from '../../../src/shared/contract';
import { bridge } from '../bridge';
import { store } from '../store';
import { toast } from './toast';
import { button, pill, segmented, type SelectOption } from './primitives';

export const QUEUE_LABEL: Readonly<Record<Queue, string>> = {
  role5: '5v5 Role Queue',
  role6: '6v6 Role Queue',
  open: 'Open Queue',
};

/**
 * What Review asks for a held match: Role or Open Queue. The lobby size already
 * tells 5v5 from 6v6, so a "Role Queue" pick is that match's role queue — see {@link pickedQueue}.
 */
export const QUEUE_KIND_OPTIONS: SelectOption[] = [
  { value: 'role', label: 'Role Queue' },
  { value: 'open', label: 'Open Queue' },
];

/** The queue a Role / Open Queue pick means for a match whose lobby was 6v6 or not. */
export function pickedQueue(kind: string, sixVSix: boolean): Queue {
  return kind === 'open' ? 'open' : sixVSix ? 'role6' : 'role5';
}

/** A remembered queue only settles Role vs Open Queue — the lobby size picks 5v5 or 6v6. */
const SESSION_LABEL = (queue: Queue): string => (queue === 'open' ? 'Open Queue' : 'Role Queue');

/** Short queue labels for the log / edit forms, where the queue row shares a half-width column. */
export const QUEUE_SHORT: Readonly<Record<Queue, string>> = { role5: '5v5 RQ', role6: '6v6 RQ', open: 'Open Queue' };

type QueueStickiness = 'game' | 'sitting';

/**
 * "Keep this choice for this game / this sitting" — the same wording and control
 * the Review focus-target chooser uses; read `sitting()` on save.
 */
export function queueStickiness(initial: QueueStickiness): { el: HTMLElement; sitting(): boolean } {
  let value = initial;
  const el = h('div', {
    style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' },
    title: 'For the sitting: matches whose queue the game doesn’t report are tracked with this queue until the session ends',
  },
    h('span', { class: 'hint' }, 'Keep this choice for'),
    segmented<QueueStickiness>({
      options: [{ value: 'game', label: 'this game' }, { value: 'sitting', label: 'this sitting' }],
      value,
      onChange: (v) => { value = v; },
    }),
  );
  return { el, sitting: () => value === 'sitting' };
}

/** The remembered queue, shown while it is in effect, with a way to forget it. */
export function queueSessionNote(queue: Queue): HTMLElement {
  return h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', fontSize: 'var(--fs-body)' } },
    pill(`Queue this session: ${SESSION_LABEL(queue)}`, undefined, {
      title: 'Matches whose queue the game doesn’t report are tracked with this queue until the session ends',
    }),
    button('Forget', {
      variant: 'ghost',
      onClick: () => void bridge.setQueueSession(null).then(() => {
        toast('Queue no longer remembered');
        void store.refresh();
      }),
    }),
  );
}
