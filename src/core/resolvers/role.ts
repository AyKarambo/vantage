import { isSixVSixRole, sixVSixRole, type HeroRole, type Role } from '../model';

/**
 * The competitive queue a match was played in: 5v5 Role Queue, 6v6 Role Queue
 * (the Season 6 mini-season, played alongside the other two) or 6v6 Open Queue.
 */
export type Queue = 'role5' | 'role6' | 'open';

/** What decides the queue beyond GEP's own `game_queue_type`. */
export interface QueueHints {
  /** The lobby was 6v6 (see `isSixVSix`) — tells 6v6 Role Queue from 5v5. */
  sixVSix?: boolean;
  /** The queue the player chose for the rest of this session (see `queueSession`). */
  session?: Queue;
}

/**
 * Resolve the queue. GEP's explicit queue type wins where it is unambiguous:
 * `OPEN_QUEUE` is always Open Queue, and `ROLE_QUEUE` is a role queue whose
 * 5v5 / 6v6 format the session choice settles, else the lobby size. With no
 * queue type at all the session choice decides, else the lobby size guesses
 * (a 6v6 lobby is the 6v6 Role Queue — GEP reports it without a queue type during
 * the Season 6 test run, and Open Queue says so itself; 5v5 is Role Queue).
 * TODO: re-check how GEP reports 6v6 Role Queue once it ships officially.
 */
export function resolveQueue(queueType: string | undefined, hints: QueueHints = {}): Queue {
  const q = normalize(queueType);
  if (OPEN_QUEUE.has(q)) return 'open';
  if (ROLE_QUEUE.has(q)) {
    if (hints.session === 'role5' || hints.session === 'role6') return hints.session;
    return hints.sixVSix ? 'role6' : 'role5';
  }
  if (hints.session) return hints.session;
  return hints.sixVSix ? 'role6' : 'role5';
}

/** The queue a recorded match's track belongs to — the inverse of {@link resolveRole}'s queue step. */
export function queueOfRole(role: Role): Queue {
  return role === 'openQ' ? 'open' : isSixVSixRole(role) ? 'role6' : 'role5';
}

/** Whether GEP reported a queue type Vantage recognizes (otherwise the queue is a guess). */
export function hasQueueType(queueType: string | undefined): boolean {
  const q = normalize(queueType);
  return OPEN_QUEUE.has(q) || ROLE_QUEUE.has(q);
}

/**
 * Resolve the Notion `Role` (the track a match counts toward) from the GEP
 * queue type and the local player's hero role.
 *
 * - Open Queue maps to `openQ` regardless of hero — tracked whole, as its own "role".
 * - Otherwise the hero role maps to `tank` / `damage` / `support` for 5v5 Role
 *   Queue, or to its own 6v6 track (`tank6` …) for 6v6 Role Queue. GEP has used
 *   a few spellings over time (`offense`/`dps` for damage), so we normalize them.
 */
export function resolveRole(
  queueType: string | undefined,
  heroRole: string | undefined,
  hints: QueueHints = {},
): Role | undefined {
  const queue = resolveQueue(queueType, hints);
  if (queue === 'open') return 'openQ';
  const hero = normalizeHeroRole(heroRole);
  return hero ? trackOf(queue, hero) : undefined;
}

/** The track a match in `queue`, played as `hero`, counts toward — Open Queue is one track whatever the role. */
export function trackOf(queue: Queue, hero: HeroRole): Role {
  if (queue === 'open') return 'openQ';
  return queue === 'role6' ? sixVSixRole(hero) : hero;
}

function normalizeHeroRole(heroRole: string | undefined): HeroRole | undefined {
  switch (normalize(heroRole)) {
    case 'tank':
      return 'tank';
    case 'damage':
    case 'dps':
    case 'offense':
    case 'offence':
      return 'damage';
    case 'support':
    case 'healer':
      return 'support';
    default:
      return undefined;
  }
}

const OPEN_QUEUE: ReadonlySet<string> = new Set(['open', 'openqueue', 'open_queue']);
const ROLE_QUEUE: ReadonlySet<string> = new Set(['role', 'rolequeue', 'role_queue']);

function normalize(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, '');
}
