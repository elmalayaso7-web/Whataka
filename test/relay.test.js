'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const referidos = require('../lib/referidos');

const PORT = 19876;
const BASE = `http://127.0.0.1:${PORT}`;
const WS_URL = `ws://127.0.0.1:${PORT}/relay`;

// Clave de firmante y contrato ficticios para probar los vales de minería.
const TEST_SIGNER_KEY = '0x' + '11'.repeat(32);
const TEST_CHAIN_ID = 80002;
const TEST_CONTRACT = '0x' + 'ab'.repeat(20);
const TEST_DONATION_WALLET = '0x' + 'de'.repeat(20);
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'whataka-relay-test-'));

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
      /* todavía arrancando */
    }
    await wait(200);
  }
  throw new Error('el relé no respondió a /health');
}

function openSocket() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

// La presencia llega a todos los sockets, incluidos los que aún no se han
// presentado: esperar el primer 'presence' puede leer el de otro par.
async function waitForPresence(ws, id, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const msg = await nextMessage(ws, 'presence', Math.max(200, deadline - Date.now()));
    if ((msg.peers || []).some((p) => p.id === id)) return msg;
  }
  throw new Error(`sin presencia de ${id}`);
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

function makePeerId(seed) {
  const digest = crypto.createHash('sha256').update(seed).digest();
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let out = 'wt1';
  for (const b of digest) out += alphabet[b % alphabet.length];
  return out;
}

