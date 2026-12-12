'use strict';

/* El paso de Render reemplaza TODAS las variables del servicio. Si el armado
 * del cuerpo se equivoca, un despliegue puede borrar la clave del firmante.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { construirEnv } = require('../scripts/tras-desplegar.js');

const NUEVA = '0x1111111111111111111111111111111111111111';

test('cambia MINING_CONTRACT y conserva las demás variables', () => {
  const env = construirEnv([
    { envVar: { key: 'CHAIN_ID', value: '137' } },
    { envVar: { key: 'MINING_CONTRACT', value: '0x2222222222222222222222222222222222222222' } },
    { envVar: { key: 'REPORT_SIGNER_KEY', value: 'clave' } },
  ], NUEVA);

  assert.deepEqual(env, [
    { key: 'CHAIN_ID', value: '137' },
    { key: 'MINING_CONTRACT', value: NUEVA },
    { key: 'REPORT_SIGNER_KEY', value: 'clave' },
  ]);
});

test('la añade si el servicio no la tenía', () => {
  const env = construirEnv([{ key: 'CHAIN_ID', value: '137' }], NUEVA);
  assert.equal(env.length, 2);
  assert.deepEqual(env[1], { key: 'MINING_CONTRACT', value: NUEVA });
});

test('no duplica la variable cuando ya existe', () => {
  const env = construirEnv([
    { key: 'MINING_CONTRACT', value: '0x2222222222222222222222222222222222222222' },
    { key: 'MINING_CONTRACT', value: '0x3333333333333333333333333333333333333333' },
  ], NUEVA);
  assert.equal(env.filter((e) => e.key === 'MINING_CONTRACT').length, 1);
  assert.equal(env[0].value, NUEVA);
});
