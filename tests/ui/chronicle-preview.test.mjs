import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';

test('isolated chronicle preview saves settings and opens sample history', async () => {
  const root=path.resolve(process.env.CONVOSQUAD_UI_ROOT || 'dist');
  const server=createServer(async (req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const relative=pathname.replace(/^\/+/, '');
    if (relative.split('/').includes('..')) {res.writeHead(400).end();return;}
    const file=path.join(root,relative.includes('.') ? relative : relative+'.html');
    try {
      res.setHeader('content-type',file.endsWith('.html')?'text/html':file.endsWith('.js')?'text/javascript':'application/octet-stream');
      res.end(await readFile(file));
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,args:['--no-sandbox']});
    const page=await browser.newPage({locale:'es-ES',viewport:{width:390,height:844}});
    const services=[];
    page.on('request',req=>{ if(/preview\.invalid|supabase\.co|cloudflare\.com/.test(req.url())) services.push(req.url()); });
    await page.goto(`http://127.0.0.1:${server.address().port}/chronicle-preview`);
    page.on('pageerror', error => console.error(error));
    try { await page.getByText('Solo los capitanes la ven hasta que uno decida publicarla.',{exact:true}).waitFor({timeout:8000}); }
    catch (error) { console.error(await page.locator('body').innerText()); throw error; }
    await page.getByText('Automática',{exact:true}).click();
    await page.getByPlaceholder(/Ejemplo: sé directo/).fill('Valora a los delanteros según sus minutos.');
    await page.getByRole('button',{name:'Guardar configuración',exact:true}).click();
    await page.getByText('Configuración guardada.',{exact:true}).waitFor();
    await page.reload();
    assert.equal(await page.getByPlaceholder(/Ejemplo: sé directo/).inputValue(),'Valora a los delanteros según sus minutos.');
    await page.getByText(/La próxima crónica aparecerá en Inicio/).waitFor();
    await page.getByText('Analista · Crónicas',{exact:true}).click();
    await page.getByText('Las últimas 20 crónicas publicadas del club.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Leer crónica',exact:true}).first().click();
    await page.getByText(/26 de 30 pases en 60 minutos/).waitFor();
    assert.deepEqual(services,[]);
  } finally {await browser?.close(); await new Promise(resolve=>server.close(resolve));}
});
