/**
 * Stop ordering with fractional positions.
 *
 * Each stop has a numeric `position`; the route is the stops sorted by it. Inserting
 * or moving a stop changes only that stop's row, so two people editing different
 * parts of the route at the same time never overwrite each other's order.
 */

export const POSITION_GAP = 1000;

/**
 * Position for a stop placed between `before` and `after` (either may be missing:
 * at the start, at the end, or in an empty route).
 */
export function positionBetween(before?: number | null, after?: number | null): number {
  const hasBefore = before !== undefined && before !== null;
  const hasAfter = after !== undefined && after !== null;
  if (hasBefore && hasAfter) {
    if (!(before < after)) throw new Error("`before` must be less than `after`.");
    return before + (after - before) / 2;
  }
  if (hasBefore) return before + POSITION_GAP;
  if (hasAfter) return after - POSITION_GAP;
  return POSITION_GAP;
}

/**
 * True when two neighbours are too close to fit another stop between them
 * (only after ~50 inserts in exactly the same gap). Then call `respacePositions`.
 */
export function needsRespace(before: number, after: number): boolean {
  const mid = positionBetween(before, after);
  return !(mid > before && mid < after);
}

/** Evenly re-spaced positions for an ordered list of stop ids (rare fallback). */
export function respacePositions(orderedIds: string[]): { id: string; position: number }[] {
  return orderedIds.map((id, i) => ({ id, position: (i + 1) * POSITION_GAP }));
}

/**
 * Position for moving the stop at index `from` to index `to` in an already-sorted list
 * (as returned by a drag-and-drop library). Only the moved stop's position changes.
 */
export function positionForMove(sorted: { id: string; position: number }[], from: number, to: number): number {
  if (from === to) return sorted[from].position;
  const others = sorted.filter((_, i) => i !== from);
  return positionBetween(others[to - 1]?.position, others[to]?.position);
}
