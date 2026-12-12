// Prueba real del vínculo cartera↔nodo con una MetaMask simulada
// (window.ethereum), que es lo que no se puede probar en Node.
// Requiere el relé en marcha: PORT=10099 DATA_DIR=/tmp/wt-vinculo node server.js
// Uso:  node test/repro-vinculo-cartera.mjs
import { spawn } from 'node:child_process';
import { setTimeout as espera } from 'node:timers/promises';
import { Wallet } from 'ethers';
import { chromium } from 'playwright';

const PORT = process.env.PORT || 10099;
const BASE = `http://localhost:${PORT}`;

const relé = spawn('node', ['server.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: '/tmp/wt-vinculo-prueba' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
relé.stdout.on('data', (d) => process.env.VERBOSE && process.stdout.write(`[relé] ${d}`));

async function esperaRelé() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await fetch(`${BASE}/api/status`);
      if (r.ok) return;
    } catch {}
    await espera(250);
  }
  throw new Error('el relé no arrancó');
}

const fallos = [];
function comprueba(condicion, texto) {
  console.log(`${condicion ? '✓' : '✗'} ${texto}`);
  if (!condicion) fallos.push(texto);
}

try {
  await esperaRelé();

  const cartera = Wallet.createRandom();
  const otra = Wallet.createRandom();

  // El chromium del sistema sirve cuando no se han descargado los de Playwright.
  const browser = await chromium
    .launch()
    .catch(() => chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' }));
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('[página] error:', m.text());
  });

  // MetaMask simulada: firma con la clave de la cartera de prueba.
  await page.addInitScript(
    ({ pk, direccion }) => {
      const manejadores = {};
      window.ethereum = {
        isMetaMask: true,
        _accounts: [direccion],
        async request({ method, params }) {
          if (method === 'eth_requestAccounts' || method === 'eth_accounts') return this._accounts;
          if (method === 'eth_chainId') return '0x89';
          if (method === 'eth_getBalance') return '0xde0b6b3a7640000'; // 1 POL
          if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
          if (method === 'personal_sign') {
            const w = new window.ethers.Wallet(pk);
            const msg = params[0];
            return w.signMessage(window.ethers.isHexString(msg) ? window.ethers.getBytes(msg) : msg);
          }
          throw new Error(`método no simulado: ${method}`);
        },
        on(evento, cb) {
          (manejadores[evento] = manejadores[evento] || []).push(cb);
        },
        __emit(evento, datos) {
          (manejadores[evento] || []).forEach((cb) => cb(datos));
        },
      };
    },
    { pk: cartera.privateKey, direccion: cartera.address },
  );

  await page.goto(`${BASE}/index.html?relay=${encodeURIComponent(BASE)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof state !== 'undefined' && Boolean(state.identity) && state.connected === true, null, { timeout: 20000 });
  const peerId = await page.evaluate(() => state.identity.peerId);

  // 0. El botón de la barra, junto a las banderas, arranca sin cartera.
  const barraInicial = await page.evaluate(() => {
    const b = document.querySelector('#btn-dash-cartera');
    const p = document.querySelector('#dash-cartera-punto');
    return b && p ? { titulo: b.title, punto: p.className } : null;
  });
  comprueba(Boolean(barraInicial), 'la barra tiene el botón de cartera junto a las banderas');
  comprueba(
    Boolean(barraInicial) && barraInicial.titulo === 'Conectar cartera' && !barraInicial.punto.includes('ok'),
    'sin cartera, el botón de la barra invita a conectar',
  );

  // 1. Sin cartera: la tarjeta invita a conectar.
  comprueba(
    (await page.textContent('#wallet-status-text')).includes('Conectar cartera'),
    'la tarjeta pide conectar la cartera',
  );

  // 2. El modal ofrece MetaMask como primera opción.
  // La tarjeta vive en la pantalla de minería, que puede estar oculta: se
  // pulsa por código para no depender de la navegación.
  await page.evaluate(() => document.querySelector('#connect-wallet-box').click());
  await page.waitForSelector('#btn-wallet-injected', { timeout: 5000 });
  comprueba(
    (await page.textContent('.modal-body, #modal-body, body').catch(() => '')).includes('MetaMask'),
    'el modal menciona MetaMask',
  );

  // 3. Conectar y firmar vincula el nodo en el relé.
  await page.click('#btn-wallet-injected');
  await page.waitForFunction(() => state.walletVinculada === true, null, { timeout: 15000 });
  comprueba(
    (await page.textContent('#wallet-status-text')).includes('vinculada'),
    'la tarjeta confirma “Cartera vinculada”',
  );
  const barraVinculada = await page.evaluate(() => {
    const b = document.querySelector('#btn-dash-cartera');
    const p = document.querySelector('#dash-cartera-punto');
    return { titulo: b.title, punto: p.className };
  });
  comprueba(barraVinculada.punto.includes('ok'), 'el punto de la barra se pone verde al vincular');
  comprueba(
    barraVinculada.titulo.includes('vinculada'),
    'el botón de la barra avisa de que la cartera está vinculada',
  );
  // Pulsarlo ya vinculada abre el detalle, sin pedir otra firma.
  await page.evaluate(() => document.querySelector('#btn-dash-cartera').click());
  await espera(400);
  comprueba(
    (await page.evaluate(() => state.walletVinculada)) === true,
    'pulsar el botón de la barra no rompe el vínculo',
  );

  const enRelay = await (await fetch(`${BASE}/api/wallets/${peerId}`)).json();
  comprueba(
    enRelay.wallet && enRelay.wallet.address.toLowerCase() === cartera.address.toLowerCase(),
    'el relé tiene la cartera firmada por el nodo',
  );

  // 3b. Una cartera vinculada pero sin POL se avisa antes de intentar cobrar.
  await page.evaluate(() => {
    state.polCartera = 0;
    updateWalletUI();
  });
  comprueba(
    (await page.textContent('#wallet-status-text')).includes('sin POL'),
    'sin POL, la tarjeta avisa antes de cobrar',
  );
  comprueba(
    (await page.evaluate(() => document.querySelector('#dash-cartera-punto').className)).includes('aviso'),
    'sin POL, el punto de la barra queda en aviso',
  );
  await page.evaluate(() => {
    state.polCartera = 1;
    updateWalletUI();
  });
  comprueba(
    (await page.textContent('#wallet-status-text')).includes('Cartera vinculada ✅'),
    'con POL, la tarjeta vuelve a verde',
  );

  // 3c. Si MetaMask entrega otra cuenta, la tarjeta lo dice en vez de callarse.
  await page.evaluate(() => {
    state.cuentaActiva = '0x1111111111111111111111111111111111111111';
    updateWalletUI();
  });
  comprueba(
    (await page.textContent('#wallet-status-text')).includes('Otra cuenta en MetaMask'),
    'con otra cuenta activa, la tarjeta avisa',
  );
  await page.evaluate(() => {
    state.cuentaActiva = state.wallet;
    updateWalletUI();
  });
  comprueba(
    (await page.textContent('#wallet-status-text')).includes('Cartera vinculada ✅'),
    'con la cuenta correcta, la tarjeta vuelve a verde',
  );

  // 4. Tocar de nuevo, ya vinculada, no vuelve a pedir firma ni rompe nada.
  // La tarjeta vive en la pantalla de minería, que puede estar oculta: se
  // pulsa por código para no depender de la navegación.
  await page.evaluate(() => document.querySelector('#connect-wallet-box').click());
  await espera(600);
  comprueba(
    (await page.evaluate(() => state.walletVinculada)) === true,
    'la segunda pulsación conserva el vínculo',
  );
  await page.keyboard.press('Escape').catch(() => {});

  // 5. Cambiar de cuenta en MetaMask invalida el vínculo hasta firmar otra vez.
  await page.evaluate((dir) => {
    window.ethereum._accounts = [dir];
    window.ethereum.__emit('accountsChanged', [dir]);
  }, otra.address);
  await espera(400);
  comprueba(
    (await page.evaluate(() => state.walletVinculada)) === false,
    'cambiar de cuenta marca la cartera como sin vincular',
  );
  comprueba(
    (await page.textContent('#wallet-status-text')).includes('sin vincular'),
    'la tarjeta avisa de que falta vincular',
  );

  await browser.close();
} catch (err) {
  console.error('La prueba no pudo completarse:', err);
  fallos.push(String(err));
} finally {
  relé.kill('SIGTERM');
  await espera(300);
}

console.log(fallos.length ? `\n${fallos.length} comprobaciones fallidas` : '\nTodo correcto');
process.exit(fallos.length ? 1 : 0);
