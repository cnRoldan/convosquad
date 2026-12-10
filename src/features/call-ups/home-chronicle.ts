type Report = { callId: string; startsAt: string; timezone: string };
export type PrivateChronicle = Report & { headline: string; excerpt: string };
export type PublishedChronicle = Report & { body: string };

export function selectHomeChronicle(published: PublishedChronicle | null, pending: PrivateChronicle | null) {
  // Compare when the call-ups started, not when someone chose to publish.
  // If both responses refer to the same call-up, keep the published snapshot.
  if (pending && (!published || (pending.callId !== published.callId &&
    Date.parse(pending.startsAt) > Date.parse(published.startsAt)))) {
    return { kind: 'private', report: pending } as const;
  }
  return published ? { kind: 'published', report: published } as const : null;
}
