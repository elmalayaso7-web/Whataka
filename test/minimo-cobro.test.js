'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { ethers } = require('ethers');
const donaciones = require('../lib/donaciones');
const referidos = require('../lib/referidos');

const PORT = 19890;
const BASE = `http://127.0.0.1:${PORT}`;
const WS_URL = `ws://127.0.0.1:${PORT}/relay`;
const SIGNER_KEY = '0x' + '22'.repeat(32);
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'whataka-minimo-'));

let child;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function nodo() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  return {
    peerId: 'wt1' + referidos.base58(crypto.createHash('sha256').update(spki).digest()),
    signPub: Buffer.from(spki).toString('base64'),
    firmar: (m) => crypto.sign('sha256', Buffer.from(m), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64'),
  };
}

function abrir() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

async function esperarSalud() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      /* arrancando */
    }
    await wait(200);
  }
  throw new Error('el relé no arrancó');
}

test.before(async () => {
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      CHAIN_ID: '80002',
      MINING_CONTRACT: '0x' + 'cd'.repeat(20),
      REPORT_SIGNER_KEY: SIGNER_KEY,
      DONATION_WALLET: '0x' + 'ef'.repeat(20),
      DATA_DIR,
      REQUIRE_IDENTITY: '0',
      CLAIM_COOLDOWN_SECONDS: '0',
    },
    stdio: 'ignore',
  });
  await esperarSalud();
});

test.after(() => {
  if (child) child.kill('SIGTERM');
});

test('la configuración publica el mínimo de cobro', async () => {
  const cfg = await (await fetch(`${BASE}/api/mining/config`)).json();
  assert.equal(cfg.minClaimFormatted, '1.0');
  assert.equal(cfg.minClaimWei, (10n ** 18n).toString());
});

test('con menos del mínimo no se firma vale y las unidades siguen pendientes', async () => {
  const minero = nodo();
  const otro = nodo();
  const cartera = ethers.Wallet.createRandom();

  const mensaje = donaciones.mensajeRegistroCartera(minero.peerId, cartera.address);
  const alta = await fetch(`${BASE}/api/wallets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      peerId: minero.peerId,
      address: cartera.address,
      signature: await cartera.signMessage(mensaje),
      signPub: minero.signPub,
      nodeSignature: minero.firmar(mensaje),
    }),
  });
  assert.equal(alta.status, 200);

  const a = await abrir();
  const b = await abrir();
  a.send(JSON.stringify({ t: 'hello', id: minero.peerId, name: 'Minero' }));
  b.send(JSON.stringify({ t: 'hello', id: otro.peerId, name: 'Otro' }));
  await wait(150);
  // 3 sobres = 15 puntos = 0.015 WTK, muy por debajo de 1 WTK.
  for (let i = 0; i < 3; i += 1) a.send(JSON.stringify({ t: 'msg', to: otro.peerId, iv: 'iv', ct: 'ct' }));
  await wait(200);

  const pedir = () =>
    fetch(`${BASE}/api/mining/voucher`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: cartera.address, peerId: minero.peerId }),
    });

  const corto = await pedir();
  assert.equal(corto.status, 400);
  const datos = await corto.json();
  assert.match(datos.error, /mínimo de cobro/);
  assert.equal(datos.rewardFormatted, '0.015');
  assert.equal(datos.faltaFormatted, '0.985');

  // Lo medido sigue ahí: el rechazo no gasta nada.
  const estado = await (await fetch(`${BASE}/api/mining/status/${minero.peerId}`)).json();
  assert.equal(estado.claimable.relay, '3');

  // Con 200 sobres más (1000 puntos = 1 WTK) ya se puede cobrar.
  for (let i = 0; i < 200; i += 1) a.send(JSON.stringify({ t: 'msg', to: otro.peerId, iv: 'iv', ct: 'ct' }));
  await wait(400);
  const largo = await pedir();
  assert.equal(largo.status, 200);
  const vale = await largo.json();
  assert.ok(Number(vale.rewardFormatted) >= 1);
  assert.match(vale.reportHash, /^0x[0-9a-f]{64}$/);

  a.close();
  b.close();
});
