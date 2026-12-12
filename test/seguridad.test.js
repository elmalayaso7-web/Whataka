'use strict';

// El número de seguridad solo sirve si los dos contactos ven exactamente el
// mismo. Si dependiera del orden de las claves, cada móvil mostraría uno
// distinto y la verificación sería imposible.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { numeroSeguridad, cambioDeClave } = require('../lib/seguridad');

test('el número de seguridad es igual para los dos contactos', async () => {
  const uno = await numeroSeguridad('clave-de-A', 'clave-de-B');
  const dos = await numeroSeguridad('clave-de-B', 'clave-de-A');
  assert.equal(uno, dos);
  assert.match(uno, /^(\d{5} ){11}\d{5}$/);
  assert.equal(uno.length, 71);
});

test('claves distintas producen números distintos', async () => {
  const uno = await numeroSeguridad('A', 'B');
  const dos = await numeroSeguridad('A', 'C');
  assert.notEqual(uno, dos);
});

test('sin las dos claves no hay número', async () => {
  assert.equal(await numeroSeguridad('', 'B'), '');
  assert.equal(await numeroSeguridad('A', null), '');
});

test('solo se avisa cuando la clave cambia de verdad', () => {
  assert.equal(cambioDeClave('vieja', 'nueva', undefined), true);
  assert.equal(cambioDeClave('igual', 'igual', undefined), false);
  assert.equal(cambioDeClave(null, 'nueva', undefined), false);
  assert.equal(cambioDeClave('vieja', 'nueva', 'nueva'), false);
  assert.equal(cambioDeClave('vieja', 'nueva', 'otra'), true);
});


test('el service worker precarga el módulo de seguridad', () => {
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.match(sw, /'\.\/lib\/seguridad\.js'/, 'sin él, el candado no funciona sin conexión');
});
