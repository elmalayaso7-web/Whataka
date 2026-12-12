'use strict';

// Mismo estado, pero guardado en un almacén compatible con S3 (Cloudflare R2,
// Backblaze B2, MinIO). Aquí se prueba contra un S3 de mentira que habla el
// mismo protocolo: PUT del objeto y GET para recuperarlo.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whataka-s3-'));
process.env.DATA_DIR = dir;
process.env.STATE_REMOTE_MIN_MS = '0';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const objetos = new Map();
const peticiones = [];
const servidor = http.createServer((req, res) => {
  const trozos = [];
  req.on('data', (t) => trozos.push(t));
  req.on('end', () => {
    const cuerpo = Buffer.concat(trozos).toString('utf8');
    peticiones.push({ metodo: req.method, url: req.url, autorizacion: req.headers.authorization, cuerpo });
    if (req.method === 'PUT') {
      objetos.set(req.url, cuerpo);
      res.writeHead(200).end();
      return;
    }
    if (req.method === 'GET') {
      if (!objetos.has(req.url)) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(objetos.get(req.url));
      return;
    }
    res.writeHead(405).end();
  });
});

const persistencia = require('../lib/persistencia');
let puerto = 0;

test.before(async () => {
  puerto = await new Promise((ok) => servidor.listen(0, '127.0.0.1', () => ok(servidor.address().port)));
  process.env.S3_ENDPOINT = `http://127.0.0.1:${puerto}`;
  process.env.S3_BUCKET = 'whataka-estado';
  process.env.S3_ACCESS_KEY_ID = 'clave-de-prueba';
  process.env.S3_SECRET_ACCESS_KEY = 'secreto-de-prueba';
  process.env.S3_KEY = 'whataka/relay-state.json';
});

test.after(() => {
  servidor.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('el diagnóstico dice qué variables faltan sin enseñar valores', () => {
  const config = persistencia.diagnostico();
  assert.deepEqual(persistencia.info().config, config, 'info() lleva el diagnóstico');
  assert.equal(config.s3Endpoint, true);
  assert.equal(config.s3Bucket, true);
  assert.equal(config.s3AccessKey, true);
  assert.equal(config.s3SecretKey, true);
  assert.equal(config.r2AccountId, false);
  assert.equal(config.upstashUrl, false);
});

test('con S3 configurado el destino remoto es s3', () => {
  const info = persistencia.info();
  assert.equal(info.remota, true);
  assert.equal(info.tipoRemota, 's3');
});

test('guarda el objeto con firma SigV4 y lo recupera', async () => {
  const estado = { mining: { wt1abc: { call: '7' } }, wallets: { wt1abc: { address: '0xabc' } } };
  assert.equal(await persistencia.guardarRemoto(estado), true);

  const puesta = peticiones.at(-1);
  assert.equal(puesta.metodo, 'PUT');
  assert.equal(puesta.url, '/whataka-estado/whataka/relay-state.json');
  assert.match(puesta.autorizacion, /^AWS4-HMAC-SHA256 Credential=clave-de-prueba\/\d{8}\/us-east-1\/s3\/aws4_request/);
  assert.match(puesta.autorizacion, /SignedHeaders=host;x-amz-content-sha256;x-amz-date/);
  assert.match(puesta.autorizacion, /Signature=[0-9a-f]{64}$/);
  assert.equal(puesta.cuerpo, JSON.stringify({ version: 1, guardadoAt: JSON.parse(puesta.cuerpo).guardadoAt, estado }));

  assert.deepEqual(await persistencia.cargarRemoto(), estado);
});

test('un objeto que no existe devuelve null en vez de fallar', async () => {
  objetos.clear();
  assert.equal(await persistencia.cargarRemoto(), null);
});

test('al arrancar carga del S3 y deja copia en el archivo', async () => {
  const estado = { mining: { wts3: { relay: '4' } } };
  await persistencia.guardarRemoto(estado);
  assert.deepEqual(await persistencia.cargarInicial(), estado);
  assert.deepEqual(persistencia.cargar(), estado);
});

test('la firma cambia con el cuerpo y con la fecha, y usa región auto en R2', () => {
  const base = {
    endpoint: 'https://cuenta.r2.cloudflarestorage.com',
    bucket: 'b',
    key: 'k.json',
    accessKey: 'AK',
    secretKey: 'SK',
    region: 'auto',
  };
  const fecha = new Date('2026-11-25T12:00:00Z');
  const a = persistencia.firmarS3(base, 'PUT', 'uno', fecha);
  const b = persistencia.firmarS3(base, 'PUT', 'otro', fecha);
  const c = persistencia.firmarS3(base, 'PUT', 'uno', new Date('2026-11-25T12:00:01Z'));
  assert.notEqual(a.cabeceras.Authorization, b.cabeceras.Authorization);
  assert.notEqual(a.cabeceras.Authorization, c.cabeceras.Authorization);
  assert.match(a.cabeceras.Authorization, /\/20261125\/auto\/s3\/aws4_request/);
  assert.equal(a.url, 'https://cuenta.r2.cloudflarestorage.com/b/k.json');
});

test('si S3 falla, se anota el motivo y se sigue con el archivo', async () => {
  const guardado = { mining: { wtlocal: { relay: '1' } } };
  persistencia.guardar(guardado);
  process.env.S3_ENDPOINT = 'http://127.0.0.1:9';
  assert.equal(await persistencia.cargarRemoto(), null);
  assert.match(persistencia.info().ultimoErrorRemoto || '', /lectura/);
  assert.deepEqual(await persistencia.cargarInicial(), guardado);
  process.env.S3_ENDPOINT = `http://127.0.0.1:${puerto}`;
});
