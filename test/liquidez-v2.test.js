'use strict';

/* La página de liquidez mueve dinero real: si las direcciones del router o del
 * par cambian sin querer, el depósito acaba en otro sitio o falla.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(RAIZ, 'liquidez-v2.html'), 'utf8');

test('usa el router y la factoría de QuickSwap en Polygon', () => {
  assert.match(html, /0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff/); // router V2
  assert.match(html, /0x5757371414417b8C6CAad45bAeF941aBc7d3Ab32/); // factoría V2
  assert.match(html, /0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270/); // WPOL
  assert.match(html, /addLiquidityETH/);
});

test('no despliega ni pide claves: solo firma del usuario', () => {
  assert.doesNotMatch(html, /privateKey|private_key|frase secreta/i);
  assert.match(html, /eth_requestAccounts/);
});

test('el servidor sirve la página', () => {
  const servidor = fs.readFileSync(path.join(RAIZ, 'server.js'), 'utf8');
  assert.match(servidor, /'\/liquidez-v2\.html'/);
});
