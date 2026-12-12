'use strict';

// Un vale que caduca sin usarse no puede dejar las unidades "gastadas": la
// consulta de lo pendiente tiene que volver a verlas sin que nadie pida otro
// vale. Es lo que hacía que la app dijera "nada que reclamar" tras un intento
// fallido sin gas.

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

const PORT = 19891;
const BASE = `http://127.0.0.1:${PORT}`;
const WS_URL = `ws://127.0.0.1:${PORT}/relay`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'whataka-caducado-'));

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

test.before(async () => {
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      CHAIN_ID: '80002',
      MINING_CONTRACT: '0x' + 'cd'.repeat(20),
      REPORT_SIGNER_KEY: '0x' + '33'.repeat(32),
      DONATION_WALLET: '0x' + 'ef'.repeat(20),
      DATA_DIR,
      REQUIRE_IDENTITY: '0',
      CLAIM_COOLDOWN_SECONDS: '0',
      VOUCHER_TTL_SECONDS: '1',
      MIN_CLAIM_WEI: '0',
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 80; i += 1) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch {
      /* arrancando */
    }
    await wait(200);
  }
  throw new Error('el relé no arrancó');
});

test.after(() => {
  if (child) child.kill('SIGTERM');
});

test('lo pendiente vuelve solo cuando el vale caduca', async () => {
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

  const a = new WebSocket(WS_URL);
  const b = new WebSocket(WS_URL);
  await new Promise((r) => a.on('open', r));
  await new Promise((r) => b.on('open', r));
  a.send(JSON.stringify({ t: 'hello', id: minero.peerId, name: 'Minero' }));
  b.send(JSON.stringify({ t: 'hello', id: otro.peerId, name: 'Otro' }));
  await wait(150);
  for (let i = 0; i < 3; i += 1) a.send(JSON.stringify({ t: 'msg', to: otro.peerId, iv: 'iv', ct: 'ct' }));
  await wait(250);

  const estado = () => fetch(`${BASE}/api/mining/status/${minero.peerId}`).then((r) => r.json());
  const pedirVale = () =>
    fetch(`${BASE}/api/mining/voucher`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: cartera.address, peerId: minero.peerId }),
    }).then(async (r) => ({ status: r.status, datos: await r.json() }));

  assert.equal((await estado()).claimable.relay, '3', 'antes de pedir el vale está todo pendiente');

  const primero = await pedirVale();
  assert.equal(primero.status, 200);
  assert.equal((await estado()).claimable.relay, '0', 'el vale vigente retiene las unidades');

  // El contrato acepta `block.timestamp <= deadline`, así que el vale sigue
  // siendo válido durante su último segundo: hay que pasar de largo.
  await wait(2200);

  assert.equal(
    (await estado()).claimable.relay,
    '3',
    'al caducar, las unidades vuelven a estar pendientes sin pedir otro vale',
  );

  const segundo = await pedirVale();
  assert.equal(segundo.status, 200);
  assert.notEqual(segundo.datos.reportHash, primero.datos.reportHash, 'el vale nuevo es distinto');
  assert.equal(segundo.datos.units.relay, '3', 'y paga las mismas unidades');

  a.close();
  b.close();
});
