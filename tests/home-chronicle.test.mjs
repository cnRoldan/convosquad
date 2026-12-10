import test from 'node:test';
import assert from 'node:assert/strict';
import { selectHomeChronicle } from '../src/features/call-ups/home-chronicle.ts';

const row = { timezone:'Europe/Madrid', startsAt:'2026-12-09T22:00:00+01:00' };
const pending = {...row, callId:'pending', headline:'Privada', excerpt:'Resumen'};
const published = {...row, callId:'published', body:'Texto publicado'};

test('Inicio elige solo la crónica de la convocatoria más reciente', () => {
  assert.deepEqual(selectHomeChronicle(published,{...pending, startsAt:'2026-12-09T21:10:00Z'}).kind,'private');
  assert.deepEqual(selectHomeChronicle(published,{...pending, startsAt:'2026-12-09T20:50:00Z'}).kind,'published');
});

test('la versión publicada gana en empate y nunca duplica una convocatoria', () => {
  assert.deepEqual(selectHomeChronicle(published,pending), {kind:'published',report:published});
  assert.deepEqual(selectHomeChronicle(published,{...pending,callId:published.callId,startsAt:'2026-12-10T00:00:00Z'}), {kind:'published',report:published});
});

test('Inicio admite una o ninguna tarjeta', () => {
  assert.deepEqual(selectHomeChronicle(published,null), {kind:'published',report:published});
  assert.deepEqual(selectHomeChronicle(null,pending), {kind:'private',report:pending});
  assert.equal(selectHomeChronicle(null,null),null);
});
