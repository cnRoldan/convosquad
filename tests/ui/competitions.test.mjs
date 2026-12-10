import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { swipeTouch } from './touch-gestures.mjs';
let browser, server, origin;
const screenshotDir = process.env.COMPETITIONS_SCREENSHOTS_DIR;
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
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });
test('mobile preview shows matchday, full standings and opponent without page overflow', async () => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Madrid' });
  const page = await context.newPage(); const errors = []; page.on('pageerror', error => errors.push(error.message));
  try {
    await page.clock.install({ time: new Date('2026-11-28T12:00:00Z') });
    await page.goto(origin + '/competitions-preview');
    await page.getByRole('button', { name: 'Explorar ejemplo de WABI SABI', exact: true }).click();
    await page.getByText('Jornada de hoy', { exact: true }).waitFor();
    await page.getByText('No hay partidos para hoy.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', {name:'Ver rival',exact:true}).count(),0);
    await page.getByRole('tab', {name:'Próxima jornada',exact:true}).click();
    await page.getByRole('button', {name:'Ver rival',exact:true}).first().waitFor();
    await page.getByRole('tab', { name: 'Próxima semana', exact: true }).click();
    assert.ok(await page.getByRole('button', { name: 'Ver rival' }).count() >= 2);
    if (screenshotDir) {
      mkdirSync(screenshotDir, { recursive: true });
      await page.screenshot({ path: path.join(screenshotDir, 'jornada.png') });
    }
    await page.getByRole('tab', { name: 'Ligas', exact: true }).click();
    await page.getByRole('button', { name: 'Ver clasificación: CUARTA DIVISION B' }).click();
    await page.getByText('Desliza las estadísticas para ver todas las columnas.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /^Ver equipo:/ }).count(), 17);
    assert.equal(await page.getByText('Tu club', { exact: true }).count(), 1);
    await page.setViewportSize({ width: 320, height: 700 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const back = page.getByRole('button', { name: 'Volver', exact: true });
    const assertBack = async heading => {
      const title = page.getByRole('heading', {name: heading, exact: true});
      await title.waitFor();
      const button = await back.evaluate(element => {
        const style = getComputedStyle(element); const bounds = element.getBoundingClientRect();
        return { right: bounds.right, width: bounds.width, height: bounds.height, border: style.borderTopWidth, background: style.backgroundColor };
      });
      assert.equal(button.border, '0px');
      assert.equal(button.background, 'rgba(0, 0, 0, 0)');
      assert.ok(button.width >= 44 && button.height >= 44);
      assert.ok(button.right <= (await title.boundingBox()).x);
    };
    await assertBack('CUARTA DIVISION B');
    if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, 'clasificacion.png') });
    await page.getByRole('button', { name: 'Ver equipo: R10 ESPORTS', exact: true }).click();
    await assertBack('El rival');
    await page.getByText('Partidos contra nuestro club', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Ver rival' }).count(), 0);
    await page.getByRole('button', { name: 'Ver competición', exact: true }).first().click();
    await page.getByRole('tab', { name: 'Clasificación', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Ver equipo: R10 ESPORTS', exact: true }).click();
    await assertBack('El rival');
    await back.click();
    await assertBack('CUARTA DIVISION B');
    await back.click();
    await page.getByRole('button', { name: 'Ver clasificación: ZERO SILVER', exact: true }).click();
    await assertBack('ZERO SILVER');
    await back.click();
    await page.getByRole('tab', { name: 'Ligas', exact: true }).waitFor();
    assert.equal(await back.count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
test('EA search requires explicit confirmation, discovers VPG and keeps cached data on an upstream error', async () => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 390, height: 844 }, hasTouch: true }); const page = await context.newPage();
  let failure = false, vpgCalls = 0;
  await page.route('**/.netlify/functions/ea-clubs?*', route => {
    const url = new URL(route.request().url());
    return route.fulfill({ json: url.searchParams.has('q') ? { source: 'vpg', eaUnavailable: true, clubs: [
      { id: '16306', name: 'Wabi Sabi', platform: 'common-gen5', stadium: 'Siempre Wabi' },
      { id: '55', name: 'Wabi Sabi FC', platform: 'common-gen5', stadium: 'Otro estadio' },
    ] } : { club: { id: '16306', name: 'Wabi Sabi', platform: 'common-gen5' }, teams: [{ slug: 'wabisabi-eclub', id: 36786, name: 'WABI SABI' }], incomplete: false } });
  });
  await page.route('**/.netlify/functions/vpg?*', route => { vpgCalls++; return route.fulfill(failure ? { status: 502, json: { error: 'VPG_UNAVAILABLE' } } : { json: sample }); });
  try {
    await page.goto(origin + '/competitions-preview');
    await page.getByText('Vincula tu club de EA', { exact: true }).waitFor();
    assert.equal(vpgCalls, 0);
    await page.getByRole('textbox', { name: 'Nombre del club en EA' }).fill('Wabi Sabi');
    await page.getByRole('button', { name: 'Buscar club en EA', exact: true }).click();
    await page.getByText('Estadio: Siempre Wabi', { exact: true }).waitFor();
    await page.getByText('Consulta directa de EA no disponible', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Seleccionar este club', exact: true }).count(), 2);
    await page.getByRole('button', { name: 'Seleccionar este club', exact: true }).first().click();
    assert.equal(vpgCalls, 0, 'selecting a result does not confirm the link');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    assert.equal(vpgCalls, 0);
    await page.getByRole('button', { name: 'Seleccionar este club', exact: true }).first().click();
    await page.getByRole('button', { name: 'Confirmar vinculación', exact: true }).click();
    await page.getByRole('tab', { name: 'Ligas', exact: true }).click(); await page.getByRole('button', { name: 'Ver clasificación: ZERO SILVER' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Actualizar', exact: true }).count(), 0);
    await swipeTouch(page, { dx: 142, dy: 15 });
    assert.equal(vpgCalls, 1, 'horizontal gestures do not reload competitions');
    const scroller = page.getByRole('heading', { name: 'VPG', exact: true });
    const scrollTop = (top) => scroller.evaluate((element, value) => {
      let parent = element.parentElement;
      while (parent && getComputedStyle(parent).overflowY !== 'auto') parent = parent.parentElement;
      if (!parent) throw new Error('No vertical scroller');
      parent.scrollTop = value;
      return parent.scrollTop;
    }, top);
    assert.ok(await scrollTop(420) > 0);
    await swipeTouch(page);
    assert.equal(vpgCalls, 1, 'pulling inside a scrolled list does not refresh it');
    assert.equal(await scrollTop(0), 0);
    failure = true; await swipeTouch(page);
    await page.getByText('No se pudo actualizar VPG. Inténtalo de nuevo.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Ver clasificación: ZERO SILVER' }).waitFor();
    assert.equal(await page.getByText('Se muestran los últimos datos cargados; pueden estar desactualizados.', { exact: true }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Desvincular club de EA', exact: true }).count(), 0);
    failure = false;
    await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await page.getByText('No se pudo actualizar VPG. Inténtalo de nuevo.', { exact: true }).waitFor({ state: 'hidden' });
    await page.reload(); await page.getByText('Vincula tu club de EA', { exact: true }).waitFor();
    assert.equal(vpgCalls, 3, 'public demonstration does not persist a real club association');
  } finally { await context.close(); }
});

test('EA search and confirmation show the game crest and exact region code when provided', async () => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 320, height: 700 } }); const page = await context.newPage();
  const crestUrl = 'https://eafc24.content.easports.com/fifa/fltOnlineAssets/24B23FDE-7835-41C2-87A2-F453DFDB2E82/2024/fcweb/crests/256x256/l99160628.png';
  await page.route('https://eafc24.content.easports.com/**', route => route.fulfill({ path: path.resolve('assets/images/icon.png'), contentType: 'image/png' }));
  await page.route('**/.netlify/functions/ea-clubs?*', route => route.fulfill({ json: { source: 'ea', clubs: [{ id: '16306', name: 'Wabi Sabi', platform: 'common-gen5', stadium: 'Siempre Wabi', crestUrl, regionCode: 'SEU3', regionId: '1397052723' }] } }));
  try {
    await page.goto(origin + '/competitions-preview');
    await page.getByRole('textbox', { name: 'Nombre del club en EA', exact: true }).fill('Wabi Sabi');
    await page.getByRole('button', { name: 'Buscar club en EA', exact: true }).click();
    await page.getByLabel('Escudo de Wabi Sabi en EA', { exact: true }).waitFor();
    await page.getByText('Región de EA: Sur de Europa 3 (SEU3)', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Seleccionar este club', exact: true }).click();
    assert.equal(await page.getByText('Región de EA: Sur de Europa 3 (SEU3)', { exact: true }).count(), 1);
    assert.equal(await page.getByLabel('Escudo de Wabi Sabi en EA', { exact: true }).count(), 1);
    assert.equal(await page.getByRole('textbox', { name: 'Nombre del club en EA', exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  } finally { await context.close(); }
});

test('standings headings stay aligned with fixed and scrolling cells on narrow and wide screens', async () => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  try {
    await page.goto(origin + '/competitions-preview');
    await page.getByRole('button', { name: 'Explorar ejemplo de WABI SABI', exact: true }).click();
    await page.getByRole('tab', { name: 'Ligas', exact: true }).click();
    await page.getByRole('button', { name: 'Ver clasificación: CUARTA DIVISION B' }).click();
    await page.getByTestId('standings-metrics-header').waitFor();
    const measure = () => page.evaluate(() => {
      const root = id => document.querySelector('[data-testid="' + id + '"]');
      const bounds = node => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      const cells = id => Array.from(root(id).children, bounds);
      const rows = prefix => Array.from(document.querySelectorAll('[data-testid^="standings-' + prefix + '-"]:not([data-testid$="-header"])'), bounds);
      return { fixedHeader: cells('standings-fixed-header'), metricHeader: cells('standings-metrics-header'),
        ownFixed: cells('standings-fixed-wabisabi-eclub'), ownMetrics: cells('standings-metrics-wabisabi-eclub'),
        fixedRows: rows('fixed'), metricRows: rows('metrics') };
    });
    const close = (a, b) => assert.ok(Math.abs(a-b)<=1, `${a} does not align with ${b}`);
    const align = data => {
      assert.equal(data.metricHeader.length, 7);
      assert.equal(data.fixedRows.length, 18);
      close(data.fixedHeader[2].x, data.ownFixed[2].x); // Equipo and team name, after crest space.
      close(data.fixedHeader[3].x + data.fixedHeader[3].width, data.ownFixed[3].x + data.ownFixed[3].width); // Pts.
      data.metricHeader.forEach((header, i) => {
        close(header.x, data.ownMetrics[i].x);
        close(header.width, data.ownMetrics[i].width);
      });
      data.fixedRows.forEach((row, i) => { close(row.y, data.metricRows[i].y); close(row.height, data.metricRows[i].height); });
    };
    const dg = page.getByTestId('standings-metrics-header').locator(':scope > *').last();
    assert.equal(await dg.textContent(), 'DG');
    assert.equal(await page.getByTestId('standings-metrics-wabisabi-eclub').locator(':scope > *').last().textContent(), '+12');
    assert.ok((await page.locator('[data-testid^="standings-metrics-"]:not([data-testid$="-header"]) > :last-child').allTextContents()).some(text => text.startsWith('−')));
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({ width, height: 780 });
      await page.waitForFunction(expected => document.querySelector('[data-testid="standings-fixed-header"]')?.getBoundingClientRect().width === expected, width < 370 ? 155 : 192);
      const scroll = page.getByTestId('standings-scroll');
      await scroll.evaluate(element => { element.scrollLeft = 0; });
      align(await measure());
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (width < 500) {
        const before = await measure();
        const jump = page.getByRole('button', { name: 'Ir a diferencia de goles', exact: true });
        await jump.click();
        await page.waitForFunction(() => {
          const element = document.querySelector('[data-testid="standings-scroll"]');
          return element && element.scrollLeft > 0 && element.scrollWidth - element.clientWidth - element.scrollLeft <= 1;
        }, null, { timeout: 5000 });
        const after = await measure();
        align(after);
        close(before.ownFixed[3].x, after.ownFixed[3].x);
        assert.ok(after.metricHeader.at(-1).x > after.ownFixed[3].x);
        const scroller = await scroll.boundingBox();
        assert.ok(after.metricHeader.at(-1).x + after.metricHeader.at(-1).width <= scroller.x + scroller.width + 1);
      }
    }
  } finally { await context.close(); }
});

test('fixture headings distinguish the VPG communities without losing the league or round', async () => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 320, height: 700 } });
  const page = await context.newPage();
  try {
    await page.goto(origin + '/competitions-preview');
    await page.getByRole('button', { name: 'Explorar ejemplo de WABI SABI', exact: true }).click();
    await page.getByRole('tab', { name: 'Calendario', exact: true }).click();
    for (const [league, community] of [['CUARTA DIVISION B', 'VPG España'], ['ZERO SILVER', 'VPG ESPAÑA ZERO']]) {
      const header = page.getByTestId('fixture-heading').filter({ has: page.getByText(league, { exact: true }) }).first();
      await header.waitFor();
      const title = await header.getByText(league, { exact: true }).boundingBox();
      const badge = await header.getByText(community, { exact: true }).boundingBox();
      const round = await header.getByText(/^Jornada \d+$/).boundingBox();
      const container = await header.boundingBox();
      assert.ok(title.x + title.width <= badge.x && badge.x + badge.width <= round.x);
      assert.ok(round.x + round.width <= container.x + container.width + 1);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  } finally { await context.close(); }
});

