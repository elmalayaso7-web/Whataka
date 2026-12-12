'use strict';

/* El simulador es la herramienta con la que se eligen suministro, halving y
 * factor. Si sus cuentas cambian sin querer, las decisiones se toman a ciegas.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'simular-emision.js');

const salida = () => execFileSync(process.execPath, [SCRIPT,
  '--suministro', '10000000', '--halving', '10', '--factor', '0.0004', '--puntos', '1200000000',
], { encoding: 'utf8' });

test('10 M con halving de 10 años reparten el 95 % en 70 años', () => {
  const texto = salida();
  assert.match(texto, /Distribuido en 70 años: 9\.525\.000 WTK \(95,3 % del suministro\)/);
  assert.match(texto, /Queda en el fondo: 475\.000 WTK/);
});

test('la recompensa por punto se parte a la mitad en cada época', () => {
  const texto = salida();
  assert.match(texto, /Recompensa por 1\.000 puntos en el año 1: 0,4 WTK/);
  assert.match(texto, /Recompensa por 1\.000 puntos en el año 70: 0,00625 WTK/);
});
