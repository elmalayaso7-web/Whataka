'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(RAIZ, 'vender.html'), 'utf8');
const servidor = fs.readFileSync(path.join(RAIZ, 'server.js'), 'utf8');

test('vende por la ruta WTK → WPOL → USDT', () => {
  assert.match(html, /\[TOKEN, WPOL, USDT\]/);
  assert.match(html, /0xc2132D05D31c914a87C6611C10748AEb04B58e8F/);
});

test('aprueba antes de cambiar y respeta el mínimo', () => {
  assert.match(html, /allowance/);
  assert.match(html, /swapExactTokensForTokens/);
  assert.match(html, /980000000000000000n|98n\) \/ 100n/);
});

test('el servidor cotiza y sirve la página', () => {
  assert.match(servidor, /app\.get\('\/api\/cotizacion'/);
  assert.match(servidor, /'\/vender\.html'/);
});
