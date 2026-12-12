'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { valeVigente, liberarReservadas, faltaParaMinimo } = require('../lib/vale-pendiente');

function entrada(deadline, units = { relay: '3', store: '0', uptime: '2', call: '5', reputation: '0' }) {
  return {
    claimed: { relay: 3n, uptime: 2n, call: 5n },
    vale: { reportHash: '0xabc', deadline, units, signature: '0x00' },
  };
}

test('un vale sin caducar se devuelve tal cual', () => {
  const e = entrada(1000);
  assert.equal(valeVigente(e, 999).reportHash, '0xabc');
  assert.equal(valeVigente(e, 1000).reportHash, '0xabc', 'el último segundo todavía vale');
});

test('un vale caducado no se devuelve y libera lo reservado', () => {
  const e = entrada(1000);
  assert.equal(valeVigente(e, 1001), null);
  liberarReservadas(e);
  assert.equal(e.vale, null);
  assert.equal(e.claimed.relay, 0n);
  assert.equal(e.claimed.uptime, 0n);
  assert.equal(e.claimed.call, 0n);
});

test('liberar nunca deja contadores negativos', () => {
  const e = entrada(1000);
  e.claimed.call = 1n;
  liberarReservadas(e);
  assert.equal(e.claimed.call, 0n);
});

test('sin vale pendiente no hay nada que liberar', () => {
  const e = { claimed: { relay: 1n, uptime: 0n, call: 0n }, vale: null };
  assert.equal(liberarReservadas(e), false);
  assert.equal(e.claimed.relay, 1n);
  assert.equal(valeVigente(e, 1), null);
});

test('un vale sin fecha válida no se considera vigente', () => {
  const e = entrada('no-es-un-numero');
  assert.equal(valeVigente(e, 1), null);
});

test('el mínimo de cobro deja pendiente lo que no llega', () => {
  const minimo = 10n ** 18n; // 1 WTK
  assert.equal(faltaParaMinimo(3n * 10n ** 17n, minimo), 7n * 10n ** 17n);
  assert.equal(faltaParaMinimo(minimo, minimo), 0n);
  assert.equal(faltaParaMinimo(5n * 10n ** 18n, minimo), 0n);
  assert.equal(faltaParaMinimo(1n, 0n), 0n, 'mínimo cero lo desactiva');
});
