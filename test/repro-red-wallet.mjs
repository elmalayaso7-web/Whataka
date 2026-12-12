// La app pedía a la wallet cambiarse a Polygon Amoy cuando el relé aún no
// había respondido con la red del contrato. Esta prueba conecta una MetaMask
// simulada sin configuración del relé y comprueba a qué red se la manda.
// Uso:  node test/repro-red-wallet.mjs
import { spawn } from 'node:child_process';
import { setTimeout as espera } from 'node:timers/promises';
import { Wallet } from 'ethers';
import { chromium } from 'playwright';

const PORT = process.env.PORT || 10092;
const BASE = `http://localhost:${PORT}`;

const relé = spawn('node', ['server.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: '/tmp/wt-red-prueba' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
relé.stdout.on('data', (d) => process.env.VERBOSE && process.stdout.write(`[relé] ${d}`));

async function esperaRelé() {
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await fetch(`${BASE}/api/status`)).ok) return;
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
  const browser = await chromium
    .launch()
    .catch(() => chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' }));

  async function abrir(sinConfig) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.addInitScript(
      ({ pk, direccion }) => {
        window.__redesPedidas = [];
        window.ethereum = {
          isMetaMask: true,
          async request({ method, params }) {
            if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [direccion];
            // Arranca en Ethereum: así se ve si la app la mueve de red.
            if (method === 'eth_chainId') return '0x1';
            if (method === 'wallet_switchEthereumChain') {
              window.__redesPedidas.push(params[0].chainId);
              return null;
            }
            if (method === 'wallet_addEthereumChain') {
              window.__redesPedidas.push('add:' + params[0].chainId);
              return null;
            }
            if (method === 'personal_sign') {
              const w = new window.ethers.Wallet(pk);
              const msg = params[0];
              return w.signMessage(window.ethers.isHexString(msg) ? window.ethers.getBytes(msg) : msg);
            }
            throw new Error(`método no simulado: ${method}`);
          },
          on() {},
        };
      },
      { pk: cartera.privateKey, direccion: cartera.address },
    );
    await page.goto(`${BASE}/index.html?relay=${encodeURIComponent(BASE)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof state !== 'undefined' && state.connected === true, null, { timeout: 20000 });
    if (sinConfig) {
      await page.evaluate(() => {
        window.loadMiningConfig = async () => null;
      });
    }
    await page.evaluate(() => document.querySelector('#connect-wallet-box').click());
    await page.waitForSelector('#btn-wallet-injected', { timeout: 5000 });
    await page.click('#btn-wallet-injected');
    await espera(1200);
    const pedidas = await page.evaluate(() => window.__redesPedidas);
    await ctx.close();
    return pedidas;
  }

  const conConfig = await abrir(false);
  comprueba(conConfig.includes('0x89'), 'con configuración, la wallet va a Polygon real (0x89)');
  comprueba(!conConfig.some((r) => String(r).includes('13882')), 'con configuración, nunca pide Amoy');

  const sinConfig = await abrir(true);
  comprueba(
    !sinConfig.some((r) => String(r).includes('13882')),
    'sin configuración del relé, tampoco pide Amoy',
  );
  comprueba(sinConfig.includes('0x89'), 'sin configuración, asume Polygon real (0x89)');

  await browser.close();
  if (fallos.length) {
    console.log(`\n${fallos.length} fallo(s)`);
    process.exitCode = 1;
  } else {
    console.log('\nTodo correcto');
  }
} finally {
  relé.kill('SIGTERM');
}
