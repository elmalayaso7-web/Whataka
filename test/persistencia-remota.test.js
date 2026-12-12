'use strict';

// El estado del relé tiene que sobrevivir a los reinicios de Render. Aquí se
// prueba contra un Upstash de mentira que habla el mismo protocolo REST: el
// comando viaja como array JSON y la respuesta viene en { result }.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whataka-remota-'));
process.env.DATA_DIR = dir;
process.env.STATE_REMOTE_MIN_MS = '0';
process.env.STATE_KEY = 'whataka:prueba';

function crearUpstash() {
  const datos = new Map();
  const peticiones = [];
  const servidor = http.createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (trozo) => { cuerpo += trozo; });
    req.on('end', () => {
      peticiones.push({ autorizacion: req.headers.authorization, cuerpo });
      let comando;
      try {
        comando = JSON.parse(cuerpo);
      } catch {
        res.writeHead(400).end('{"error":"json inválido"}');
        return;
      }
      const [operacion, clave, valor] = comando;
      if (operacion === 'SET') {
        datos.set(clave, valor);
        res.end('{"result":"OK"}');
        return;
      }
      if (operacion === 'GET') {
        res.end(JSON.stringify({ result: datos.has(clave) ? datos.get(clave) : null }));
        return;
      }
      res.end('{"error":"comando desconocido"}');
    });
  });
  return { servidor, datos, peticiones };
}

function escuchar(servidor) {
  return new Promise((ok) => servidor.listen(0, '127.0.0.1', () => ok(servidor.address().port)));
}

function cerrar(servidor) {
  return new Promise((ok) => servidor.close(ok));
}

const upstash = crearUpstash();
let puerto = 0;

// DATA_DIR y la clave remota se fijan al cargar el módulo; la URL y el token se
// leen en cada llamada, así que el puerto del Upstash de mentira puede llegar
// después.
const persistencia = require('../lib/persistencia');

test.before(async () => {
  puerto = await escuchar(upstash.servidor);
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${puerto}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'token-de-prueba';
});

test.after(async () => {
  await cerrar(upstash.servidor);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('detecta que hay destino remoto configurado', () => {
  const info = persistencia.info();
  assert.equal(info.remota, true);
  assert.equal(info.claveRemota, 'whataka:prueba');
  assert.equal(persistencia.hayRemoto(), true);
});

test('guarda en el remoto y lo recupera con el token puesto', async () => {
  const estado = { mining: { wt1abc: { relay: '42', call: '7' } }, wallets: { wt1abc: { address: '0xabc' } } };
  assert.equal(await persistencia.guardarRemoto(estado), true);

  const guardada = upstash.peticiones.at(-1);
  assert.equal(guardada.autorizacion, 'Bearer token-de-prueba');
  const [operacion, clave] = JSON.parse(guardada.cuerpo);
  assert.equal(operacion, 'SET');
  assert.equal(clave, 'whataka:prueba');

  assert.deepEqual(await persistencia.cargarRemoto(), estado);
});

test('el remoto manda sobre el archivo al arrancar', async () => {
  persistencia.guardar({ mining: { wtviejo: { relay: '1' } } });
  await persistencia.guardarRemoto({ mining: { wtnuevo: { relay: '9' } } });

  const cargado = await persistencia.cargarInicial();
  assert.deepEqual(cargado, { mining: { wtnuevo: { relay: '9' } } });
  assert.deepEqual(persistencia.cargar(), cargado, 'el archivo queda como copia');
});

test('si el remoto falla se sigue usando el archivo', async () => {
  const guardado = { mining: { wtlocal: { relay: '3' } } };
  persistencia.guardar(guardado);
  process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:9';

  assert.equal(await persistencia.cargarRemoto(), null);
  assert.deepEqual(await persistencia.cargarInicial(), guardado);

  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${puerto}`;
});

test('un estado remoto con formato raro se ignora', async () => {
  upstash.datos.set('whataka:prueba', '{"version":99,"estado":{}}');
  assert.equal(await persistencia.cargarRemoto(), null);
  upstash.datos.delete('whataka:prueba');
});

test('programar y volcar escriben también en el remoto', async () => {
  const estado = { mining: { wtprog: { relay: '5' } } };
  persistencia.programar(() => estado, 5);
  await new Promise((ok) => setTimeout(ok, 60));
  assert.deepEqual(await persistencia.cargarRemoto(), estado);

  const otro = { mining: { wtvolcado: { relay: '6' } } };
  persistencia.programar(() => otro, 10000);
  assert.equal(await persistencia.volcar(), true);
  assert.deepEqual(await persistencia.cargarRemoto(), otro);
});

test('sin variables de entorno no hay remoto y no se rompe nada', async () => {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  assert.equal(persistencia.hayRemoto(), false);
  assert.equal(await persistencia.guardarRemoto({ a: 1 }), false);
  assert.equal(await persistencia.cargarRemoto(), null);

  process.env.UPSTASH_REDIS_REST_URL = url;
  process.env.UPSTASH_REDIS_REST_TOKEN = token;
});
