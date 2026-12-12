// Prueba real de liquidez.html (la página suelta para abrir dentro de MetaMask)
// con una MetaMask simulada. Uso: node test/repro-liquidez-pagina.mjs
import { spawn } from 'node:child_process';
import { setTimeout as espera } from 'node:timers/promises';
import { Wallet } from 'ethers';
import { chromium } from 'playwright';

const PORT = process.env.PORT || 10091;
const BASE = `http://localhost:${PORT}`;
const CONTRATO = '0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130';
const ROUTER = '0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff';

const relé = spawn('node', ['server.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: '/tmp/wt-liquidez-pagina' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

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

let browser;
try {
  await esperaRelé();
  const dueno = Wallet.createRandom();

  browser = await chromium
    .launch()
    .catch(() => chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' }));
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => console.log('[error página]', e.message));

  await page.addInitScript(
    ({ direccion, contrato }) => {
      const conSaldo = localStorage.getItem('simular-listo') === '1';
      let iface = null;
      const interfaz = () => {
        iface =
          iface ||
          new window.ethers.Interface([
            'function owner() view returns (address)',
            'function balanceOf(address) view returns (uint256)',
            'function allowance(address,address) view returns (uint256)',
          ]);
        return iface;
      };
      window.__enviadas = [];
      window.__saldo = conSaldo ? 10n ** 22n : 0n;
      window.__permiso = conSaldo ? 10n ** 22n : 0n;

      window.ethereum = {
        isMetaMask: true,
        async request({ method, params }) {
          if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [direccion];
          if (method === 'eth_chainId') return '0x89';
          if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
          if (method === 'eth_blockNumber') return '0x5';
          if (method === 'eth_gasPrice') return '0x3b9aca00';
          if (method === 'eth_maxPriorityFeePerGas') return '0x3b9aca00';
          if (method === 'eth_getTransactionCount') return '0x0';
          if (method === 'eth_estimateGas') return '0x30d40';
          if (method === 'eth_getBlockByNumber') return { number: '0x2', transactions: [] };
          if (method === 'eth_getTransactionByHash') {
            return { hash: params[0], from: direccion, to: contrato, value: '0x0', nonce: '0x0', gasLimit: '0x30d40', gasPrice: '0x3b9aca00', chainId: '0x89', type: '0x0', blockNumber: '0x2', blockHash: `0x${'22'.repeat(32)}`, transactionIndex: '0x0', input: '0x' };
          }
          if (method === 'eth_getTransactionReceipt') {
            return {
              transactionHash: params[0],
              status: '0x1',
              blockNumber: '0x2',
              blockHash: `0x${'22'.repeat(32)}`,
              logs: [],
              gasUsed: '0x5208',
              cumulativeGasUsed: '0x5208',
              effectiveGasPrice: '0x3b9aca00',
              from: direccion,
              to: contrato,
              contractAddress: null,
              transactionIndex: '0x0',
              type: '0x2',
            };
          }
          if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
          if (method === 'eth_call') {
            const tx = params[0];
            if (String(tx.to).toLowerCase() === '0x5757371414417b8c6caad45baef941abc7d3ab32') {
              // getPair: el par todavía no existe.
              return window.ethers.AbiCoder.defaultAbiCoder().encode(['address'], [
                '0x0000000000000000000000000000000000000000',
              ]);
            }
            if (String(tx.to).toLowerCase() !== contrato.toLowerCase()) {
              throw new Error(`eth_call no simulado para ${tx.to}`);
            }
            const trozo = interfaz().parseTransaction({ data: tx.data });
            const codificar = (tipos, valores) => window.ethers.AbiCoder.defaultAbiCoder().encode(tipos, valores);
            if (trozo.name === 'owner') return codificar(['address'], [direccion]);
            if (trozo.name === 'balanceOf') return codificar(['uint256'], [window.__saldo]);
            if (trozo.name === 'allowance') return codificar(['uint256'], [window.__permiso]);
            throw new Error(`función no simulada: ${trozo.name}`);
          }
          if (method === 'eth_sendTransaction') {
            const tx = params[0];
            const hash = `0x${String(window.__enviadas.length + 1).padStart(64, '0')}`;
            window.__enviadas.push({ to: tx.to, data: tx.data, value: tx.value, hash });
            return hash;
          }
          throw new Error(`método no simulado: ${method}`);
        },
        on() {},
        removeListener() {},
      };
    },
    { direccion: dueno.address, contrato: CONTRATO },
  );

  await page.goto(`${BASE}/liquidez.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#cuenta').textContent !== 'sin conectar', null, {
    timeout: 20000,
  });

  // 1. La página se conecta sola y reconoce al dueño.
  const inicial = await page.evaluate(() => ({
    cuenta: document.querySelector('#cuenta').textContent,
    par: document.querySelector('#par').textContent,
    boton: document.querySelector('#btn-crear').disabled,
    wtk: document.querySelector('#wtk').textContent,
  }));
  comprueba(/…/.test(inicial.cuenta), `muestra la cartera conectada → ${inicial.cuenta}`);
  comprueba(/no existe/.test(inicial.par), `dice que el par no existe → ${inicial.par}`);
  comprueba(inicial.boton === false, 'el botón está activo para la cartera dueña');
  comprueba(/^0 wtk$/.test(inicial.wtk), `muestra 0 wtk de saldo → ${inicial.wtk}`);

  // 2. Sin wtk ni permiso: primero rescata del fondo.
  await page.click('#btn-crear');
  await espera(1500);
  const rescate = await page.evaluate(() => {
    const iface = new window.ethers.Interface(['function rescueTokens(address to, uint256 amount)']);
    const enviada = window.__enviadas.find((e) => e.data.startsWith('0x57376198'));
    if (!enviada) return null;
    const { args } = iface.parseTransaction({ data: enviada.data });
    return { to: args[0], amount: args[1].toString(), pasos: document.querySelector('#log').textContent };
  });
  comprueba(rescate !== null, 'el primer paso rescata wtk del fondo');
  comprueba(rescate && rescate.amount === '10000000000000000000000', 'rescata 10.000 wtk');
  comprueba(rescate && /1\/3/.test(rescate.pasos), 'numera los pasos en pantalla');

  // 3. Con wtk y permiso ya puestos: va directo al router.
  await page.evaluate(() => localStorage.setItem('simular-listo', '1'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#cuenta').textContent !== 'sin conectar', null, {
    timeout: 20000,
  });
  await page.click('#btn-crear');
  await espera(1500);

  const liquidez = await page.evaluate(({ router }) => {
    const iface = new window.ethers.Interface([
      'function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable',
    ]);
    const enviada = window.__enviadas.find((e) => String(e.to).toLowerCase() === router.toLowerCase());
    if (!enviada) return null;
    const { args } = iface.parseTransaction({ data: enviada.data });
    return {
      deseado: args[1].toString(),
      minimo: args[2].toString(),
      polMin: args[3].toString(),
      plazo: Number(args[5]),
      valor: BigInt(enviada.value || '0x0').toString(),
      total: window.__enviadas.length,
    };
  }, { router: ROUTER });

  comprueba(liquidez !== null, 'llama al router para crear el par');
  comprueba(liquidez && liquidez.deseado === '10000000000000000000000', 'pone 10.000 wtk');
  comprueba(liquidez && liquidez.minimo === '9900000000000000000000', 'deja 1 % de margen');
  comprueba(liquidez && liquidez.valor === '2000000000000000000', 'manda 2 POL');
  comprueba(liquidez && liquidez.total === 1, 'con el permiso ya dado, solo manda una transacción');
  comprueba(liquidez && liquidez.plazo > Math.floor(Date.now() / 1000), 'el plazo está en el futuro');

  await browser.close();
} catch (err) {
  console.error('✗ fallo inesperado:', err.message);
  fallos.push(err.message);
  if (browser) await browser.close().catch(() => {});
} finally {
  relé.kill();
}

if (fallos.length) {
  console.error(`\n${fallos.length} fallo(s)`);
  process.exit(1);
}
console.log('\nTodo correcto');