test.before(async () => {
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      CHAIN_ID: String(TEST_CHAIN_ID),
      MINING_CONTRACT: TEST_CONTRACT,
      REPORT_SIGNER_KEY: TEST_SIGNER_KEY,
      DONATION_WALLET: TEST_DONATION_WALLET,
      // Las pruebas cobran migajas: el mínimo de producción se prueba aparte.
      MIN_CLAIM_WEI: '0',
      DATA_DIR,
      // Las pruebas antiguas usan claves ficticias; la validación real se
      // prueba en test/relay-identidad.test.js con claves P-256 de verdad.
      REQUIRE_IDENTITY: '0',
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

test('GET /health responde con estado del relé', async () => {
  const res = await fetch(`${BASE}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, 'whataka-relay');
});

test('GET /metrics expone métricas en formato Prometheus', async () => {
  const res = await fetch(`${BASE}/metrics`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/plain/);
  const texto = await res.text();
  assert.match(texto, /# TYPE whataka_peers_connected gauge/);
  assert.match(texto, /whataka_process_resident_memory_bytes \d+/);
  assert.match(texto, /whataka_state_persisted [01]/);
});

test('GET /api/status resume el estado del relé', async () => {
  const res = await fetch(`${BASE}/api/status`);
  assert.equal(res.status, 200);
  const datos = await res.json();
  assert.equal(datos.ok, true);
  assert.equal(typeof datos.peers, 'number');
  assert.equal(typeof datos.metricas.counters, 'object');
});

test('el relé anuncia los permisos que necesita la app', async () => {
  const res = await fetch(`${BASE}/health`);
  const policy = res.headers.get('permissions-policy') || '';
  assert.match(policy, /camera=\(self\)/);
  assert.match(policy, /microphone=\(self\)/);
  assert.match(policy, /notifications=\(self\)/);
});

test('el relé difunde presencia entre pares', async () => {
  const a = await openSocket();
  const b = await openSocket();

  const idA = makePeerId('peer-a');
  const idB = makePeerId('peer-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));

  const presenceA = await nextMessage(b, 'presence');
  assert.ok(presenceA.peers.some((p) => p.id === idA && p.name === 'Alicia'));

  b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
  const presenceB = await nextMessage(a, 'presence');
  assert.ok(presenceB.peers.some((p) => p.id === idB));

  const res = await fetch(`${BASE}/api/peers`);
  const list = await res.json();
  assert.ok(list.count >= 2);

  a.close();
  b.close();
});

test('la página de rescate se sirve desde el subdominio viejo sin redirigir', async () => {
  const comoViejo = {
    headers: { accept: 'text/html', 'x-forwarded-host': 'whataka-relay.onrender.com' },
    redirect: 'manual',
  };
  // Todo lo demás sigue yendo al dominio oficial.
  const portada = await fetch(`${BASE}/`, comoViejo);
  assert.equal(portada.status, 301);
  assert.match(portada.headers.get('location'), /^https:\/\/whataka\.vip\//);

  // El rescate tiene que abrirse ahí mismo: el código vive en ese origen.
  const rescate = await fetch(`${BASE}/recuperar.html`, comoViejo);
  assert.equal(rescate.status, 200);
  const html = await rescate.text();
  assert.match(html, /WHATAKA-CUENTA-1\./);
});

test('el manual de uso se sirve y está en español', async () => {
  const res = await fetch(`${BASE}/manual.html`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Manual de uso/);
  assert.match(html, /lang="es"/);
});

test('getkey entrega la clave pública del par en línea', async () => {
  const a = await openSocket();
  const b = await openSocket();

  const idA = makePeerId('key-a');
  const idB = makePeerId('key-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'A', agreePub: 'PUB-A', signPub: 'S-A' }));
  await waitForPresence(a, idA);
  b.send(JSON.stringify({ t: 'hello', id: idB, name: 'B', agreePub: 'PUB-B', signPub: 'S-B' }));
  await waitForPresence(b, idB);

  a.send(JSON.stringify({ t: 'getkey', id: idB }));
  const key = await nextMessage(a, 'key');
  assert.equal(key.id, idB);
  assert.equal(key.agreePub, 'PUB-B');

  a.send(JSON.stringify({ t: 'getkey', id: makePeerId('nadie') }));
  const missing = await nextMessage(a, 'key');
  assert.equal(missing.agreePub, null);

  a.close();
  b.close();
});

test('el relé reenvía el sobre cifrado sin tocarlo', async () => {
  const a = await openSocket();
  const b = await openSocket();

  const idA = makePeerId('msg-a');
  const idB = makePeerId('msg-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'A', agreePub: 'P-A', signPub: 'S-A' }));
  await nextMessage(a, 'presence');
  b.send(JSON.stringify({ t: 'hello', id: idB, name: 'B', agreePub: 'P-B', signPub: 'S-B' }));
  await nextMessage(b, 'presence');

  const envelope = { t: 'msg', to: idB, iv: 'aXY=', ct: 'Y2lwaGVydGV4dA==' };
  const received = nextMessage(b, 'msg');
  a.send(JSON.stringify(envelope));

  const delivered = await received;
  assert.equal(delivered.from, idA);
  assert.equal(delivered.iv, envelope.iv);
  assert.equal(delivered.ct, envelope.ct);

  a.close();
  b.close();
});

test('MINING_REPORT con firma ECDSA válida se acepta', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const signPub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

  const unsigned = {
    peerId: makePeerId('miner'),
    signPub,
    relayUnits: 20,
    storeUnits: 10,
    uptimeMinutes: 30,
    issuedAt: new Date().toISOString(),
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const signature = crypto
    .sign('sha256', Buffer.from(JSON.stringify(unsigned)), { key: privateKey, dsaEncoding: 'ieee-p1363' })
    .toString('base64');

  const res = await fetch(`${BASE}/api/mining/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...unsigned, signature }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.score, 19);
  assert.ok(body.reward > 0);
  assert.equal(body.total.reports, 1);
});

test('MINING_REPORT con firma manipulada se rechaza', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const signPub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

  const unsigned = {
    peerId: makePeerId('cheater'),
    signPub,
    relayUnits: 999999,
    storeUnits: 0,
    uptimeMinutes: 0,
    issuedAt: new Date().toISOString(),
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const signature = crypto
    .sign('sha256', Buffer.from(JSON.stringify(unsigned)), { key: privateKey, dsaEncoding: 'ieee-p1363' })
    .toString('base64');

  const res = await fetch(`${BASE}/api/mining/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...unsigned, relayUnits: 1, signature }),
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error, /firma/i);
});

test('un peerId mal formado no puede entrar al relé', async () => {
  const ws = await openSocket();
  ws.send(JSON.stringify({ t: 'hello', id: 'no-valido', name: 'X' }));
  const code = await new Promise((resolve) => ws.on('close', resolve));
  assert.equal(code, 1008);
});

test('la foto de perfil se difunde solo si es una miniatura JPEG válida', async () => {
  const a = await openSocket();
  const b = await openSocket();

  const idA = makePeerId('foto-a');
  const idB = makePeerId('foto-b');
  const photo = `data:image/jpeg;base64,${'A'.repeat(200)}`;

  const seenByB = nextMessage(b, 'presence');
  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Con foto', photo, agreePub: 'P-A', signPub: 'S-A' }));
  const presence = await seenByB;
  const peerA = presence.peers.find((p) => p.id === idA);
  assert.equal(peerA.photo, photo);

  // Una foto que no sea JPEG (por ejemplo un SVG) se ignora.
  const seenByA = nextMessage(a, 'presence');
  b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Sin foto', photo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', agreePub: 'P-B', signPub: 'S-B' }));
  const presence2 = await seenByA;
  const peerB = presence2.peers.find((p) => p.id === idB);
  assert.equal(peerB.photo, undefined);
  assert.equal(peerB.name, 'Sin foto');

  a.close();
  b.close();
});

test('GET /api/mining/config publica contrato y cadena', async () => {
  const res = await fetch(`${BASE}/api/mining/config`);
  assert.equal(res.status, 200);
  const cfg = await res.json();
  assert.equal(cfg.configured, true);
  assert.equal(cfg.chainId, TEST_CHAIN_ID);
  assert.equal(cfg.contract, TEST_CONTRACT);
  assert.equal(cfg.weights.relay, 5);
  assert.equal(cfg.weights.call, 10);
});

// Nodo con clave ECDSA de verdad: su Peer ID se deriva de su clave pública, así
// que puede demostrar que es suyo al registrar la cartera.
function nodoDePrueba() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const signPub = Buffer.from(spki).toString('base64');
  const peerId = 'wt1' + require('../lib/referidos').base58(
    crypto.createHash('sha256').update(spki).digest(),
  );
  const firmar = (mensaje) => crypto.sign('sha256', Buffer.from(mensaje), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64');
  return { peerId, signPub, firmar };
}

async function registrarCarteraDePrueba(nodo, wallet) {
  const donaciones = require('../lib/donaciones');
  const mensaje = donaciones.mensajeRegistroCartera(nodo.peerId, wallet.address);
  const signature = await wallet.signMessage(mensaje);
  const res = await fetch(`${BASE}/api/wallets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      peerId: nodo.peerId,
      address: wallet.address,
      signature,
      signPub: nodo.signPub,
      nodeSignature: nodo.firmar(mensaje),
    }),
  });
  assert.equal(res.status, 200);
}

