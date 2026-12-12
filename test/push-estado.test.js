'use strict';

// Arranca el relé de verdad y comprueba las rutas que la app usa para saber si
// el teléfono puede sonar con la app cerrada. Sin esto, un permiso concedido
// parece suficiente aunque el móvil nunca se haya registrado.

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Estado propio y vacío: si no, el relé carga lo que dejaron ejecuciones previas.
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'whataka-avisos-'));

const PUERTO = 12345 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PUERTO}`;
const PEER = 'wt1' + 'Abc123XyZ987Qrs456Tuv789Wxy';

let servidor;

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function arranca() {
  servidor = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'test', DATA_DIR },
    stdio: 'ignore',
  });
  for (let intento = 0; intento < 60; intento += 1) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      /* todavía arrancando */
    }
    await espera(250);
  }
  throw new Error('el relé no arrancó a tiempo');
}

test.before(arranca);
test.after(() => {
  if (servidor) servidor.kill();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

test('el estado de avisos empieza en cero y cuenta lo que se registra', async () => {
  const vacio = await fetch(`${BASE}/api/push/estado?peerId=${PEER}`).then((r) => r.json());
  assert.equal(vacio.avisos, 0);

  const alta = await fetch(`${BASE}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      peerId: PEER,
      subscription: {
        endpoint: 'https://127.0.0.1:9/aviso',
        keys: { p256dh: 'B'.repeat(80), auth: 'C'.repeat(20) },
      },
    }),
  });
  assert.equal(alta.status, 200);
  assert.equal((await alta.json()).avisos, 1);

  const luego = await fetch(`${BASE}/api/push/estado?peerId=${PEER}`).then((r) => r.json());
  assert.equal(luego.avisos, 1);
});

test('rechaza un peerId que no tiene forma de peerId', async () => {
  const estado = await fetch(`${BASE}/api/push/estado?peerId=yo`);
  assert.equal(estado.status, 400);

  const prueba = await fetch(`${BASE}/api/push/probar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ peerId: 'yo' }),
  });
  assert.equal(prueba.status, 400);
});

test('sin dispositivos registrados el aviso de prueba lo dice en claro', async () => {
  const otro = 'wt1' + 'Zzz999Yyy888Xxx777Www666Vvv';
  const res = await fetch(`${BASE}/api/push/probar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ peerId: otro }),
  });
  assert.equal(res.status, 409);
  const datos = await res.json();
  assert.equal(datos.error, 'sin_avisos');
  assert.equal(datos.avisos, 0);
});
