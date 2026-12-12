'use strict';

/* La página mueve WTK real: el contrato y el router no pueden estar cambiados. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(RAIZ, 'transferir.html'), 'utf8');

test('apunta al token y al router correctos', () => {
  assert.match(html, /0x09b839f03d6266a18A898bF0be37a4e2fB94b4c8/);
  assert.match(html, /0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff/);
  assert.match(html, /0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270/);
});

test('no deja enviar a la misma cartera ni por encima del saldo', () => {
  assert.match(html, /misma cartera/);
  assert.match(html, /No tienes tanto WTK/);
});

test('el servidor sirve la página', () => {
  const servidor = fs.readFileSync(path.join(RAIZ, 'server.js'), 'utf8');
  assert.match(servidor, /'\/transferir\.html'/);
});
