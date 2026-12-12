'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { ethers } = require('ethers');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'verificar-firma.js');
// Cuenta de prueba pública (Hardhat #1): no tiene fondos ni se usa en producción.
const CARTERA = new ethers.Wallet('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const MENSAJE = '[polygonscan.com 12/12/2026 10:00:00] I, prueba, hereby verify that I am the owner of 0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130';

const firmar = (mensaje) => CARTERA.signMessage(mensaje);

const ejecutar = (args) =>
  execFileSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

test('acepta la firma de la dirección que la emitió', async () => {
  const firma = await firmar(MENSAJE);
  const salida = ejecutar([MENSAJE, firma, CARTERA.address]);
  assert.match(salida, /✅ la firma es de esa dirección/);
  assert.match(salida, new RegExp(CARTERA.address));
});

test('rechaza la firma si la dirección esperada es otra', async () => {
  const otra = '0xb8AE095350e8B141204b4bD61894be08EFed54fc';
  const firma = await firmar(MENSAJE);
  assert.throws(() => ejecutar([MENSAJE, firma, otra]), (error) => {
    assert.equal(error.status, 1);
    assert.match(String(error.stdout), /❌ la firma NO es de esa dirección/);
    return true;
  });
});

test('rechaza si el mensaje cambió aunque sea un carácter', async () => {
  const firma = await firmar(MENSAJE);
  assert.throws(() => ejecutar([MENSAJE + ' ', firma, CARTERA.address]), (error) => {
    assert.equal(error.status, 1);
    return true;
  });
});

test('avisa si la firma viene mal formada', () => {
  assert.throws(() => ejecutar([MENSAJE, '0x1234', CARTERA.address]), (error) => {
    assert.equal(error.status, 1);
    assert.match(String(error.stderr), /no se pudo leer/);
    return true;
  });
});
