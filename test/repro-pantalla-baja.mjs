// En el navegador de MetaMask la pantalla es más baja que 884px. Antes el
// final de la pestaña de minería quedaba cortado y el botón de cobrar no se
// podía tocar. Esta prueba comprueba que se llega a él en pantallas bajas.
// Uso:  node test/repro-pantalla-baja.mjs
import { spawn } from 'node:child_process';
import { setTimeout as espera } from 'node:timers/promises';
import { chromium } from 'playwright';

const PORT = process.env.PORT || 10091;
const BASE = `http://localhost:${PORT}`;
const relé = spawn('node', ['server.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: '/tmp/wt-baja' },
  stdio: 'ignore',
});

for (let i = 0; i < 60; i += 1) {
  try {
    if ((await fetch(`${BASE}/api/status`)).ok) break;
  } catch {}
  await espera(250);
}

const fallos = [];
const comprueba = (ok, texto) => {
  console.log(`${ok ? '✓' : '✗'} ${texto}`);
  if (!ok) fallos.push(texto);
};

const browser = await chromium
  .launch()
  .catch(() => chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' }));

try {
  for (const [ancho, alto] of [[360, 600], [360, 520]]) {
    const ctx = await browser.newContext({ viewport: { width: ancho, height: alto }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/index.html?relay=${encodeURIComponent(BASE)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof state !== 'undefined' && state.connected === true, null, { timeout: 20000 });
    // La pantalla de bienvenida va encima y se retira sola al arrancar.
    await page.waitForFunction(
      () => document.querySelector('#splash-screen').classList.contains('hide'),
      null,
      { timeout: 10000 },
    );
    await espera(300);

    const medidas = await page.evaluate(() => ({
      cuerpo: document.body.getBoundingClientRect().height,
      app: document.querySelector('.mobile-app').getBoundingClientRect().height,
      ventana: window.innerHeight,
    }));
    comprueba(
      medidas.cuerpo <= medidas.ventana + 1 && medidas.app <= medidas.ventana + 1,
      `${ancho}x${alto}: la app mide lo que la pantalla (${Math.round(medidas.app)} ≤ ${medidas.ventana})`,
    );

    // Los dos cuadritos de cobro se ven sin bajar nada.
    const cuadro = await page.locator('#btn-reclamar-arriba').boundingBox();
    comprueba(
      Boolean(cuadro) && cuadro.y >= 0 && cuadro.y + cuadro.height <= alto,
      `${ancho}x${alto}: el cuadrito de reclamar se ve sin desplazar`,
    );

    await page.evaluate(() => {
      switchTab('tab-mining');
      const t = document.querySelector('#tab-mining');
      t.scrollTop = t.scrollHeight;
    });
    await espera(400);

    const caja = await page.locator('#btn-send-report').boundingBox();
    comprueba(
      Boolean(caja) && caja.y >= 0 && caja.y + caja.height <= alto + 1,
      `${ancho}x${alto}: el botón de cobrar cabe en pantalla`,
    );
    const alcanzable = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return Boolean(el && el.closest('#btn-send-report'));
      },
      { x: caja.x + caja.width / 2, y: caja.y + caja.height / 2 },
    );
    comprueba(alcanzable, `${ancho}x${alto}: se puede tocar el botón de cobrar`);
    await ctx.close();
  }

  if (fallos.length) {
    console.log(`\n${fallos.length} fallo(s)`);
    process.exitCode = 1;
  } else {
    console.log('\nTodo correcto');
  }
} finally {
  await browser.close();
  relé.kill('SIGTERM');
}
