'use strict';

// El relé no debe aceptar que alguien se presente con el Peer ID de otra
// persona. El Peer ID es sha256(SPKI) en base58; si no coincide con la clave
// de identidad, el socket se cierra antes de entrar en la presencia.

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const referidos = require('../lib/referidos');

const PORT = 19877;
const BASE = `http://127.0.0.1:${PORT}`;
const WS_URL = `ws://127.0.0.1:${PORT}/relay`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'whataka-identidad-'));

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
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const signPub = der.toString('base64');
  const peerId = 'wt1' + referidos.base58(crypto.createHash('sha256').update(der).digest());
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { signPub, peerId, agreePub: ecdh.getPublicKey().toString('base64') };
}

function openSocket() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

function nextMessage(ws, type, timeoutMs = 4000) {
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

function waitForClose(ws, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('el socket no se cerró')), timeoutMs);
    ws.on('close', (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: reason.toString() });
    });
  });
}

test.before(async () => {
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR,
      REQUIRE_IDENTITY: '1',
      VAPID_SEED: 'prueba-identidad',
    },
    stdio: 'ignore',
  });
  await waitForHealth();
});

test.after(async () => {
  if (child && child.exitCode === null) {
    const salida = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await salida;
  }
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

test('acepta un hello cuya clave de identidad produce el Peer ID', async () => {
  const id = makeIdentity();
  const ws = await openSocket();
  ws.send(JSON.stringify({ t: 'hello', id: id.peerId, name: 'Alicia', signPub: id.signPub, agreePub: id.agreePub }));
  const presence = await nextMessage(ws, 'presence');
  assert.ok(presence.peers.some((p) => p.id === id.peerId));
  ws.close();
});

test('cierra el socket si el Peer ID no sale de signPub', async () => {
  const propio = makeIdentity();
  const ajeno = makeIdentity();
  const ws = await openSocket();
  ws.send(JSON.stringify({ t: 'hello', id: ajeno.peerId, name: 'Impostor', signPub: propio.signPub, agreePub: propio.agreePub }));
  const cierre = await waitForClose(ws);
  assert.equal(cierre.code, 1008);
  assert.match(cierre.reason, /no corresponde/i);
});

test('cierra el socket si agreePub no es una clave P-256 válida', async () => {
  const id = makeIdentity();
  const ws = await openSocket();
  ws.send(JSON.stringify({ t: 'hello', id: id.peerId, name: 'Alicia', signPub: id.signPub, agreePub: 'AAA' }));
  const cierre = await waitForClose(ws);
  assert.equal(cierre.code, 1008);
  assert.match(cierre.reason, /agreePub/i);
});

test('cierra el socket si falta signPub', async () => {
  const id = makeIdentity();
  const ws = await openSocket();
  ws.send(JSON.stringify({ t: 'hello', id: id.peerId, name: 'Alicia', agreePub: id.agreePub }));
  const cierre = await waitForClose(ws);
  assert.equal(cierre.code, 1008);
  assert.match(cierre.reason, /signPub/i);
});

test('las identidades rechazadas se cuentan en /metrics', async () => {
  const res = await fetch(`${BASE}/metrics`);
  const texto = await res.text();
  assert.match(texto, /whataka_identity_rejected_total [3-9]/);
});
