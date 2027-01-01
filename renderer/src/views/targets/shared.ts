/**
 * Helpers shared between the Targets list and the target detail page: the
 * win-when-hit / when-missed split bars and the permanent-delete confirmation.
 * They moved out of library.ts when the analytics left the list rows for the
 * detail view — both surfaces must keep identical semantics.
 */
import { h } from '../../dom';
import type { TargetSummary } from '../../../../src/shared/contract';
import { pct, roleLabel } from '../../format';
import { toast } from '../../components/toast';
import { roleIcon } from '../../components/roleIcon';
import { bridge } from '../../bridge';
import type { ViewContext } from '../view';

/**
 * A target's role/hero/map scope (R9) as plain text — "Tank", "Zarya, D.Va"
 * for hero-only, "Support · Ana" for role + hero, "Support · Ana · Ilios"
 * with a map added too. `undefined` when unscoped. The text half of
 * {@link scopeBadge}, exposed separately so a caller that needs to describe
 * several targets' scopes in one sentence (Review's "N targets skipped —
 * scoped to …", R8) doesn't have to re-derive the same format.
 */
export function scopeLabel(t: Pick<TargetSummary, 'roleScope' | 'heroScope' | 'mapScope'>): string | undefined {
  const heroes = t.heroScope?.length ? t.heroScope.join(', ') : undefined;
  const maps = t.mapScope?.length ? t.mapScope.join(', ') : undefined;
  const parts = [t.roleScope ? roleLabel(t.roleScope) : undefined, heroes, maps].filter((p): p is string => p != null);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * A target's role/hero/map scope (R9), rendered as a compact badge (R8) — a
 * role icon plus its {@link scopeLabel}. `null` when unscoped (the common
 * case) — nothing to say, so nothing shown. Shared by the "Your targets"
 * row, the detail header, and Review's grade row, so a player can tell WHY a
 * target didn't appear on a given match without opening the builder.
 */
export function scopeBadge(t: Pick<TargetSummary, 'roleScope' | 'heroScope' | 'mapScope'>): HTMLElement | null {
  const label = scopeLabel(t);
  if (!label) return null;
  return h('span', {
    class: 'scope-badge u-dim',
    style: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' },
    title: `Scoped to ${label}`,
  },
    t.roleScope ? roleIcon(t.roleScope, { size: 12 }) : null,
    h('span', null, label),
  );
}

/**
 * One labelled winrate track (win when hit / when missed). `decided` is how
 * many DECIDED (Win/Loss) games actually back `frac` (R6) — with none, `frac`
 * is the player's baseline, not a measured read, so the track stays empty
 * and the label reads "— · no games yet" instead of drawing a confident-
 * looking bar for nothing. Otherwise it states the sample size alongside the
 * rate ("62% · 12 games"), not just the bare percentage.
 */
export function winSplit(label: string, frac: number, decided: number, barColor: string, textColor: string): HTMLElement {
  const fill = decided ? h('div', { class: 'track-fill', style: { width: `${Math.round(frac * 100)}%`, background: barColor } }) : null;
  const text = decided ? `${pct(frac)} · ${decided} game${decided === 1 ? '' : 's'}` : '— · no games yet';
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', marginTop: '6px' } },
    h('span', { style: { fontSize: 'var(--fs-caption)', color: 'var(--muted-2)', width: '82px', flex: '0 0 auto' } }, label),
    h('div', { class: 'track track--slim' }, fill),
    h('span', {
      class: decided ? 'num' : 'num u-dim',
      style: { fontSize: 'var(--fs-caption)', color: decided ? textColor : undefined, textAlign: 'right', flex: '0 0 auto', whiteSpace: 'nowrap' },
    }, text),
  );
}

/**
 * Undo instead of confirm (UX board 10): the target is archived at once (out of
 * the library, its stats stop counting) and only deleted for good once the
 * toast runs out without an Undo. Undo un-archives it — unless it already was
 * archived, then it just stays where it was. If the app closes inside that
 * window the target simply stays archived: the safe side. `after` runs right
 * after the archive (the detail page uses it to go back to the list).
 */
export function deleteTargetWithUndo(t: TargetSummary, ctx: ViewContext, after?: () => void): void {
  const wasArchived = Boolean(t.archivedAt);
  void bridge.setTargetArchived(t.id, true).then(() => {
    after?.();
    ctx.refresh();
    toast(`Deleted “${t.name}”.`, {
      ttl: 12_000,
      action: {
        label: 'Undo',
        run: () => { if (!wasArchived) void bridge.setTargetArchived(t.id, false).then(() => ctx.refresh()); },
      },
      onExpire: () => void bridge.deleteTarget(t.id).then(() => ctx.refresh()),
    });
  });
}
