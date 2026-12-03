import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { firstClubGuideKeys, firstClubGuideStepNumbers, shouldStartClubGuide, nextFirstClubGuideStep, placeCoachMark } from '../src/features/clubs/first-club-guide-state.ts';

test('arm only the real owner when the server assigns a trial to the new club', () => {
  const club = { created_by: 'owner', created_at: '2026-12-03T22:30:00Z', trial_ends_at: '2026-12-13T22:30:00Z' };
  assert.equal(shouldStartClubGuide(club, 'owner'), true);
  assert.equal(shouldStartClubGuide(club, 'different-account'), false);
  assert.equal(shouldStartClubGuide({ ...club, trial_ends_at: '2026-12-03T22:30:01Z' }, 'owner'), true);
  assert.equal(shouldStartClubGuide({ ...club, trial_ends_at: club.created_at }, 'owner'), false);
  assert.equal(shouldStartClubGuide({ ...club, trial_ends_at: 'invalid' }, 'owner'), false);
});

test('each club and account has isolated guide status and step keys', () => {
  const first = firstClubGuideKeys('owner','first');
  assert.equal(new Set(Object.values(first)).size, 6);
  assert.notEqual(first.status, firstClubGuideKeys('owner','second').status);
  assert.notEqual(first.status, firstClubGuideKeys('friend','first').status);
});

test('first club coach mark has its strings in six locales', () => {
  const keys = [
    'Primeros pasos en tu club',
    'Crear mi ficha',
    'Crea tu ficha para aparecer como jugador y poder votar en las convocatorias de este club.',
    'Crear mi primera convocatoria',
    'Saltar guía',
    'Paso {{v0}} de {{v1}}',
    'Seguir con la guía',
    'Volver a invitaciones',
    'Ir a Plantilla',
    'Indica cuántos jugadores podrán usar el enlace y genera la invitación.',
    'Si ya no tienes el enlace, vuelve a Invitaciones y genera otro para compartirlo.',
    'Elige la fecha, la hora y los avisos. Revisa los datos antes de publicar la convocatoria.',
    'Abre Plantilla para aprender a añadir y editar jugadores.',
    'Por seguridad, el enlace no se conserva al salir. Puedes generar otro para continuar.',
    'Elige cuántos jugadores podrán incorporarse con este enlace.',
    'Abre WhatsApp y selecciona a quién enviarle el enlace. El envío lo haces allí.',
    'Terminar guía',
    'Este club necesita activación para publicar convocatorias. Puedes continuar con la guía y crearla más adelante.',
    'Continuar a Plantilla',
    'Si creas otro club antes de que venza la prueba, conservarás el tiempo restante. La fecha de fin no cambia.',
    'Usa Añadir jugador para crear fichas o el lápiz para editarlas. Puedes recuperar fichas desde Jugadores inactivos.',
  ];
  for (const language of ['es','en','de','fr','it','pt']) {
    const dict = JSON.parse(readFileSync(new URL(`../src/features/i18n/locales/${language}.json`, import.meta.url), 'utf8'));
    for (const key of keys) assert.ok(dict[key]?.trim(), `${language}: ${key}`);
  }
});

test('coach mark follows its control, with an in-window fallback when the target is offscreen', () => {
  const edges = { top: 45, right: 0, bottom: 34, left: 0 };
  const rect = { x: 32, y: 297, width: 326, height: 52 };
  const placed = placeCoachMark(rect, 390, 844, edges);
  assert.deepEqual({ x: placed.x, y: placed.y, width: placed.width, height: placed.height }, rect);
  assert.equal(placed.tooltipAbove, false);
  assert.equal(placeCoachMark({ ...rect, y: 590 }, 390, 844, edges).tooltipAbove, true);
  const docked = placeCoachMark({ ...rect, y: 900 }, 390, 844, edges);
  assert.ok(docked.y > edges.top && docked.y + docked.height < 844 - edges.bottom);
  assert.ok(docked.tooltipHeight > 100 && docked.x >= edges.left);
});

test('select the next of five guide steps from a confirmed link or explicit actions', () => {
  const started = { profileLinked: false, invited: false, shareOpened: false, called: false, rosterSeen: false };
  assert.deepEqual(Object.values(firstClubGuideStepNumbers), [1,2,3,4,5]);
  assert.equal(nextFirstClubGuideStep(null, false, 'missing'), null);
  assert.equal(nextFirstClubGuideStep(started, false, 'unknown'), null);
  assert.equal(nextFirstClubGuideStep(started, false, 'missing'), 'profile');
  assert.equal(nextFirstClubGuideStep(started, false, 'linked'), 'invite');
  assert.equal(nextFirstClubGuideStep({ ...started, profileLinked: true }, false, 'unknown'), 'invite');
  const generated = { ...started, invited: true };
  assert.equal(nextFirstClubGuideStep(generated, false, 'missing'), 'share', 'a pre-existing guide keeps its progress');
  assert.equal(nextFirstClubGuideStep(generated, true, 'unknown'), 'share');
  const opened = { ...generated, shareOpened: true };
  assert.equal(nextFirstClubGuideStep(opened, false, 'linked'), 'call-up');
  assert.equal(nextFirstClubGuideStep(opened, true, 'linked'), 'roster');
  assert.equal(nextFirstClubGuideStep({ ...opened, callUpDeferred: true }, false, 'linked'), 'roster');
  const created = { ...opened, called: true };
  assert.equal(nextFirstClubGuideStep(created, false, 'linked'), 'roster');
  assert.equal(nextFirstClubGuideStep({ ...created, rosterSeen: true }, false, 'missing'), null);
});
