'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const metricas = require('../lib/metricas');

test('los contadores suman y se pueden consultar', () => {
  metricas.inc('prueba_total');
  metricas.inc('prueba_total', 2);
  const datos = metricas.snapshot();
  assert.equal(datos.counters.prueba_total, 3);
});

test('el formato Prometheus incluye tipos y valores', () => {
  metricas.inc('messages_relayed_total', 4);
  const texto = metricas.render({ peers: 2, directorio: 5, persistencia: true });
  assert.match(texto, /# TYPE whataka_peers_connected gauge/);
  assert.match(texto, /whataka_peers_connected 2/);
  assert.match(texto, /whataka_messages_relayed_total 4/);
  assert.match(texto, /whataka_state_persisted 1/);
  assert.match(texto, /whataka_process_resident_memory_bytes \d+/);
});
