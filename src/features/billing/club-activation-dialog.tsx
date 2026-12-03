import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { PURCHASES_ERROR_CODE } from 'react-native-purchases';
import { Body, Message } from '@/components/ui';
import { beginClubPurchase, readClubActivation } from '@/features/clubs/service';
import { t } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { clubActivationLifetimePackage, clubActivationOffering, isClubActivationPackage, openClubActivationCheckout } from './club-activation-checkout';
import { offeringPackage, purchaseRevenueCatPackage, revenueCatReady } from './revenuecat';

type DialogStatus = 'pending' | 'submitted' | 'cancelled' | 'error' | 'not-active' | 'checking';
type Scope = { clubId: string; userId: string };

export function useClubActivationDialog(scope: Scope | null, onReady: () => void) {
  const { clubId, userId } = scope ?? {};
  const key = clubId && userId ? JSON.stringify([userId, clubId]) : null;
  const storeReady = revenueCatReady();
  const loadPackage = useCallback(async () => {
    const item = await offeringPackage(userId!, clubActivationOffering, clubActivationLifetimePackage);
    return isClubActivationPackage(item) ? item : null;
  }, [userId]);
  const catalog = useResource(`club-activation-price:${key}`, loadPackage, Boolean(key && storeReady));
  const [sticky, setSticky] = useState<{ key: string; status: DialogStatus } | null>(null);
  const [transient, setTransient] = useState<{ key: string; status: DialogStatus } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const activeKey = useRef<string | null>(null);
  const attempt = useRef<symbol | null>(null);
  useEffect(() => {
    activeKey.current = key;
    return () => { if (activeKey.current === key) activeKey.current = null; };
  }, [key]);
  const pending = sticky?.key === key ? sticky?.status : null;
  const status = transient?.key === key ? transient?.status : null;
  const startPurchase = Boolean(catalog.data && !pending && !catalog.isLoading);
  const retryCatalog = !pending && Boolean(catalog.error);
  const busy = busyKey === key && key !== null;

  async function confirm() {
    if (!key || !clubId || !userId || attempt.current || activeKey.current !== key) return;
    if (retryCatalog) { catalog.reload(); return; }
    const token = Symbol('club activation');
    attempt.current = token;
    const isCurrent = () => attempt.current === token && activeKey.current === key;
    setBusyKey(key);
    setTransient({ key, status: 'checking' });
    try {
      if (startPurchase && catalog.data) {
        const result = await openClubActivationCheckout({ userId, clubId }, catalog.data, {
          isCurrent, readActivation: readClubActivation,
          beginPurchase: beginClubPurchase, purchase: purchaseRevenueCatPackage,
        });
        if (!isCurrent()) return;
        if (result === 'ready') onReady();
        else if (result === 'submitted') {
          setSticky({ key, status: 'submitted' });
          // The independent payment webhook may not have applied the purchase yet.
          const activation = await readClubActivation(clubId).catch(() => null);
          if (isCurrent() && activation?.canCreateCallUps) { setSticky(null); onReady(); }
        }
      } else {
        const activation = await readClubActivation(clubId);
        if (!isCurrent()) return;
        if (activation.canCreateCallUps) { setSticky(null); onReady(); }
        else setTransient({ key, status: 'not-active' });
      }
    } catch (error) {
      if (!isCurrent()) return;
      const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : null;
      const cancelled = code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR ||
        (typeof error === 'object' && error !== null && 'userCancelled' in error && error.userCancelled === true);
      if (code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) setSticky({ key, status: 'pending' });
      else setTransient({ key, status: cancelled ? 'cancelled' : 'error' });
    } finally {
      if (attempt.current === token) {
        attempt.current = null;
        setBusyKey(null);
      }
    }
  }

  return {
    busy,
    disabled: catalog.isLoading && !pending,
    title: t('Activa tu club'),
    description: t('Activa este club con un pago único para poder publicar convocatorias.'),
    confirmLabel: startPurchase && catalog.data
      ? t('Activar club · {{v0}}', { v0: catalog.data.product.priceString })
      : retryCatalog ? t('Reintentar') : t('Comprobar activación'),
    onConfirm: () => { void confirm(); },
    children: <>
      {Platform.OS === 'web' ? <Body>{t('Por ahora no se puede pagar desde la web. Abre ConvoSquad en el móvil para activar el club.')}</Body> : null}
      {Platform.OS !== 'web' && !catalog.isLoading && !catalog.data && !catalog.error ? <Body>{t('La compra de activación todavía no está disponible en la tienda. Inténtalo más tarde.')}</Body> : null}
      {catalog.isLoading && !pending ? <Body>{t('Consultando el precio en la tienda…')}</Body> : null}
      {pending === 'pending' ? <Body>{t('El pago está pendiente de aprobación. El club se activará cuando la tienda confirme la compra.')}</Body> : null}
      {pending === 'submitted' ? <Body>{t('La tienda ha completado la compra. Espera a que se confirme la activación del club.')}</Body> : null}
      {!pending && status === 'cancelled' ? <Body>{t('Compra cancelada. No se ha activado el club.')}</Body> : null}
      {!pending && status === 'not-active' ? <Body>{t('El club aún no está activado.')}</Body> : null}
      {catalog.error || status === 'error' ? <Message error>{t('No se pudo completar la operación. Comprueba tu conexión y vuelve a intentarlo.')}</Message> : null}
    </>,
  };
}
