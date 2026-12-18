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

export function mergeSharedWork(base: Work, mine: Work, remote: Work): Work | null {
  let collision = false;
  const merge = <T>(a: T, b: T, c: T): T => {
    if (sameWorkValue(a,b)) return c;
    if (sameWorkValue(a,c) || sameWorkValue(b,c)) return b;
    collision = true;
    return c;
  };
  const mergeList = (baseIds: string[], localIds: string[], remoteIds: string[]) =>
    [...new Set([...remoteIds,...localIds])].filter(id => merge(baseIds.includes(id),localIds.includes(id),remoteIds.includes(id)));
  const b = normalized(base.document), m = normalized(mine.document), r = normalized(remote.document);
  if (b.slots.length !== m.slots.length || b.slots.length !== r.slots.length
      || b.slots.some((slot, i) => slot.id !== m.slots[i]?.id || slot.id !== r.slots[i]?.id)) return null;
  const document = {
    formation: merge(b.formation,m.formation,r.formation),
    slots: b.slots.map((slot,i) => ({id:slot.id, ...merge(
      {x:slot.x,y:slot.y},{x:m.slots[i]!.x,y:m.slots[i]!.y},{x:r.slots[i]!.x,y:r.slots[i]!.y}
    ),playerId:merge(slot.playerId,m.slots[i]!.playerId,r.slots[i]!.playerId)})),
    bench: mergeList(b.bench,m.bench,r.bench),
    manualIds: mergeList(b.manualIds,m.manualIds,r.manualIds),
    availabilityOverrideIds: mergeList(b.availabilityOverrideIds,m.availabilityOverrideIds,r.availabilityOverrideIds),
    excludedIds: mergeList(b.excludedIds,m.excludedIds,r.excludedIds),
  };
  const instructions: Record<string,string> = {};
  for (const id of new Set([...Object.keys(base.instructions),...Object.keys(mine.instructions),...Object.keys(remote.instructions)])) {
    const value = merge(base.instructions[id],mine.instructions[id],remote.instructions[id]);
    if (value !== undefined) instructions[id]=value;
  }
  const picked = [...document.slots.flatMap(slot => slot.playerId ? [slot.playerId] : []),...document.bench];
  if (collision || new Set(picked).size !== picked.length || document.excludedIds.some(id=>picked.includes(id))
      || document.availabilityOverrideIds.some(id=>!picked.includes(id))) return null;
  return {document,instructions};
}
