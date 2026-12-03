import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clubActivationLifetimePackage, clubActivationOffering, clubActivationProduct, isClubActivationPackage, openClubActivationCheckout } from '../src/features/billing/club-activation-checkout.ts';

const scope = { userId: 'captain', clubId: 'their-club' };
const item = { product: { identifier: clubActivationProduct, priceString: 'CHF 3.00' } };

function fixture({ active = false, failIntent = false, switchAfterIntent = false } = {}) {
  const calls = [];
  let current = true;
  return { calls, deps: {
    isCurrent: () => current,
    readActivation: async id => { calls.push(['activation', id]); return { canCreateCallUps: active }; },
    beginPurchase: async (id, product) => {
      calls.push(['intent', id, product]);
      if (failIntent) throw Error('intent failed');
      if (switchAfterIntent) current = false;
    },
    purchase: async (user, product) => { calls.push(['store', user, product]); },
  } };
}

test('the configured one-time product has a localized price and only the explicit action creates an intent and invokes the native SDK in order', async () => {
  const { calls, deps } = fixture();
  assert.equal(clubActivationOffering, 'club_activation');
  assert.equal(clubActivationLifetimePackage, '$rc_lifetime');
  assert.equal(isClubActivationPackage(item), true);
  assert.deepEqual(calls, []);
  assert.equal(await openClubActivationCheckout(scope, item, deps), 'submitted');
  assert.deepEqual(calls, [['activation', scope.clubId], ['intent', scope.clubId, clubActivationProduct], ['store', scope.userId, item]]);
});

test('wrong SKU or missing localized price never creates an intent', async () => {
  for (const product of [{ identifier: 'com.convosquad.premium.monthly', priceString: '$1' }, { ...item.product, priceString: ' ' }]) {
    const { calls, deps } = fixture();
    assert.equal(await openClubActivationCheckout(scope, { product }, deps), 'unavailable');
    assert.deepEqual(calls, []);
  }
});

test('already eligible clubs do not open checkout', async () => {
  const { calls, deps } = fixture({ active: true });
  assert.equal(await openClubActivationCheckout(scope, item, deps), 'ready');
  assert.deepEqual(calls, [['activation', scope.clubId]]);
});

test('failed intent or a change of account never opens checkout', async () => {
  const failure = fixture({ failIntent: true });
  await assert.rejects(openClubActivationCheckout(scope, item, failure.deps), /intent failed/);
  const stale = fixture({ switchAfterIntent: true });
  assert.equal(await openClubActivationCheckout(scope, item, stale.deps), 'stale');
  for (const entry of [failure, stale]) assert.deepEqual(entry.calls, [['activation', scope.clubId], ['intent', scope.clubId, clubActivationProduct]]);
});

test('the activation modal copy exists in six languages, with a price placeholder rather than a hardcoded currency', () => {
  const keys = [
    'Activa tu club', 'Activa este club con un pago único para poder publicar convocatorias.',
    'Activar club · {{v0}}', 'Comprobar activación',
    'Por ahora no se puede pagar desde la web. Abre ConvoSquad en el móvil para activar el club.',
    'Consultando el precio en la tienda…',
    'La tienda ha completado la compra. Espera a que se confirme la activación del club.',
    'El club aún no está activado.',
  ];
  for (const lang of ['es','en','de','fr','it','pt']) {
    const locale = JSON.parse(readFileSync(new URL(`../src/features/i18n/locales/${lang}.json`, import.meta.url), 'utf8'));
    for (const key of keys) assert.ok(locale[key]?.trim(), `${lang}: ${key}`);
    assert.match(locale['Activar club · {{v0}}'], /\{\{v0\}\}/);
  }
});
