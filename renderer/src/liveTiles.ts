/** The tiles of the Live screen: their names, and the order and folded state the player chose. */
import { prefs } from './prefs';

export type LiveTile = 'totals' | 'scoreboard' | 'briefing' | 'players' | 'feed';

export const LIVE_TILE_LABELS: Record<LiveTile, string> = {
  totals: 'Team totals',
  scoreboard: 'Scoreboard',
  briefing: 'Briefing',
  players: 'Players you’ve met',
  feed: 'Kill feed',
};

/** The order out of the box: who is ahead, then the details, then what to do about it. */
export const DEFAULT_LIVE_TILES = Object.keys(LIVE_TILE_LABELS) as LiveTile[];

/** Every tile once, in the chosen order; unknown keys drop out and tiles added since go last. */
export function liveTileOrder(): LiveTile[] {
  const stored = (prefs.get('liveTileOrder') ?? []).filter((k) => k in LIVE_TILE_LABELS);
  return [...new Set([...stored, ...DEFAULT_LIVE_TILES])];
}

/** Save a new order of the tiles on screen; a tile that isn't showing right now keeps its place. */
export function setLiveTileOrder(visible: LiveTile[]): void {
  let next = 0;
  prefs.set('liveTileOrder', liveTileOrder().map((k) => (visible.includes(k) ? visible[next++] : k)));
}

export function isLiveTileFolded(tile: LiveTile): boolean {
  return (prefs.get('liveTilesFolded') ?? []).includes(tile);
}

export function setLiveTileFolded(tile: LiveTile, folded: boolean): void {
  const rest = (prefs.get('liveTilesFolded') ?? []).filter((k) => k !== tile);
  prefs.set('liveTilesFolded', folded ? [...rest, tile] : rest);
}

/** Back to the order and state out of the box. */
export function resetLiveTiles(): void {
  prefs.remove('liveTileOrder');
  prefs.remove('liveTilesFolded');
}
