export const clubActivationOffering = 'club_activation';
export const clubActivationLifetimePackage = '$rc_lifetime';
export const clubActivationProduct = 'com.convosquad.club.activation';

type ProductPackage = { product: { identifier: string; priceString: string } };
type ActivationScope = { userId: string; clubId: string };

export function isClubActivationPackage<T extends ProductPackage>(item: T | null): item is T {
  return item?.product.identifier === clubActivationProduct && item.product.priceString.trim().length > 0;
}

// Invoked only by the explicit store CTA. The server still validates captaincy
// and keeps the selected club associated with the existing storefront SKU.
export async function openClubActivationCheckout<T extends ProductPackage>(
  scope: ActivationScope,
  item: T,
  deps: {
    isCurrent: () => boolean;
    readActivation: (clubId: string) => Promise<{ canCreateCallUps: boolean }>;
    beginPurchase: (clubId: string, productId: string) => Promise<unknown>;
    purchase: (userId: string, item: T) => Promise<unknown>;
  },
): Promise<'unavailable' | 'stale' | 'ready' | 'submitted'> {
  if (!isClubActivationPackage(item)) return 'unavailable';
  if (!deps.isCurrent()) return 'stale';
  const activation = await deps.readActivation(scope.clubId);
  if (!deps.isCurrent()) return 'stale';
  if (activation.canCreateCallUps) return 'ready';
  await deps.beginPurchase(scope.clubId, item.product.identifier);
  if (!deps.isCurrent()) return 'stale';
  await deps.purchase(scope.userId, item);
  return 'submitted';
}
