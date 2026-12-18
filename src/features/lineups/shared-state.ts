import type { Lineup } from './model';

export type Work = { document: Lineup; instructions: Record<string, string> };

// RPC JSONB may reorder object keys; array orders still matter.
export function sameWorkValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b)
    && a.length === b.length && a.every((value, i) => sameWorkValue(value, b[i]));
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right,key) && sameWorkValue(left[key],right[key]));
}

function normalized(document: Lineup) {
  return {...document, manualIds: document.manualIds ?? [], availabilityOverrideIds: document.availabilityOverrideIds ?? [], excludedIds: document.excludedIds ?? []};
}

export function samePublishedWork(local: Work, published: Work) {
  const starters = new Set(local.document.slots.map(slot => slot.playerId));
  const visibleNotes = Object.fromEntries(Object.entries(local.instructions).filter(([id]) => starters.has(id)));
  return sameWorkValue(normalized(local.document), normalized(published.document)) && sameWorkValue(visibleNotes,published.instructions);
}
