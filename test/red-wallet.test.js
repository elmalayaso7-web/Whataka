'use strict';

// La app nunca debe mandar la wallet a una testnet por su cuenta: si el relé
// todavía no ha dicho en qué red está el contrato, se asume Polygon real.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

test('la red por defecto es Polygon real', () => {
  assert.match(app, /const CHAIN_ID_DEFECTO = 137;/, 'hay una sola red por defecto y es 137');
});

test('ningún respaldo esconde la testnet', () => {
  const sospechosas = app
    .split('\n')
    .filter((l) => /(\|\||:|=)\s*80002\b/.test(l) && !l.trim().startsWith('//'));
  assert.deepEqual(sospechosas, [], 'no quedan respaldos a Amoy');
});

test('al conectar se usa la red del relé y, si falla, se avisa', () => {
  assert.match(app, /const chainId = cfg \? cfg\.chainId : CHAIN_ID_DEFECTO;/);
  assert.match(app, /if \(!cambiada\) \{[\s\S]{0,200}El WTK vive en Polygon/);
});

test('el cobro se re-vincula si el relé tiene otra cartera para el nodo', () => {
  assert.match(
    app,
    /if \(voucherRes\.status === 409 \|\| voucherRes\.status === 403\) \{/,
    'un 403 por cartera cambiada no debe dejar el cobro muerto',
  );
});

test('el cobro comprueba la cuenta, simula antes y manda gas fijo', () => {
  assert.match(app, /const cuentaFirma = await signer\.getAddress\(\);/, 'lee la cuenta que firma');
  assert.match(app, /MetaMask está firmando con/, 'avisa si no es la del vale');
  assert.match(app, /await provider\.call\(\{/, 'simula el cobro antes de abrir MetaMask');
  assert.match(app, /el vale caducó mientras confirmabas/, 'detecta el vale caducado');
  assert.match(app, /\{ gasLimit: 300000 \}/, 'manda gas fijo para que la wallet no se niegue');
});

test('el relé da 30 minutos de margen para confirmar el vale', () => {
  const servidor = require('node:fs').readFileSync('server.js', 'utf8');
  assert.match(servidor, /VOUCHER_TTL_SECONDS = numeroDeEntorno\('VOUCHER_TTL_SECONDS', 1800\)/);
});
