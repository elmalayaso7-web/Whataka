'use strict';

const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib/liquidez.js');
const fs = require('node:fs');

test('convierte cantidades a wei y rechaza lo que no es número', () => {
  assert.strictEqual(L.aWei('10000').toString(), '10000000000000000000000');
  assert.strictEqual(L.aWei('1,5').toString(), '1500000000000000000');
  assert.strictEqual(L.aWei('0.5').toString(), '500000000000000000');
  assert.strictEqual(L.aWei('abc'), null);
  assert.strictEqual(L.aWei('0'), null);
  assert.strictEqual(L.aWei(''), null);
  assert.strictEqual(L.aWei('1.1234567890123456789'), null, 'más decimales que 18 no vale');
});

test('el precio del par sale de la proporción', () => {
  assert.strictEqual(L.precioPolPorWtk(L.aWei('10000'), L.aWei('2')), '0.0002');
  assert.strictEqual(L.precioPolPorWtk(L.aWei('1000'), L.aWei('1')), '0.001');
});

test('los mínimos dejan un margen para que no falle al confirmar', () => {
  const { wtkMin, polMin } = L.minimos(L.aWei('10000'), L.aWei('2'));
  assert.strictEqual(wtkMin.toString(), '9900000000000000000000');
  assert.strictEqual(polMin.toString(), '1900000000000000000');
});

test('validar exige POL suficiente y limita los wtk del fondo', () => {
  assert.strictEqual(L.validar('10000', '2').ok, true);
  assert.match(L.validar('10000', '0.1').error, /al menos 0.5 POL/);
  assert.match(L.validar('60000', '2').error, /Como mucho 50000 wtk/);
  assert.match(L.validar('', '2').error, /cuántos wtk/);
  assert.match(L.validar('10000', '').error, /cuántos POL/);
});

test('el panel solo lo ve el dueño y usa el router de QuickSwap', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const app = fs.readFileSync('app.js', 'utf8');
  assert.match(html, /id="panel-liquidez" hidden/, 'arranca oculto');
  assert.match(html, /id="btn-crear-liquidez"/);
  assert.match(html, /lib\/liquidez\.js/, 'el módulo se carga en la página');
  assert.match(app, /dueno\.toLowerCase\(\) !== state\.wallet\.toLowerCase\(\)/, 'se oculta si no eres el dueño');
  assert.match(app, /no es la dueña del contrato/, 'el cobro de liquidez comprueba el dueño');
  assert.match(app, /token\.rescueTokens\(/, 'rescata del fondo');
  assert.match(app, /token\.approve\(LIQ\.ROUTER/, 'autoriza al router');
  assert.match(app, /router\.addLiquidityETH\(/, 'crea el par con el router');
  assert.strictEqual(L.ROUTER, '0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff');
});

test('cancelar en la cartera se explica en español, no con el texto de MetaMask', () => {
  const app = fs.readFileSync('app.js', 'utf8');
  assert.match(app, /function mensajeDeError\(err\)/, 'hay un traductor de errores');
  assert.match(app, /Cancelaste la solicitud en la cartera: no se envió nada\./);
  assert.match(app, /action_rejected/i, 'reconoce la cancelación de MetaMask');
  assert.match(app, /const msg = mensajeDeError\(err\)/, 'el cobro usa el traductor');
});

test('la página suelta de liquidez se sirve y hace el par por su cuenta', () => {
  const html = fs.readFileSync('liquidez.html', 'utf8');
  const server = fs.readFileSync('server.js', 'utf8');
  assert.match(html, /id="btn-crear"/);
  assert.match(html, /WhaTakaLiquidez/, 'usa el módulo compartido');
  assert.match(html, /LIQ\.FACTORY/, 'usa la fábrica de QuickSwap');
  assert.match(html, /addLiquidityETH/);
  assert.match(html, /rescueTokens/, 'saca los wtk del fondo');
  assert.match(server, /'\/liquidez\.html'/, 'el relé sirve la página');
});

test('la lista de tokens publica el wtk con su logo', () => {
  const lista = JSON.parse(fs.readFileSync('tokenlist.json', 'utf8'));
  const [token] = lista.tokens;
  assert.strictEqual(token.chainId, 137);
  assert.strictEqual(token.address, '0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130');
  assert.strictEqual(token.symbol, 'wtk');
  assert.strictEqual(token.decimals, 18);
  assert.match(token.logoURI, /^https:\/\/whataka\.vip\/icons\/icon-512\.png$/);
  assert.ok(fs.existsSync('icons/icon-512.png'), 'el logo existe en el repo');
  assert.match(fs.readFileSync('server.js', 'utf8'), /'\/tokenlist\.json'/);
});