const NODO_MINERO = nodoDePrueba();

test('el vale solo paga las unidades que mide el relé', async () => {
  const voucher = require('../lib/voucher');
  const { ethers } = require('ethers');
  const wallet = ethers.Wallet.createRandom();
  const peerId = NODO_MINERO.peerId;
  const otroId = makePeerId('receptor-honesto');
  await registrarCarteraDePrueba(NODO_MINERO, wallet);

  const a = await openSocket();
  const b = await openSocket();
  a.send(JSON.stringify({ t: 'hello', id: peerId, name: 'Minero' }));
  b.send(JSON.stringify({ t: 'hello', id: otroId, name: 'Receptor' }));
  await wait(150);
  for (let i = 0; i < 3; i += 1) {
    a.send(JSON.stringify({ t: 'msg', to: otroId, iv: 'iv', ct: 'ct' }));
  }
  await wait(200);

  const res = await fetch(`${BASE}/api/mining/voucher`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // El cliente intenta inflar su trabajo; el relé debe ignorarlo.
    body: JSON.stringify({
      user: wallet.address,
      peerId,
      relayUnits: '1000000000',
      storeUnits: '1000000000',
      uptimeUnits: '1000000000',
      callUnits: '1000000000',
      reputationUnits: '1000000000',
    }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();

  // Solo los 3 sobres reenviados; el resto de categorías no se pueden medir.
  assert.equal(data.units.relay, '3');
  assert.equal(data.units.store, '0');
  assert.equal(data.score, '15'); // 3 * 5
  assert.equal(data.rewardFormatted, '0.015');
  assert.match(data.reportHash, /^0x[0-9a-f]{64}$/);

  const recovered = ethers.verifyMessage(
    ethers.getBytes(
      voucher.voucherDigest({
        chainId: TEST_CHAIN_ID,
        contract: TEST_CONTRACT,
        user: wallet.address,
        reportHash: data.reportHash,
        units: { relay: 3n, store: 0n, uptime: 0n, call: 0n, reputation: 0n },
        deadline: data.deadline,
      }),
    ),
    data.signature,
  );
  assert.equal(recovered, voucher.signerAddress(TEST_SIGNER_KEY));

  // Pedirlo otra vez devuelve el MISMO vale: si la transacción no llegó a
  // enviarse, el nodo no puede perder lo medido por volver a pedirlo.
  const again = await fetch(`${BASE}/api/mining/voucher`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: wallet.address, peerId }),
  });
  assert.equal(again.status, 200);
  const repetido = await again.json();
  assert.equal(repetido.reportHash, data.reportHash);
  assert.equal(repetido.reutilizado, true);
  assert.ok(repetido.esperaSegundos > 0);

  // Y otra cartera no puede cobrar el trabajo de este nodo.
  const otra = ethers.Wallet.createRandom();
  const robo = await fetch(`${BASE}/api/mining/voucher`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: otra.address, peerId }),
  });
  assert.equal(robo.status, 403);

  a.close();
  b.close();
});

test('GET /api/mining/status publica lo medido y lo pendiente', async () => {
  const peerId = NODO_MINERO.peerId;
  const res = await fetch(`${BASE}/api/mining/status/${peerId}`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.units.relay, '3');
  assert.equal(data.claimable.relay, '0'); // ya se cobraron
  assert.ok(data.cooldownSeconds > 0);
});

test('el vale exige que la cartera esté registrada por el nodo', async () => {
  const { ethers } = require('ethers');
  const wallet = ethers.Wallet.createRandom();
  const peerId = makePeerId('sin-cartera');
  const res = await fetch(`${BASE}/api/mining/voucher`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: wallet.address, peerId }),
  });
  assert.equal(res.status, 409);
});

test('el vale rechaza un nodo sin actividad medida', async () => {
  const { ethers } = require('ethers');
  const wallet = ethers.Wallet.createRandom();
  const nodo = nodoDePrueba();
  const peerId = nodo.peerId;
  await registrarCarteraDePrueba(nodo, wallet);
  const res = await fetch(`${BASE}/api/mining/voucher`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: wallet.address, peerId }),
  });
  assert.equal(res.status, 400);
});

