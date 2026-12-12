// Métricas del relé en formato Prometheus, además de /health.
//
// No se guardan en disco: son contadores del proceso actual. Sirven para ver
// si el relé reenvía, encola, rechaza identidades o pierde avisos push sin
// abrir el panel de Render.
'use strict';

const inicio = Date.now();
const contadores = new Map();

function inc(nombre, cantidad = 1) {
  if (!Number.isFinite(cantidad) || cantidad <= 0) return;
  contadores.set(nombre, (contadores.get(nombre) || 0) + cantidad);
}

function valor(nombre) {
  return contadores.get(nombre) || 0;
}

function snapshot(extra = {}) {
  return {
    uptimeSeconds: Math.floor((Date.now() - inicio) / 1000),
    counters: Object.fromEntries(contadores),
    ...extra,
  };
}

function linea(nombre, ayuda, tipo, valorActual) {
  return `# HELP ${nombre} ${ayuda}\n# TYPE ${nombre} ${tipo}\n${nombre} ${valorActual}`;
}

function render(extra = {}) {
  const memoria = process.memoryUsage();
  const lineas = [
    linea('whataka_uptime_seconds', 'Segundos desde que arrancó el relé', 'gauge', Math.floor((Date.now() - inicio) / 1000)),
    linea('whataka_peers_connected', 'Pares conectados en este momento', 'gauge', extra.peers || 0),
    linea('whataka_peers_directory', 'Contactos conocidos en el directorio', 'gauge', extra.directorio || 0),
    linea('whataka_buzon_messages', 'Sobres cifrados esperando en el buzón', 'gauge', extra.buzonMensajes || 0),
    linea('whataka_push_subscriptions', 'Suscripciones push activas', 'gauge', extra.pushSuscripciones || 0),
    linea('whataka_state_persisted', '1 si existe el archivo de estado', 'gauge', extra.persistencia ? 1 : 0),
    linea('whataka_websocket_connections_total', 'Conexiones WebSocket aceptadas', 'counter', valor('websocket_connections_total')),
    linea('whataka_hellos_total', 'Saludos de presencia aceptados', 'counter', valor('hellos_total')),
    linea('whataka_identity_rejected_total', 'Saludos rechazados por identidad inválida', 'counter', valor('identity_rejected_total')),
    linea('whataka_messages_relayed_total', 'Sobres reenviados a un par conectado', 'counter', valor('messages_relayed_total')),
    linea('whataka_messages_queued_total', 'Sobres guardados en el buzón', 'counter', valor('messages_queued_total')),
    linea('whataka_messages_undelivered_total', 'Sobres que no se pudieron guardar', 'counter', valor('messages_undelivered_total')),
    linea('whataka_messages_acknowledged_total', 'Sobres confirmados por el destinatario', 'counter', valor('messages_acknowledged_total')),
    linea('whataka_calls_started_total', 'Llamadas que empezaron con una oferta', 'counter', valor('calls_started_total')),
    linea('whataka_calls_signaled_total', 'Tramas de señalización de llamada', 'counter', valor('calls_signaled_total')),
    linea('whataka_push_sent_total', 'Avisos push entregados', 'counter', valor('push_sent_total')),
    linea('whataka_push_failed_total', 'Avisos push fallidos', 'counter', valor('push_failed_total')),
    linea('whataka_mining_reports_total', 'Reportes de minería firmados', 'counter', valor('mining_reports_total')),
    linea('whataka_mining_claims_total', 'Vales de minería firmados', 'counter', valor('mining_claims_total')),
    linea('whataka_wallets_registered_total', 'Carteras vinculadas a un Peer ID', 'counter', valor('wallets_registered_total')),
    linea('whataka_referrals_total', 'Invitaciones aceptadas', 'counter', valor('referrals_total')),
    linea('whataka_process_resident_memory_bytes', 'Memoria residente del proceso', 'gauge', memoria.rss),
    linea('whataka_nodejs_heap_used_bytes', 'Heap de Node.js en uso', 'gauge', memoria.heapUsed),
  ];
  return `${lineas.join('\n')}\n`;
}

module.exports = { inc, snapshot, render };
