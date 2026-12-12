'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whataka-persistencia-'));
process.env.DATA_DIR = dir;
const persistencia = require('../lib/persistencia');

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('guarda y recupera el estado con números grandes como texto', () => {
  const estado = {
    directorio: { 'wt1abc': { name: 'Alicia', agreePub: 'PUB' } },
    ledger: { 'wt1abc': { score: 12.5, reports: 3 } },
    mining: { 'wt1abc': { relay: '42', claimed: { relay: '40' } } },
  };
  assert.equal(persistencia.guardar(estado), true);
  assert.deepEqual(persistencia.cargar(), estado);
  assert.equal(persistencia.info().existe, true);
});

test('un archivo corrupto no tumba el relé', () => {
  fs.writeFileSync(persistencia.ARCHIVO, '{ esto no es json', 'utf8');
  assert.equal(persistencia.cargar(), null);
});

test('programar guarda en segundo plano y guardarAhora fuerza el guardado', async () => {
  fs.rmSync(persistencia.ARCHIVO, { force: true });
  persistencia.programar(() => ({ ok: true }), 10);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(persistencia.cargar(), { ok: true });

  fs.rmSync(persistencia.ARCHIVO, { force: true });
  persistencia.programar(() => ({ ahora: true }), 10000);
  assert.equal(persistencia.guardarAhora(), true);
  assert.deepEqual(persistencia.cargar(), { ahora: true });
});
