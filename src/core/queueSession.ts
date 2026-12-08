/**
 * The queue the player told Vantage they are playing, remembered until the
 * session ends — so a queue GEP can't tell apart (a missing queue type, 5v5 vs
 * 6v6 Role Queue) is set once per sitting instead of on every match. Lapses by
 * itself at the first pause longer than the Current-session gap, exactly like
 * Training mode's auto-reset. Pure and I/O-free.
 */
import type { Queue } from './resolvers/role';
import { sittingStillOpen } from './sessionSettings';

/** The persisted choice: which queue, and when the player set it. */
export interface QueueSessionState {
  queue: Queue;
  /** Epoch ms the choice was made — the sitting it belongs to starts here. */
  since: number;
}

const QUEUES: ReadonlySet<string> = new Set<Queue>(['role5', 'role6', 'open']);

/** Coerce an untrusted (IPC / config file) value; `undefined` for anything that isn't a valid choice. */
export function normalizeQueueSession(raw: unknown): QueueSessionState | undefined {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof r.queue !== 'string' || !QUEUES.has(r.queue)) return undefined;
  if (typeof r.since !== 'number' || !Number.isFinite(r.since) || r.since <= 0) return undefined;
  return { queue: r.queue as Queue, since: Math.round(r.since) };
}

/** The remembered queue still in effect at `now`, or `undefined` once its sitting has ended. */
export function activeQueueSession(
  raw: unknown,
  opts: { gapMinutes: number; now: number; matchTimes?: readonly number[] },
): Queue | undefined {
  const state = normalizeQueueSession(raw);
  return state && sittingStillOpen(state.since, opts) ? state.queue : undefined;
}