test('el vale rechaza una dirección de wallet inválida', async () => {
  const res = await fetch(`${BASE}/api/mining/voucher`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: 'no-es-direccion', relayUnits: '1' }),
  });
  assert.equal(res.status, 400);
});

test('el vale rechaza una petición sin peerId', async () => {
  const res = await fetch(`${BASE}/api/mining/voucher`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: '0x' + 'cd'.repeat(20) }),
  });
  assert.equal(res.status, 400);
});

// ── Donaciones: destino y registro de carteras ──────────────────────────────

test('GET /api/donations/config publica la cartera de donaciones', async () => {
  const res = await fetch(`${BASE}/api/donations/config`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.wallet, TEST_DONATION_WALLET);
  assert.equal(body.configured, true);
  assert.equal(body.chainId, TEST_CHAIN_ID);
});

test('el registro de cartera acepta una firma válida del dueño', async () => {
  const { ethers } = require('ethers');
  const donaciones = require('../lib/donaciones');
  const wallet = ethers.Wallet.createRandom();
  const nodo = nodoDePrueba();
  const peerId = nodo.peerId;

  const mensaje = donaciones.mensajeRegistroCartera(peerId, wallet.address);
  const signature = await wallet.signMessage(mensaje);

  const res = await fetch(`${BASE}/api/wallets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      peerId,
      address: wallet.address,
      signature,
      signPub: nodo.signPub,
      nodeSignature: nodo.firmar(mensaje),
    }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.wallet.address, wallet.address);

  // Y queda consultable por Peer ID.
  const got = await fetch(`${BASE}/api/wallets/${peerId}`);
  assert.equal(got.status, 200);
  const stored = await got.json();
  assert.equal(stored.wallet.address, wallet.address);
});

test('el registro rechaza una firma que no corresponde a la cartera', async () => {
  const { ethers } = require('ethers');
  const donaciones = require('../lib/donaciones');
  const dueño = ethers.Wallet.createRandom();
  const otro = ethers.Wallet.createRandom();
  const nodo = nodoDePrueba();
  const peerId = nodo.peerId;

  // `otro` firma el mensaje, pero decimos que la cartera es la de `dueño`.
  const mensaje = donaciones.mensajeRegistroCartera(peerId, dueño.address);
  const signature = await otro.signMessage(mensaje);

  const res = await fetch(`${BASE}/api/wallets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      peerId,
      address: dueño.address,
      signature,
      signPub: nodo.signPub,
      nodeSignature: nodo.firmar(mensaje),
    }),
  });
  assert.equal(res.status, 400);
});

test('el registro rechaza una firma que apunta a otro Peer ID', async () => {
  const { ethers } = require('ethers');
  const donaciones = require('../lib/donaciones');
  const wallet = ethers.Wallet.createRandom();

  const nodo = nodoDePrueba();

  // La firma vale para otro Peer ID, así que no debe valer aquí.
  const signature = await wallet.signMessage(
    donaciones.mensajeRegistroCartera(makePeerId('otro-peer'), wallet.address),
  );
  const mensaje = donaciones.mensajeRegistroCartera(nodo.peerId, wallet.address);

  const res = await fetch(`${BASE}/api/wallets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      peerId: nodo.peerId,
      address: wallet.address,
      signature,
      signPub: nodo.signPub,
      nodeSignature: nodo.firmar(mensaje),
    }),
  });
  assert.equal(res.status, 400);
});

test('el registro rechaza una cartera para un nodo que no es tuyo', async () => {
  const { ethers } = require('ethers');
  const donaciones = require('../lib/donaciones');
  const wallet = ethers.Wallet.createRandom();
  const victima = nodoDePrueba(); // el nodo que de verdad mina
  const atacante = nodoDePrueba(); // otro nodo cualquiera

  const mensaje = donaciones.mensajeRegistroCartera(victima.peerId, wallet.address);
  const res = await fetch(`${BASE}/api/wallets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      peerId: victima.peerId,
      address: wallet.address,
      signature: await wallet.signMessage(mensaje),
      signPub: atacante.signPub,
      nodeSignature: atacante.firmar(mensaje),
    }),
  });
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.match(data.error, /no corresponde a esa clave/);
});

