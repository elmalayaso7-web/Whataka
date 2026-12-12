'use strict';

// Un reinicio del relé no debe borrar los contactos, los reportes de minería ni
// las unidades medidas. La prueba arranca el relé, genera estado, lo apaga y lo
// vuelve a arrancar sobre el mismo DATA_DIR.

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const referidos = require('../lib/referidos');

const PORT = 19878;
const BASE = `http://127.0.0.1:${PORT}`;
const WS_URL = `ws://127.0.0.1:${PORT}/relay`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'whataka-relay-persistencia-'));

let child;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHealth(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return res.json();
    } catch {
      /* arrancando */
    }
    await wait(150);
  }
  throw new Error('el relé no respondió a /health');
}

function makeIdentity() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const signPub = der.toString('base64');
  const peerId = 'wt1' + referidos.base58(crypto.createHash('sha256').update(der).digest());
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { privateKey, signPub, peerId, agreePub: ecdh.getPublicKey().toString('base64') };
}

function openSocket() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

function nextMessage(ws, type, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`sin mensaje ${type}`)), timeoutMs);
    const onMessage = (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.t !== type) return;
      clearTimeout(timer);
      ws.off('message', onMessage);
      resolve(msg);
    };
    ws.on('message', onMessage);
  });
}

async function arrancar() {
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR,
      VAPID_SEED: 'prueba-persistencia',
    },
    stdio: 'ignore',
  });
  await waitForHealth();
}

async function parar() {
  if (!child || child.exitCode !== null) return;
  const salida = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGTERM');
  await salida;
  child = null;
}

function firmarReporte(id, extra) {
  const unsigned = {
    peerId: id.peerId,
    signPub: id.signPub,
    relayUnits: 10,
    storeUnits: 0,
    uptimeMinutes: 0,
    issuedAt: new Date().toISOString(),
    nonce: crypto.randomBytes(8).toString('hex'),
    ...extra,
  };
  const signature = crypto
    .sign('sha256', Buffer.from(JSON.stringify(unsigned)), { key: id.privateKey, dsaEncoding: 'ieee-p1363' })
    .toString('base64');
  return { ...unsigned, signature };
}

test.before(arrancar);
test.after(async () => {
  await parar();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

test('el estado sobrevive a un reinicio del relé', async () => {
  const a = makeIdentity();
  const b = makeIdentity();
  const wsA = await openSocket();
  const wsB = await openSocket();

  wsA.send(JSON.stringify({ t: 'hello', id: a.peerId, name: 'Alicia', signPub: a.signPub, agreePub: a.agreePub }));
  await nextMessage(wsA, 'presence');
  wsB.send(JSON.stringify({ t: 'hello', id: b.peerId, name: 'Bruno', signPub: b.signPub, agreePub: b.agreePub }));
  await nextMessage(wsA, 'presence');

  // Un sobre entregado suma una unidad de relé para Alicia.
  wsA.send(JSON.stringify({ t: 'msg', to: b.peerId, iv: 'aa', ct: 'bb' }));
  await nextMessage(wsB, 'msg');

  const reporte = await fetch(`${BASE}/api/mining/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(firmarReporte(a)),
  });
  assert.equal(reporte.status, 200);

  wsA.close();
  wsB.close();
  await parar();
  await arrancar();

  const salud = await fetch(`${BASE}/health`);
  const estado = await salud.json();
  assert.equal(estado.persistencia, true);

  const status = await fetch(`${BASE}/api/mining/status/${a.peerId}`);
  const datos = await status.json();
  assert.equal(datos.units.relay, '1');

  const ledger = await fetch(`${BASE}/api/mining/${a.peerId}`);
  const reportes = await ledger.json();
  assert.equal(reportes.reports, 1);
});