test('the standings title fits a regular phone and never strands the division suffix', async () => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 393, height: 852 } });
  try {
    const page = await context.newPage();
    await page.goto(origin + '/competitions-preview');
    await page.getByRole('button', { name: 'Explorar ejemplo de WABI SABI', exact: true }).click();
    await page.getByRole('tab', { name: 'Ligas', exact: true }).click();
    await page.getByRole('button', { name: 'Ver clasificación: CUARTA DIVISION B', exact: true }).click();
    const title = page.getByRole('heading', { name: 'CUARTA DIVISION B', exact: true });
    const dimensions = () => title.evaluate(el => {
      const node = el.firstChild;
      const string = el.textContent;
      const measure = (from, to) => {
        const r = document.createRange();
        r.setStart(node, from);
        r.setEnd(node, to);
        return [...r.getClientRects()].map(box => ({top: box.top, right: box.right}));
      };
      const lastWord = string.indexOf('DIVISION');
      const letter = string.lastIndexOf('B');
      const full = measure(0, string.length);
      return {
        lines: full.length,
        right: Math.max(...full.map(rect => rect.right)),
        divisionLine: measure(lastWord, lastWord + 1)[0].top,
        letterLine: measure(letter, letter + 1)[0].top,
        font: getComputedStyle(el).fontSize,
      };
    });
    let measured = await dimensions();
    assert.equal(measured.lines, 1, 'the reported title fits at iPhone width');
    assert.ok(measured.right <= 393);
    for (const width of [320, 1024]) {
      await page.setViewportSize({ width, height: 852 });
      // React Native Web receives a resize event asynchronously.
      await page.waitForFunction(size => {
        const heading = [...document.querySelectorAll('h1,h2,[role="heading"]')]
          .find(node => node.textContent.replace(/\s+/g, ' ') === 'CUARTA DIVISION B');
        return heading && getComputedStyle(heading).fontSize === size;
      }, width === 320 ? '23px' : '32px');
      measured = await dimensions();
      assert.equal(measured.divisionLine, measured.letterLine);
      assert.ok(measured.right <= width);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    assert.equal(measured.font, '32px', 'desktop type size is unchanged');
    await page.getByRole('button', { name: 'Volver', exact: true }).click();
    await page.getByRole('tab', { name: 'Ligas', exact: true }).waitFor();
  } finally { await context.close(); }
});
