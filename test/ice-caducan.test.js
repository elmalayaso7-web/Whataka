'use strict';

// El relé puede pedir credenciales TURN que caducan a un servicio externo
// (Metered, Cloudflare, Xirsys). Lo que se comprueba aquí es que la clave larga
// no sale del servidor, que la respuesta se cachea y que una caída del
// proveedor no deja a nadie sin llamadas.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

let proveedor;
let peticiones = 0;
let responder = () => ({
  iceServers: [
    { urls: ['stun:stun.relay.metered.ca:80'] },
    { urls: ['turn:global.relay.metered.ca:80'], username: 'usuario-corto', credential: 'clave-corta' },
  ],
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function arrancaRelé(env) {
  const puerto = 10300 + Math.floor(Math.random() * 300);
  const hijo = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(puerto), ...env },
    stdio: 'ignore',
  });
  for (let i = 0; i < 80; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${puerto}/health`);
      if (r.ok) return { hijo, base: `http://127.0.0.1:${puerto}` };
    } catch {}
    await espera(100);
  }
  hijo.kill();
  throw new Error('el relé no arrancó');
}

test.before(async () => {
  proveedor = http.createServer((req, res) => {
    peticiones += 1;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(responder()));
  });
  await new Promise((r) => proveedor.listen(0, '127.0.0.1', r));
});

test.after(() => proveedor && proveedor.close());

test('publica el TURN del proveedor y nunca la clave larga', async () => {
  const puertoProveedor = proveedor.address().port;
  const { hijo, base } = await arrancaRelé({
    ICE_TURN_API_URL: `http://127.0.0.1:${puertoProveedor}/api/v1/turn/credentials?apiKey={key}`,
    ICE_TURN_API_KEY: 'clave-larga-que-no-debe-salir',
    ICE_TURN_API_TTL: '1800',
  });
  try {
    const datos = await fetch(`${base}/api/ice?peerId=wt17MCiJQqm278BkjWLQBbpPWP5QMuoQ6V1Bpu8NJZMzn6y`).then((r) => r.json());
    const turn = datos.iceServers.find((s) => String(s.urls).includes('turn:'));
    assert.ok(turn, 'debe haber un servidor TURN');
    assert.equal(turn.username, 'usuario-corto');
    assert.equal(turn.credential, 'clave-corta');
    assert.ok(!JSON.stringify(datos).includes('clave-larga-que-no-debe-salir'));

    const antes = peticiones;
    await fetch(`${base}/api/ice?peerId=wt17MCiJQqm278BkjWLQBbpPWP5QMuoQ6V1Bpu8NJZMzn6y`);
    await fetch(`${base}/api/ice?peerId=wt17MCiJQqm278BkjWLQBbpPWP5QMuoQ6V1Bpu8NJZMzn6y`);
    assert.equal(peticiones, antes, 'la segunda y la tercera petición salen de la caché');
  } finally {
    hijo.kill();
  }
});

test('si el proveedor falla se queda con lo último bueno', async () => {
  const puertoProveedor = proveedor.address().port;
  const { hijo, base } = await arrancaRelé({
    ICE_TURN_API_URL: `http://127.0.0.1:${puertoProveedor}/credenciales?apiKey={key}`,
    ICE_TURN_API_KEY: 'otra-clave',
    ICE_TURN_API_TTL: '0',
  });
  try {
    const primera = await fetch(`${base}/api/ice?peerId=wt17MCiJQqm278BkjWLQBbpPWP5QMuoQ6V1Bpu8NJZMzn6y`).then((r) => r.json());
    assert.ok(primera.iceServers.some((s) => String(s.urls).includes('turn:')));

    responder = () => ({ error: 'sin saldo' });
    const segunda = await fetch(`${base}/api/ice?peerId=wt17MCiJQqm278BkjWLQBbpPWP5QMuoQ6V1Bpu8NJZMzn6y`).then((r) => r.json());
    const turn = segunda.iceServers.find((s) => String(s.urls).includes('turn:'));
    assert.ok(turn, 'sigue sirviendo el último bueno');
    assert.equal(turn.credential, 'clave-corta');
  } finally {
    responder = () => ({
      iceServers: [
        { urls: ['turn:global.relay.metered.ca:80'], username: 'usuario-corto', credential: 'clave-corta' },
      ],
    });
    hijo.kill();
  }
});

test('sin servicio de credenciales se usan las variables fijas de siempre', async () => {
  const { hijo, base } = await arrancaRelé({
    ICE_TURN_URL: 'turn:mi-servidor.example:3478',
    ICE_TURN_USERNAME: 'fijo',
    ICE_TURN_CREDENTIAL: 'fija',
  });
  try {
    const datos = await fetch(`${base}/api/ice?peerId=wt17MCiJQqm278BkjWLQBbpPWP5QMuoQ6V1Bpu8NJZMzn6y`).then((r) => r.json());
    const turn = datos.iceServers.find((s) => String(s.urls).includes('turn:'));
    assert.equal(turn.username, 'fijo');
    assert.equal(turn.credential, 'fija');
  } finally {
    hijo.kill();
  }
});
