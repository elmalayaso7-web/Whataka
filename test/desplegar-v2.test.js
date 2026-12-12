'use strict';

/* La página de despliegue es la que usa el dueño para lanzar el token desde
 * MetaMask. Estas pruebas fijan los valores que no pueden cambiar sin querer:
 * el firmante, el suministro y la ausencia de funciones de acuñación.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const PAGINA = path.join(RAIZ, 'desplegar-v2.html');
const ARTEFACTO = path.join(RAIZ, 'contract-artifact-v2.js');

test('la página de despliegue está en Polygon y con los valores buenos', () => {
  const html = fs.readFileSync(PAGINA, 'utf8');

  assert.match(html, /const POLYGON = 137;/);
  assert.match(html, /0x2a7F39bDF3dAe21c240536C4d26c05De0087127a/);
  assert.match(html, /parseUnits\('10000000', 18\)/);
  assert.match(html, /const HALVING = 315360000n;/);
  assert.match(html, /parseUnits\('0\.0004', 18\)/);
  assert.match(html, /parseUnits\('30000', 18\)/);
  assert.match(html, /contract-artifact-v2\.js/);
  assert.match(html, /vendor\/ethers\.umd\.min\.js/);

  // La página de pruebas era de Amoy; esta no debe poder desplegar en testnet.
  assert.doesNotMatch(html, /80002|Amoy|amoy/);
});

test('el artefacto embebido no tiene ninguna función de acuñación', () => {
  const fuente = fs.readFileSync(ARTEFACTO, 'utf8');
  assert.match(fuente, /window\.WHATAKA_TTCV2_ARTIFACT = \{/);

  const json = fuente.slice(fuente.indexOf('{'), fuente.lastIndexOf(';'));
  const artefacto = JSON.parse(json);
  const funciones = artefacto.abi.filter((f) => f.type === 'function').map((f) => f.name);

  for (const prohibida of ['mint', 'fundMiningPool', 'setAnnualMintCap', 'setMinter', 'rescueTokens']) {
    assert.ok(!funciones.includes(prohibida), `el artefacto no debe exponer ${prohibida}`);
  }
  assert.ok(funciones.includes('claimMiningReward'));
  assert.match(artefacto.bytecode, /^0x60/);
});

test('el artefacto coincide con el contrato compilado', () => {
  const compilado = JSON.parse(
    fs.readFileSync(path.join(RAIZ, 'contracts', 'artifacts', 'WhaTakaTTCv2.json'), 'utf8'),
  );
  const fuente = fs.readFileSync(ARTEFACTO, 'utf8');
  const embebido = JSON.parse(fuente.slice(fuente.indexOf('{'), fuente.lastIndexOf(';')));

  assert.equal(embebido.bytecode, compilado.bytecode,
    'contract-artifact-v2.js está desfasado: ejecuta npm run compile y regenera el artefacto');
});
