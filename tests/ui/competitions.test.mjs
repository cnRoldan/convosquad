import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
let browser, server, origin;
const sample = JSON.parse(readFileSync('src/features/competitions/example.json', 'utf8'));
before(async () => {
  const root = path.resolve('dist-ui');
  server = createServer((req, res) => {
    let file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(root + path.sep)) file = path.join(root, 'index.html');
    if (!existsSync(file) || statSync(file).isDirectory()) file = existsSync(file + '.html') ? file + '.html' : path.join(root, 'index.html');
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream');
    res.end(readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });
test('mobile preview shows matchday, full standings and opponent without page overflow', async () => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Madrid' });
  const page = await context.newPage(); const errors = []; page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(origin + '/competitions-preview');
    await page.getByText('Jornada de hoy', { exact: true }).waitFor();
    await page.getByText('Próximo partido', { exact: true }).waitFor();
    assert.equal(await page.getByText('No hay partidos en este período', { exact: true }).count(), 1);
    await page.getByRole('tab', { name: 'Esta semana', exact: true }).click();
    assert.ok(await page.getByRole('button', { name: 'Ver rival →' }).count() >= 2);
    mkdirSync('/workspace/shared/competitions-preview', { recursive: true });
    await page.screenshot({ path: '/workspace/shared/competitions-preview/jornada.png' });
    await page.getByRole('tab', { name: 'Ligas', exact: true }).click();
    await page.getByRole('button', { name: 'Ver clasificación: CUARTA DIVISION B' }).click();
    await page.getByText('Desliza las estadísticas para ver todas las columnas.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /^Ver equipo:/ }).count(), 18);
    await page.setViewportSize({ width: 320, height: 700 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: '/workspace/shared/competitions-preview/clasificacion.png' });
    await page.getByRole('button', { name: 'Ver equipo: R10 ESPORTS', exact: true }).click();
    await page.getByText('El rival', { exact: true }).waitFor();
    await page.getByText('Partidos contra nuestro club', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
test('live selection is explicit, survives reload and keeps cached data on an upstream error', async () => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 390, height: 844 } }); const page = await context.newPage();
  let failure = false, calls = 0;
  await page.route('**/.netlify/functions/vpg?*', route => { calls++; return route.fulfill(failure ? { status: 502, json: { error: 'VPG_UNAVAILABLE' } } : { json: sample }); });
  try {
    await page.goto(origin + '/competitions-preview');
    await page.getByRole('button', { name: 'Seleccionar equipo de VPG', exact: true }).click();
    const input = page.getByRole('textbox');
    await input.fill('https://evil.test/team/wabi'); await page.getByRole('button', { name: 'Consultar equipo', exact: true }).click();
    await page.getByRole('alert').waitFor(); assert.equal(calls, 0);
    await input.fill('https://virtualprogaming.com/team/wabisabi-eclub'); await page.getByRole('button', { name: 'Consultar equipo', exact: true }).click();
    await page.getByText('Primera versión web. La selección se guarda solo para ti en este dispositivo.', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Ligas', exact: true }).click(); await page.getByRole('button', { name: 'Ver clasificación: ZERO SILVER' }).waitFor();
    failure = true; await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await page.getByText('No se pudo actualizar VPG. Inténtalo de nuevo.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Ver clasificación: ZERO SILVER' }).waitFor();
    assert.equal(await page.getByText('Se muestran los últimos datos cargados; pueden estar desactualizados.', { exact: true }).count(), 1);
    failure = false; await page.reload();
    await page.getByText('Primera versión web. La selección se guarda solo para ti en este dispositivo.', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Ligas', exact: true }).click();
    await page.getByRole('button', { name: 'Ver clasificación: ZERO SILVER' }).waitFor();
  } finally { await context.close(); }
});
