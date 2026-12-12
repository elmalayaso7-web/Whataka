'use strict';

// El botón de cartera de la barra superior: existe junto a la bandera, comparte
// la acción de la tarjeta y su punto de estado tiene estilos que el navegador
// sí aplica (la primera mitad de la hoja está escapada y no cuenta).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(raiz, 'app.js'), 'utf8');

test('el botón de cartera va en la barra, antes de la bandera de idioma', () => {
  const barra = html.indexOf('id="bar-actions-dashboard"');
  const boton = html.indexOf('id="btn-dash-cartera"');
  const bandera = html.indexOf('id="btn-dash-idioma"');
  assert.ok(barra > -1 && boton > barra, 'el botón vive dentro de la barra del panel');
  assert.ok(boton < bandera, 'y aparece antes que la bandera');
});

test('la barra y la tarjeta comparten la misma acción de cartera', () => {
  assert.match(app, /async function accionCartera\(\)/, 'hay una sola acción de cartera');
  assert.match(app, /\$\('#connect-wallet-box'\)\.addEventListener\('click', accionCartera\)/);
  assert.match(app, /\$\('#btn-dash-cartera'\)\.addEventListener\('click', accionCartera\)/);
});

test('el punto de estado se pinta según el vínculo', () => {
  assert.match(app, /function pintarBotonCartera\(\)/);
  assert.match(app, /punto\.classList\.add\(aviso \? 'aviso' : 'ok'\)/, 'verde, o en aviso si falta POL o la cuenta cambió');
  assert.match(app, /punto\.classList\.add\('aviso'\)/, 'sin vincular en dorado');
  assert.match(app, /function updateWalletUI\(\) \{\s*\n\s*pintarBotonCartera\(\);/);
});

test('los estilos del punto están donde el navegador los lee', () => {
  const fin = html.lastIndexOf('</style>');
  const vivo = html.slice(html.lastIndexOf('MODO ZULIA DORADO', fin), fin);
  assert.match(vivo, /\.punto-cartera\s*\{/, 'las reglas van tras la parte escapada de la hoja');
  assert.match(vivo, /\.punto-cartera\.ok\s*\{\s*background:/);
});

test('la tarjeta avisa cuando la cartera vinculada no tiene POL', () => {
  assert.match(app, /function revisarGasCartera\(\)/);
  assert.match(app, /function carteraSinGas\(\)/);
  assert.match(app, /'Cartera vinculada · sin POL ⚠️'/);
  assert.match(app, /no puede pagar la comisión, envíale POL/);
});

test('el cobro está a la vista, en dos cuadritos bajo el aviso del teléfono', () => {
  const aviso = html.indexOf('id="aviso-llamadas"');
  const cuadros = html.indexOf('class="fila-cobro"');
  const numero = html.indexOf('id="cobro-arriba-wtk"');
  const boton = html.indexOf('id="btn-reclamar-arriba"');
  assert.ok(cuadros > aviso && numero > cuadros && boton > numero, 'van debajo del aviso, en ese orden');
  assert.match(app, /\$\('#btn-reclamar-arriba'\)\.addEventListener\('click', sendMiningReport\)/);
  assert.match(app, /const arriba = \$\('#cobro-arriba-wtk'\);/);
});

test('los cuadritos tienen estilos que el navegador aplica', () => {
  const fin = html.lastIndexOf('</style>');
  const vivo = html.slice(html.lastIndexOf('MODO ZULIA DORADO', fin), fin);
  assert.match(vivo, /\.cuadro-cobro\s*\{/);
  assert.match(vivo, /\.fila-cobro\s*\{/);
});
