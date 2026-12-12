// Repetidor TURN propio, configurado desde Ajustes.
//
// Sin TURN, dos teléfonos en redes móviles o detrás de un NAT estricto no
// encuentran camino y la llamada se queda en «Conectando». El relé puede
// publicar uno con ICE_TURN_*; esto es el plan B para quien tiene sus propias
// credenciales (Cloudflare, Metered, coturn…) y no puede tocar el servidor.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WhaTakaTurn = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CLAVE = 'whataka.turn';

  const limpia = (valor) => String(valor == null ? '' : valor).trim();

  // Acepta «turn:host:3478», «turns:host:5349?transport=tcp» y listas separadas
  // por comas. Devuelve el servidor listo para RTCPeerConnection o el motivo
  // exacto por el que no sirve.
  function analiza(ajustes) {
    const url = limpia(ajustes && ajustes.url);
    if (!url) return { ok: false, motivo: 'sin-url' };
    const urls = url.split(',').map((u) => u.trim()).filter(Boolean);
    if (!urls.length || urls.some((u) => !/^turns?:[^\s]+$/i.test(u))) {
      return { ok: false, motivo: 'url-invalida' };
    }
    const usuario = limpia(ajustes && ajustes.usuario);
    const credencial = limpia(ajustes && ajustes.credencial);
    if (!usuario || !credencial) return { ok: false, motivo: 'sin-credenciales' };
    return { ok: true, servidor: { urls, username: usuario, credential: credencial } };
  }

  function lee(almacen) {
    try {
      const crudo = almacen && almacen.getItem(CLAVE);
      if (!crudo) return null;
      const datos = JSON.parse(crudo);
      return datos && typeof datos === 'object' ? datos : null;
    } catch {
      return null;
    }
  }

  function guarda(almacen, ajustes) {
    almacen.setItem(CLAVE, JSON.stringify({
      url: limpia(ajustes.url),
      usuario: limpia(ajustes.usuario),
      credencial: limpia(ajustes.credencial),
    }));
  }

  function borra(almacen) {
    try { almacen.removeItem(CLAVE); } catch { /* almacén de solo lectura */ }
  }

  // Añade el TURN propio a la lista del relé sin duplicarlo.
  function añade(iceServers, servidor) {
    if (!Array.isArray(iceServers) || !servidor) return iceServers || [];
    const ya = iceServers.some((s) => {
      const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
      return urls.some((u) => servidor.urls.includes(String(u)));
    });
    if (ya) return iceServers;
    return [...iceServers, servidor];
  }

  return { CLAVE, analiza, lee, guarda, borra, añade };
});