test('el registro exige la firma del nodo', async () => {
  const { ethers } = require('ethers');
  const donaciones = require('../lib/donaciones');
  const wallet = ethers.Wallet.createRandom();
  const nodo = nodoDePrueba();
  const signature = await wallet.signMessage(
    donaciones.mensajeRegistroCartera(nodo.peerId, wallet.address),
  );

  const res = await fetch(`${BASE}/api/wallets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ peerId: nodo.peerId, address: wallet.address, signature }),
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /firma del nodo/);
});

test('el registro rechaza Peer ID, cartera o firma mal formados', async () => {
  const bad = [
    { peerId: 'no-es-peer', address: '0x' + 'aa'.repeat(20), signature: '0x' + 'bb'.repeat(65) },
    { peerId: makePeerId('malo-addr'), address: 'no-es-cartera', signature: '0x' + 'bb'.repeat(65) },
    { peerId: makePeerId('mala-firma'), address: '0x' + 'aa'.repeat(20), signature: 'xyz' },
  ];
  for (const body of bad) {
    const res = await fetch(`${BASE}/api/wallets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test('consultar una cartera no registrada responde 404', async () => {
  const res = await fetch(`${BASE}/api/wallets/${makePeerId('sin-cartera')}`);
  assert.equal(res.status, 404);
});

// ── Referidos ────────────────────────────────────────────────────────────────

// Crea una identidad real (clave P-256) y su Peer ID, como hace la app:
// sha256(SPKI) en base58 con prefijo "wt1". Así el relé puede comprobar que el
// Peer ID declarado sale de la clave pública.
function makeIdentity(seed) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const signPub = der.toString('base64');
  // Igual que la app: sha256(SPKI) en base58, con prefijo "wt1".
  const digest = crypto.createHash('sha256').update(der).digest();
  const peerId = 'wt1' + referidos.base58(digest);
  return { privateKey, signPub, peerId, seed };
}

function firmaInvitacion(privateKey, mensaje) {
  return crypto
    .sign('sha256', Buffer.from(mensaje), { key: privateKey, dsaEncoding: 'ieee-p1363' })
    .toString('base64');
}

async function registrarInvitacion(invitado, padrino, extra = {}) {
  const mensaje = referidos.mensajeInvitacion(invitado.peerId, padrino);
  const body = {
    invitado: invitado.peerId,
    padrino,
    signPub: invitado.signPub,
    signature: firmaInvitacion(invitado.privateKey, mensaje),
    ...extra,
  };
  const res = await fetch(`${BASE}/api/referrals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { res, body };
}

test('un invitado firmado queda registrado y suma al padrino', async () => {
  const padrino = makeIdentity('padrino-1').peerId;
  const invitado = makeIdentity('invitado-1');

  const { res } = await registrarInvitacion(invitado, padrino);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.padrino, padrino);
  assert.equal(data.invitados, 1);
  assert.equal(data.estatus, 'recluta');
  assert.equal(data.puntos, referidos.PUNTOS_POR_INVITADO);

  const consulta = await fetch(`${BASE}/api/referrals/${padrino}`);
  const info = await consulta.json();
  assert.equal(info.invitados, 1);
  assert.equal(info.estatus.id, 'recluta');
  assert.equal(info.posicion, 1);
});

test('el relé rechaza una firma que no es del invitado', async () => {
  const padrino = makeIdentity('padrino-2').peerId;
  const invitado = makeIdentity('invitado-2');
  const ajeno = makeIdentity('ajeno-2');

  // Firma correcta en forma, pero hecha por otra clave.
  const mensaje = referidos.mensajeInvitacion(invitado.peerId, padrino);
  const res = await fetch(`${BASE}/api/referrals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      invitado: invitado.peerId,
      padrino,
      signPub: invitado.signPub,
      signature: firmaInvitacion(ajeno.privateKey, mensaje),
    }),
  });
  assert.equal(res.status, 400);
});

