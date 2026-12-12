// Prueba real del panel de liquidez con una MetaMask simulada.
// Requiere el relé en marcha: node test/repro-liquidez.mjs
import { spawn } from 'node:child_process';
import { setTimeout as espera } from 'node:timers/promises';
import { Wallet } from 'ethers';
import { chromium } from 'playwright';

const PORT = process.env.PORT || 10098;
const BASE = `http://localhost:${PORT}`;
const CONTRATO = '0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130';
const ROUTER = '0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff';

const relé = spawn('node', ['server.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: '/tmp/wt-liquidez-prueba' },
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
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('[página] error:', m.text());
  });

  // MetaMask simulada: dueña del contrato, sin wtk y sin permiso previo.
  await page.addInitScript(
    ({ direccion, contrato, router }) => {
      // ethers todavía no está cargado cuando corre este script: la interfaz se
      // crea en la primera llamada.
      let ifaceToken = null;
      const interfaz = () => {
        ifaceToken =
          ifaceToken ||
          new window.ethers.Interface([
            'function owner() view returns (address)',
            'function balanceOf(address) view returns (uint256)',
            'function allowance(address,address) view returns (uint256)',
          ]);
        return ifaceToken;
      };
      window.__llamadas = [];
      window.__enviadas = [];
      let recibos = 0;
      window.ethereum = {
        isMetaMask: true,
        async request({ method, params }) {
          if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [direccion];
          if (method === 'eth_chainId') return '0x89';
          if (method === 'net_version') return '137';
          if (method === 'eth_blockNumber') return '0x5';
          if (method === 'eth_gasPrice') return '0x3b9aca00';
          if (method === 'eth_maxPriorityFeePerGas') return '0x3b9aca00';
          if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
          if (method === 'eth_getTransactionCount') return '0x0';
          if (method === 'eth_estimateGas') return '0x30d40';
          if (method === 'eth_getBlockByNumber') {
            return {
              number: '0x2',
              hash: `0x${'22'.repeat(32)}`,
              parentHash: `0x${'33'.repeat(32)}`,
              timestamp: '0x1',
              gasLimit: '0x1c9c380',
              gasUsed: '0x5208',
              baseFeePerGas: '0x3b9aca00',
              miner: `0x${'00'.repeat(20)}`,
              extraData: '0x',
              difficulty: '0x0',
              nonce: '0x0000000000000000',
              transactions: [],
            };
          }
          if (method === 'eth_getTransactionByHash') {
            return {
              hash: params[0],
              from: direccion,
              to: contrato,
              value: '0x0',
              nonce: '0x0',
              gasLimit: '0x30d40',
              gasPrice: '0x3b9aca00',
              maxFeePerGas: '0x3b9aca00',
              maxPriorityFeePerGas: '0x3b9aca00',
              chainId: '0x89',
              type: '0x2',
              blockNumber: '0x2',
              blockHash: `0x${'22'.repeat(32)}`,
              transactionIndex: '0x0',
              input: '0x',
            };
          }
          if (method === 'eth_getTransactionReceipt') {
            recibos += 1;
            return {
              transactionHash: params[0] || window.__enviadas[window.__enviadas.length - 1],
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
          if (method === 'personal_sign') return `0x${'11'.repeat(65)}`;
          if (method === 'eth_call') {
            const tx = params[0];
            const data = tx.data || tx.input;
            window.__llamadas.push({ to: tx.to, selector: data.slice(0, 10) });
            if (tx.to.toLowerCase() === contrato.toLowerCase()) {
              const trozo = interfaz().parseTransaction({ data });
              if (trozo.name === 'owner') return window.ethers.AbiCoder.defaultAbiCoder().encode(['address'], [direccion]);
              if (trozo.name === 'balanceOf') {
                return window.ethers.AbiCoder.defaultAbiCoder().encode(['uint256'], [window.__saldo || 0]);
              }
              if (trozo.name === 'allowance') {
                return window.ethers.AbiCoder.defaultAbiCoder().encode(['uint256'], [window.__permiso || 0]);
              }
            }
            throw new Error(`eth_call no simulado para ${tx.to}`);
          }
          if (method === 'eth_sendTransaction') {
            const tx = params[0];
            const hash = `0x${String(window.__enviadas.length + 1).padStart(64, '0')}`;
            window.__enviadas.push(hash);
            window.__llamadas.push({ to: tx.to, selector: (tx.data || '').slice(0, 10), data: tx.data, value: tx.value, gas: tx.gas });
            return hash;
          }
          throw new Error(`método no simulado: ${method}`);
        },
        on() {},
        removeListener() {},
      };
      window.__router = router;
    },
    { direccion: dueno.address, contrato: CONTRATO, router: ROUTER },
  );

  await page.goto(`${BASE}/index.html?relay=${encodeURIComponent(BASE)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof state !== 'undefined' && state.connected === true, null, {
    timeout: 20000,
  });

  // Lectura de cadena simulada: el par todavía no existe.
  await page.evaluate(({ contrato }) => {
    state.redLiquidez = {
      async call({ to }) {
        const iface = new window.ethers.Interface([
          'function owner() view returns (address)',
          'function getPair(address,address) view returns (address)',
        ]);
        if (to.toLowerCase() === contrato.toLowerCase()) {
          return window.ethers.AbiCoder.defaultAbiCoder().encode(['address'], [state.wallet]);
        }
        void iface;
        return window.ethers.AbiCoder.defaultAbiCoder().encode(['address'], [
          '0x0000000000000000000000000000000000000000',
        ]);
      },
    };
  }, { contrato: CONTRATO });

  // 0. Sin cartera conectada el panel no se muestra.
  const ocultoInicial = await page.evaluate(() => document.querySelector('#panel-liquidez').hidden);
  comprueba(ocultoInicial === true, 'sin cartera, el panel de liquidez está oculto');

  // 1. Se conecta la cartera dueña y el panel aparece.
  // Mismo camino que el botón de la tarjeta: conectar el proveedor inyectado.
  const conexion = await page.evaluate(async () => {
    try {
      const a = await connectInjectedWallet(window.ethereum);
      return { ok: a, wallet: state.wallet };
    } catch (e) {
      return { error: e.message };
    }
  });
  if (!conexion.ok) console.log('  conexión falló:', JSON.stringify(conexion));
  await page.waitForFunction(() => Boolean(state.wallet), null, { timeout: 15000 });
  await page.evaluate(() => {
    updateWalletUI();
    leerLiquidez();
  });
  await espera(800);
  const visible = await page.evaluate(() => {
    const p = document.querySelector('#panel-liquidez');
    return { oculto: p.hidden, estado: document.querySelector('#liq-estado').textContent };
  });
  comprueba(visible.oculto === false, 'con la cartera dueña, el panel se muestra');
  comprueba(/no existe/.test(visible.estado), 'dice que el par todavía no existe');

  // 2. Cantidades absurdas no llegan a la cadena.
  await page.fill('#liq-pol', '0.1');
  await page.click('#btn-crear-liquidez');
  await espera(200);
  const aviso = await page.textContent('#liq-log');
  comprueba(/al menos 0.5 POL/.test(aviso), 'rechaza menos de 0,5 POL sin enviar nada');
  comprueba(
    (await page.evaluate(() => window.__enviadas.length)) === 0,
    'no se envió ninguna transacción con datos inválidos',
  );

  // 3. Con datos válidos lo primero es sacar los wtk del fondo, con la cantidad
  //    exacta que se pidió (10000 wtk en wei).
  await page.fill('#liq-wtk', '10000');
  await page.fill('#liq-pol', '2');
  await page.click('#btn-crear-liquidez');
  await espera(1500);

  const rescate = await page.evaluate(() => {
    const iface = new window.ethers.Interface(['function rescueTokens(address to, uint256 amount)']);
    const enviada = window.__llamadas.filter((l) => l.selector === '0x57376198').pop();
    if (!enviada) return null;
    const { args } = iface.parseTransaction({ data: enviada.data });
    return { to: args[0], amount: args[1].toString() };
  });
  comprueba(rescate !== null, 'el primer paso rescata wtk del fondo');
  comprueba(
    rescate && rescate.to.toLowerCase() === dueno.address.toLowerCase(),
    'el rescate va a la cartera dueña',
  );
  comprueba(
    rescate && rescate.amount === '10000000000000000000000',
    `rescata 10.000 wtk → ${rescate && rescate.amount}`,
  );

  // 4. Con wtk y permiso ya en la cartera, va directo a crear el par en el
  //    router, con 2 POL de valor.
  await page.evaluate(() => {
    window.__saldo = 10000000000000000000000n;
    window.__permiso = 10000000000000000000000n;
    crearLiquidez();
  });
  await espera(1500);

  const liquidez = await page.evaluate(({ contrato, router }) => {
    const iface = new window.ethers.Interface([
      'function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable',
    ]);
    const enviada = window.__llamadas.filter((l) => String(l.to).toLowerCase() === router.toLowerCase()).pop();
    if (!enviada) return null;
    const { args } = iface.parseTransaction({ data: enviada.data });
    return {
      token: args[0],
      deseado: args[1].toString(),
      minimo: args[2].toString(),
      polMin: args[3].toString(),
      to: args[4],
      plazo: Number(args[5]),
      valor: BigInt(enviada.value || '0x0').toString(),
    };
  }, { contrato: CONTRATO, router: ROUTER });

  comprueba(liquidez !== null, 'crea el par llamando al router de QuickSwap');
  comprueba(liquidez && liquidez.token.toLowerCase() === CONTRATO.toLowerCase(), 'usa el token wtk correcto');
  comprueba(liquidez && liquidez.deseado === '10000000000000000000000', 'pone 10.000 wtk');
  comprueba(liquidez && liquidez.minimo === '9900000000000000000000', 'deja 1 % de margen en wtk');
  comprueba(liquidez && liquidez.valor === '2000000000000000000', 'manda 2 POL como valor');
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
