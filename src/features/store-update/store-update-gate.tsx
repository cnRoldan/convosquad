import type { PropsWithChildren } from 'react';

// Only native installs can be updated by their store.
export function StoreUpdateGate({ children }: PropsWithChildren) {
  return <>{children}</>;
}