test('el relé rechaza un Peer ID que no sale de la clave pública', async () => {
  const padrino = makeIdentity('padrino-3').peerId;
  const invitado = makeIdentity('invitado-3');

  // Clave válida, pero declarando el Peer ID de otra persona.
  const otro = makeIdentity('otro-3');
  const mensaje = referidos.mensajeInvitacion(otro.peerId, padrino);
  const res = await fetch(`${BASE}/api/referrals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      invitado: otro.peerId,
      padrino,
      signPub: invitado.signPub,
      signature: firmaInvitacion(invitado.privateKey, mensaje),
    }),
  });
  assert.equal(res.status, 400);
});

test('nadie puede invitarse a sí mismo', async () => {
  const yo = makeIdentity('solo-1');
  const { res } = await registrarInvitacion(yo, yo.peerId);
  assert.equal(res.status, 400);
});

test('un invitado solo puede tener un padrino', async () => {
  const padrinoA = makeIdentity('padrino-4a').peerId;
  const padrinoB = makeIdentity('padrino-4b').peerId;
  const invitado = makeIdentity('invitado-4');

  const primera = await registrarInvitacion(invitado, padrinoA);
  assert.equal(primera.res.status, 200);

  const segunda = await registrarInvitacion(invitado, padrinoB);
  assert.equal(segunda.res.status, 409);
});

test('el ranking ordena por invitados', async () => {
  const padrinoTop = makeIdentity('padrino-top').peerId;
  const padrinoBajo = makeIdentity('padrino-bajo').peerId;

  await registrarInvitacion(makeIdentity('top-i1'), padrinoTop);
  await registrarInvitacion(makeIdentity('top-i2'), padrinoTop);
  await registrarInvitacion(makeIdentity('bajo-i1'), padrinoBajo);

  const res = await fetch(`${BASE}/api/referrals/ranking`);
  const data = await res.json();
  const posTop = data.ranking.find((e) => e.peerId === padrinoTop);
  const posBajo = data.ranking.find((e) => e.peerId === padrinoBajo);
  assert.equal(posTop.invitados, 2);
  assert.ok(posTop.posicion < posBajo.posicion);
});

test('consultar un Peer ID inválido responde 400', async () => {
  const res = await fetch(`${BASE}/api/referrals/no-es-peer`);
  assert.equal(res.status, 400);
});

// ── Dominio único ────────────────────────────────────────────────────────────
// La identidad vive en localStorage, que es por origen: si la app responde en
// dos direcciones, cada una crea un Peer ID distinto. Las páginas que llegan
// por el subdominio de Render deben acabar en whataka.vip; el WebSocket y la
// API no se tocan, porque la app de GitHub Pages depende de ellos.
function pedirCon(host, ruta, accept) {
  return new Promise((resolve, reject) => {
    const { request } = require('node:http');
    const req = request(
      { host: '127.0.0.1', port: PORT, path: ruta, method: 'GET', headers: { host, accept } },
      (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('una página pedida por el subdominio de Render va al dominio propio', async () => {
  const res = await pedirCon('whataka-relay.onrender.com', '/index.html?x=1', 'text/html,*/*');
  assert.equal(res.status, 301);
  assert.equal(res.location, 'https://whataka.vip/index.html?x=1');
});

test('los archivos estáticos del subdominio de Render no se redirigen', async () => {
  const res = await pedirCon('whataka-relay.onrender.com', '/app.js', '*/*');
  assert.equal(res.status, 200);
});

test('el WebSocket y la API no se redirigen aunque pidan HTML', async () => {
  const relay = await pedirCon('whataka-relay.onrender.com', '/relay', 'text/html');
  const api = await pedirCon('whataka-relay.onrender.com', '/api/ice', 'text/html');
  assert.notEqual(relay.status, 301);
  assert.notEqual(api.status, 301);
});

test('el dominio propio sirve la app sin redirección', async () => {
  const res = await pedirCon('whataka.vip', '/', 'text/html');
  assert.equal(res.status, 200);
});

// ── Avisos push y llamadas con la app cerrada ───────────────────────────────

const SUSCRIPCION = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/ejemplo-para-pruebas',
  expirationTime: null,
  keys: { p256dh: 'BOr8'.repeat(20), auth: 'aB3d'.repeat(6) },
};

test('el relé publica su clave VAPID para que el móvil pueda suscribirse', async () => {
  const res = await fetch(`${BASE}/api/push/key`);
  assert.equal(res.status, 200);
  const { key } = await res.json();
  // Clave pública P-256 sin comprimir: 65 bytes en base64url.
  assert.equal(Buffer.from(key, 'base64url').length, 65);
});

test('una suscripción push mal formada se rechaza', async () => {
  const sinClaves = await fetch(`${BASE}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ peerId: makePeerId('push-malo'), subscription: { endpoint: 'https://x' } }),
  });
  assert.equal(sinClaves.status, 400);

  const peerMalo = await fetch(`${BASE}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ peerId: 'nada', subscription: SUSCRIPCION }),
  });
  assert.equal(peerMalo.status, 400);
});

test('suscribirse dos veces no duplica el aviso del mismo móvil', async () => {
  const peerId = makePeerId('push-bueno');
  const cuerpo = (sub) => JSON.stringify({ peerId, subscription: sub });
  const cabeceras = { 'Content-Type': 'application/json' };
  const primera = await fetch(`${BASE}/api/push/subscribe`, { method: 'POST', headers: cabeceras, body: cuerpo(SUSCRIPCION) });
  assert.equal(primera.status, 200);
  const segunda = await fetch(`${BASE}/api/push/subscribe`, { method: 'POST', headers: cabeceras, body: cuerpo(SUSCRIPCION) });
  assert.equal(segunda.status, 200);
  assert.equal((await segunda.json()).avisos, 1);
});

test('una llamada a quien tiene la app cerrada se guarda y se entrega al abrir', async () => {
  const a = await openSocket();
  const idA = makePeerId('cerrada-a');
  const idB = makePeerId('cerrada-b');
  const callId = 'llamada-de-prueba-1';

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));
  await nextMessage(a, 'presence');

  const recibidos = [];
  a.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.t === 'call') recibidos.push(msg);
    } catch { /* ignora */ }
  });

  // B no está conectado: A llama y el relé avisa de que hay que despertarlo.
  a.send(JSON.stringify({ t: 'call', to: idB, callId, kind: 'offer', video: false, payload: { sdp: 'v=0' } }));
  await wait(300);
  const offline = recibidos.find((m) => m.kind === 'offline');
  assert.ok(offline, 'el llamante debe saber que el destino estaba desconectado');

  // Los candidatos ICE que llegan mientras B duerme no se tiran.
  a.send(JSON.stringify({ t: 'call', to: idB, callId, kind: 'ice', payload: { candidate: 'candidato-1' } }));
  a.send(JSON.stringify({ t: 'call', to: idB, callId, kind: 'ice', payload: { candidate: 'candidato-2' } }));
  await wait(200);

  // B abre la app: primero la oferta y después sus candidatos.
  const b = await openSocket();
  const llegada = [];
  b.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.t === 'call') llegada.push(msg);
    } catch { /* ignora */ }
  });
  b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));

  const deadline = Date.now() + 4000;
  while (llegada.length < 3 && Date.now() < deadline) await wait(50);

  assert.equal(llegada.length, 3, 'debe recibir oferta y dos candidatos');
  assert.equal(llegada[0].kind, 'offer');
  assert.equal(llegada[0].callId, callId);
  assert.equal(llegada[0].from, idA);
  assert.equal(llegada[1].kind, 'ice');
  assert.equal(llegada[1].payload.candidate, 'candidato-1');
  assert.equal(llegada[2].payload.candidate, 'candidato-2');

  a.close();
  b.close();
});

test('la llamada guardada no se repite en la siguiente conexión', async () => {
  const a = await openSocket();
  const idA = makePeerId('repetida-a');
  const idB = makePeerId('repetida-b');
  const callId = 'llamada-de-prueba-2';

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));
  await nextMessage(a, 'presence');
  a.send(JSON.stringify({ t: 'call', to: idB, callId, kind: 'offer', video: false, payload: { sdp: 'v=0' } }));
  await wait(300);

  const primera = await openSocket();
  const vistos = [];
  primera.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.t === 'call') vistos.push(msg);
    } catch { /* ignora */ }
  });
  primera.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
  const deadline = Date.now() + 3000;
  while (vistos.length === 0 && Date.now() < deadline) await wait(50);
  assert.equal(vistos.length, 1, 'la primera conexión recibe la llamada');

  // Al reconectar no debe volver a sonar la misma llamada.
  primera.close();
  await wait(200);
  const segunda = await openSocket();
  const repetidos = [];
  segunda.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.t === 'call') repetidos.push(msg);
    } catch { /* ignora */ }
  });
  segunda.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
  await wait(600);
  assert.equal(repetidos.length, 0, 'la llamada ya entregada no se repite');

  a.close();
  segunda.close();
});

// ── Buzón de mensajes ───────────────────────────────────────────────────────

test('un mensaje a quien no está conectado se guarda y se entrega al abrir', async () => {
  const a = await openSocket();
  const idA = makePeerId('buzon-a');
  const idB = makePeerId('buzon-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));
  await nextMessage(a, 'presence');

  a.send(JSON.stringify({ t: 'msg', id: 'sobre-1', to: idB, iv: 'iv-1', ct: 'criptograma-1' }));
  const confirmacion = await nextMessage(a, 'queued');
  assert.equal(confirmacion.id, 'sobre-1');
  assert.equal(confirmacion.to, idB);

  const b = await openSocket();
  const recibido = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('el mensaje no llegó')), 4000);
    b.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.t !== 'msg') return;
      clearTimeout(timer);
      resolve(msg);
    });
    b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
  });

  assert.equal(recibido.id, 'sobre-1');
  assert.equal(recibido.from, idA);
  assert.equal(recibido.ct, 'criptograma-1');

  a.close();
  b.close();
});

test('el acuse vacía el buzón y avisa al emisor de que llegó', async () => {
  const a = await openSocket();
  const idA = makePeerId('acuse-a');
  const idB = makePeerId('acuse-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));
  await nextMessage(a, 'presence');
  a.send(JSON.stringify({ t: 'msg', id: 'sobre-2', to: idB, iv: 'iv-2', ct: 'criptograma-2' }));
  await nextMessage(a, 'queued');

  const b = await openSocket();
  await new Promise((resolve) => {
    b.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.t === 'msg' && msg.id === 'sobre-2') resolve();
    });
    b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
  });

  const acuse = nextMessage(a, 'delivered');
  b.send(JSON.stringify({ t: 'ack', ids: ['sobre-2'] }));
  const aviso = await acuse;
  assert.equal(aviso.from, idB);
  assert.deepEqual(aviso.ids, ['sobre-2']);

  // Ya acusado: al reconectar no debe volver a entregarse.
  b.close();
  await wait(200);
  const otra = await openSocket();
  const repetidos = [];
  otra.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.t === 'msg') repetidos.push(msg);
  });
  otra.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
  await wait(600);
  assert.equal(repetidos.length, 0);

  a.close();
  otra.close();
});

test('sin acuse el mensaje se reintenta en la siguiente conexión', async () => {
  const a = await openSocket();
  const idA = makePeerId('reintento-a');
  const idB = makePeerId('reintento-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));
  await nextMessage(a, 'presence');
  a.send(JSON.stringify({ t: 'msg', id: 'sobre-3', to: idB, iv: 'iv-3', ct: 'criptograma-3' }));
  await nextMessage(a, 'queued');

  for (const intento of [1, 2]) {
    const b = await openSocket();
    const llegado = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`sin entrega en el intento ${intento}`)), 4000);
      b.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.t === 'msg' && msg.id === 'sobre-3') {
          clearTimeout(timer);
          resolve(true);
        }
      });
      b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
    });
    assert.equal(llegado, true);
    b.close();
    await wait(150);
  }

  a.close();
});

test('la clave pública se sirve aunque el contacto esté desconectado', async () => {
  const b = await openSocket();
  const idB = makePeerId('directorio-b');
  b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'CLAVE-PUBLICA-B', signPub: 'TTT' }));
  await nextMessage(b, 'presence');
  b.close();
  await wait(300);

  const a = await openSocket();
  const clave = nextMessage(a, 'key');
  a.send(JSON.stringify({ t: 'getkey', id: idB }));
  const respuesta = await clave;
  assert.equal(respuesta.agreePub, 'CLAVE-PUBLICA-B');

  const desconocido = nextMessage(a, 'key');
  a.send(JSON.stringify({ t: 'getkey', id: makePeerId('nadie') }));
  const vacio = await desconocido;
  assert.equal(vacio.agreePub, null);

  a.close();
});

test('el latido del cliente recibe respuesta', async () => {
  const a = await openSocket();
  const pong = nextMessage(a, 'pong');
  a.send(JSON.stringify({ t: 'ping' }));
  await pong;
  a.close();
});

// ── Repique de llamada ──────────────────────────────────────────────────────

async function repiquesActivos() {
  const res = await fetch(`${BASE}/health`);
  const datos = await res.json();
  return datos.repiques;
}

test('si el móvil confirma la llamada, no se le repica', async () => {
  const a = await openSocket();
  const b = await openSocket();
  const idA = makePeerId('repique-confirma-a');
  const idB = makePeerId('repique-confirma-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));
  await nextMessage(a, 'presence');
  b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
  await nextMessage(b, 'presence');

  const oferta = nextMessage(b, 'call');
  a.send(JSON.stringify({ t: 'call', to: idB, callId: 'llamada-1', kind: 'offer', payload: { sdp: 'x' } }));
  const recibida = await oferta;
  assert.equal(recibida.kind, 'offer');

  b.send(JSON.stringify({ t: 'call', to: idA, callId: 'llamada-1', kind: 'recibida' }));
  await wait(3600);
  assert.equal(await repiquesActivos(), 0, 'la app tiene la llamada en pantalla');

  a.send(JSON.stringify({ t: 'call', to: idB, callId: 'llamada-1', kind: 'hangup' }));
  a.close();
  b.close();
});

test('si el móvil está conectado pero no confirma, se le repica igual', async () => {
  const a = await openSocket();
  const b = await openSocket();
  const idA = makePeerId('repique-mudo-a');
  const idB = makePeerId('repique-mudo-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));
  await nextMessage(a, 'presence');
  b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
  await nextMessage(b, 'presence');

  const oferta = nextMessage(b, 'call');
  a.send(JSON.stringify({ t: 'call', to: idB, callId: 'llamada-2', kind: 'offer', payload: { sdp: 'x' } }));
  await oferta;

  await wait(3400);
  assert.equal(await repiquesActivos(), 1, 'la pestaña congelada recibe el aviso');

  // El que llama cuelga: se deja de repicar y la oferta guardada se olvida.
  a.send(JSON.stringify({ t: 'call', to: idB, callId: 'llamada-2', kind: 'hangup' }));
  await wait(300);
  assert.equal(await repiquesActivos(), 0, 'colgar corta el repique');

  a.close();
  b.close();
});

test('una llamada a quien no tiene avisos no repica en el vacío', async () => {
  const a = await openSocket();
  const idA = makePeerId('repique-sin-aviso-a');
  const idB = makePeerId('repique-sin-aviso-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));
  await nextMessage(a, 'presence');

  const primera = nextMessage(a, 'call');
  a.send(JSON.stringify({ t: 'call', to: idB, callId: 'llamada-3', kind: 'offer', payload: { sdp: 'x' } }));
  assert.equal((await primera).kind, 'offline');

  const segunda = nextMessage(a, 'call');
  assert.equal((await segunda).kind, 'sin_aviso', 'sin avisos no hay a quién repicar');
  assert.equal(await repiquesActivos(), 0);

  a.close();
});

test('contestar enseguida no deja un repique tardío', async () => {
  const a = await openSocket();
  const b = await openSocket();
  const idA = makePeerId('repique-answer-a');
  const idB = makePeerId('repique-answer-b');

  a.send(JSON.stringify({ t: 'hello', id: idA, name: 'Alicia', agreePub: 'AAA', signPub: 'SSS' }));
  await nextMessage(a, 'presence');
  b.send(JSON.stringify({ t: 'hello', id: idB, name: 'Bruno', agreePub: 'BBB', signPub: 'TTT' }));
  await nextMessage(b, 'presence');

  const oferta = nextMessage(b, 'call');
  a.send(JSON.stringify({ t: 'call', to: idB, callId: 'llamada-4', kind: 'offer', payload: { sdp: 'x' } }));
  await oferta;

  // Contesta antes de los 3 s que el relé espera para decidir si repica.
  b.send(JSON.stringify({ t: 'call', to: idA, callId: 'llamada-4', kind: 'answer', payload: { sdp: 'y' } }));
  await wait(3600);
  assert.equal(await repiquesActivos(), 0, 'la llamada ya está en curso');

  a.close();
  b.close();
});
