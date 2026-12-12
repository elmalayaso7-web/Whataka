const test = require('node:test');
const assert = require('node:assert');

const turn = require('../lib/turn.js');

// Almacén falso con la misma forma que localStorage.
function almacenFalso(inicial = {}) {
  const datos = { ...inicial };
  return {
    getItem: (clave) => (clave in datos ? datos[clave] : null),
    setItem: (clave, valor) => { datos[clave] = String(valor); },
    removeItem: (clave) => { delete datos[clave]; },
    datos,
  };
}

test('acepta una dirección turn con usuario y clave', () => {
  const r = turn.analiza({ url: 'turn:turn.ejemplo.com:3478', usuario: 'u', credencial: 'c' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.servidor, {
    urls: ['turn:turn.ejemplo.com:3478'],
    username: 'u',
    credential: 'c',
  });
});

test('acepta turns y varias direcciones separadas por comas', () => {
  const r = turn.analiza({
    url: 'turn:a.com:3478, turns:a.com:5349?transport=tcp',
    usuario: 'u',
    credencial: 'c',
  });
  assert.equal(r.ok, true);
  assert.equal(r.servidor.urls.length, 2);
});

test('rechaza lo que no puede funcionar, con su motivo', () => {
  assert.equal(turn.analiza({}).motivo, 'sin-url');
  assert.equal(turn.analiza({ url: 'http://x.com' }).motivo, 'url-invalida');
  assert.equal(turn.analiza({ url: 'stun:x.com:19302', usuario: 'u', credencial: 'c' }).motivo, 'url-invalida');
  assert.equal(turn.analiza({ url: 'turn:x.com:3478' }).motivo, 'sin-credenciales');
  assert.equal(turn.analiza({ url: 'turn:x.com:3478', usuario: 'u' }).motivo, 'sin-credenciales');
});

test('guarda, lee y borra los ajustes', () => {
  const almacen = almacenFalso();
  assert.equal(turn.lee(almacen), null);
  turn.guarda(almacen, { url: ' turn:x.com:3478 ', usuario: ' u ', credencial: ' c ' });
  assert.deepEqual(turn.lee(almacen), { url: 'turn:x.com:3478', usuario: 'u', credencial: 'c' });
  turn.borra(almacen);
  assert.equal(turn.lee(almacen), null);
});

test('un almacén con basura no rompe la app', () => {
  const almacen = almacenFalso({ 'whataka.turn': '{esto no es json' });
  assert.equal(turn.lee(almacen), null);
  assert.doesNotThrow(() => turn.borra(almacenFalso()));
});

test('añade el repetidor sin duplicarlo', () => {
  const servidor = { urls: ['turn:x.com:3478'], username: 'u', credential: 'c' };
  const base = [{ urls: ['stun:stun.l.google.com:19302'] }];
  const conTurn = turn.añade(base, servidor);
  assert.equal(conTurn.length, 2);
  assert.equal(conTurn[1], servidor);
  assert.equal(turn.añade(conTurn, servidor).length, 2, 'no lo mete dos veces');
  assert.deepEqual(turn.añade(null, servidor), [], 'sin lista no inventa nada');
});
