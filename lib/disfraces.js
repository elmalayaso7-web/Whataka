// Disfraces para las videollamadas: gafas, sombreros, máscaras, zombi, pájaro…
//
// Todo se dibuja a mano con formas del lienzo: no hay imágenes que descargar y
// se ve igual de nítido en la miniatura que a tamaño de llamada. La posición
// sale de los 68 puntos de la cara que da el detector (lib/efectos.js).
//
// El sistema de coordenadas de cada disfraz está en «unidades de ojo»: el ojo
// derecho está en (-0.5, 0) y el izquierdo en (0.5, 0), el eje X va de sien a
// sien y el Y hacia abajo. Así cada pieza se escribe una vez y sirve para
// cualquier cara, tamaño o inclinación.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WhaTakaDisfraces = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CATALOGO = [
    { id: 'ninguno', nombre: 'Ninguno', color: '#243a52', categoria: 'ninguno' },
    { id: 'sombrero', nombre: 'Sombrero', color: '#6b4a2f', categoria: 'sombrero' },
    { id: 'copa', nombre: 'Copa', color: '#1c1f26', categoria: 'sombrero' },
    { id: 'corona', nombre: 'Corona', color: '#e8b84b', categoria: 'sombrero' },
    { id: 'vaquero', nombre: 'Vaquero', color: '#b98c5a', categoria: 'sombrero' },
    { id: 'fiesta', nombre: 'Fiesta', color: '#e05a8a', categoria: 'sombrero' },
    { id: 'gorra', nombre: 'Gorra', color: '#2f6fd0', categoria: 'sombrero' },
    { id: 'chef', nombre: 'Chef', color: '#f4f6f8', categoria: 'sombrero' },
    { id: 'gato', nombre: 'Gato', color: '#3b3b44', categoria: 'sombrero' },
    { id: 'perro', nombre: 'Perro', color: '#8a6a4a', categoria: 'sombrero' },
    { id: 'diablo', nombre: 'Diablo', color: '#a3242a', categoria: 'sombrero' },
    { id: 'vikingo', nombre: 'Vikingo', color: '#8d99ae', categoria: 'sombrero' },
    { id: 'halo', nombre: 'Aureola', color: '#ffe27a', categoria: 'sombrero' },
    { id: 'unicornio', nombre: 'Unicornio', color: '#f2b8d0', categoria: 'sombrero' },
    { id: 'antenas', nombre: 'Antenas', color: '#6ee7b7', categoria: 'sombrero' },
    { id: 'flores', nombre: 'Flores', color: '#ff8fb1', categoria: 'sombrero' },

    { id: 'gafas', nombre: 'Gafas', color: '#1b1d22', categoria: 'careta' },
    { id: 'gafas3d', nombre: 'Gafas 3D', color: '#3a7bd5', categoria: 'careta' },
    { id: 'bigote', nombre: 'Bigote', color: '#3a2a20', categoria: 'careta' },
    { id: 'calavera', nombre: 'Calavera', color: '#e9eef2', categoria: 'careta' },
    { id: 'zombi', nombre: 'Zombi', color: '#6f9e4f', categoria: 'careta' },
    { id: 'pajaro', nombre: 'Pájaro', color: '#f2c94c', categoria: 'careta' },
    { id: 'pirata', nombre: 'Pirata', color: '#c0392b', categoria: 'careta' },
    { id: 'payaso', nombre: 'Payaso', color: '#e74c3c', categoria: 'careta' },
    { id: 'tigre', nombre: 'Tigre', color: '#e8a13a', categoria: 'careta' },
    { id: 'robot', nombre: 'Robot', color: '#8fa3b8', categoria: 'careta' },
    { id: 'vampiro', nombre: 'Vampiro', color: '#7a1f2b', categoria: 'careta' },
    { id: 'corazon', nombre: 'Corazón', color: '#ff4d6d', categoria: 'careta' },
    { id: 'estrellas', nombre: 'Estrellas', color: '#ffd166', categoria: 'careta' },
    { id: 'rubor', nombre: 'Rubor', color: '#ff9aa2', categoria: 'careta' },
    { id: 'lengua', nombre: 'Lengua', color: '#ff6b81', categoria: 'careta' },
    { id: 'beso', nombre: 'Beso', color: '#e63946', categoria: 'careta' },
    { id: 'escarcha', nombre: 'Escarcha', color: '#bfe9ff', categoria: 'careta' },
    { id: 'conejo', nombre: 'Conejo', color: '#f2e9e4', categoria: 'careta' },
    { id: 'cerdo', nombre: 'Cerdo', color: '#f2a6b3', categoria: 'careta' },
    { id: 'vaca', nombre: 'Vaca', color: '#f4f4f0', categoria: 'careta' },
    { id: 'leon', nombre: 'León', color: '#d9903f', categoria: 'careta' },
    { id: 'rana', nombre: 'Rana', color: '#6aa84f', categoria: 'careta' },
    { id: 'alien', nombre: 'Alien', color: '#7ed957', categoria: 'careta' },
    { id: 'bruja', nombre: 'Bruja', color: '#4b2e83', categoria: 'sombrero' },
  ];

  const porId = (id) => CATALOGO.find((d) => d.id === id) || CATALOGO[0];

  function media(puntos) {
    const n = puntos.length || 1;
    return {
      x: puntos.reduce((s, p) => s + p.x, 0) / n,
      y: puntos.reduce((s, p) => s + p.y, 0) / n,
    };
  }

  // Pasa un punto de la imagen a coordenadas del disfraz (unidades de ojo).
  function aLocal(p, punto) {
    const dx = punto.x - p.centroOjos.x;
    const dy = punto.y - p.centroOjos.y;
    const cos = Math.cos(-p.angulo);
    const sin = Math.sin(-p.angulo);
    return {
      x: (dx * cos - dy * sin) / p.distanciaOjos,
      y: (dx * sin + dy * cos) / p.distanciaOjos,
    };
  }

  // Los 68 puntos vienen en píxeles de la imagen. Aquí se sacan las medidas que
  // necesitan los disfraces: centro y tamaño de los ojos, inclinación de la
  // cabeza y dónde caen nariz, boca y mentón.
  function puntosCara(puntos) {
    if (!Array.isArray(puntos) || puntos.length < 68) return null;
    const ojoDer = media(puntos.slice(36, 42));
    const ojoIzq = media(puntos.slice(42, 48));
    const cejaDer = media(puntos.slice(17, 22));
    const cejaIzq = media(puntos.slice(22, 27));
    const dx = ojoIzq.x - ojoDer.x;
    const dy = ojoIzq.y - ojoDer.y;
    const distanciaOjos = Math.hypot(dx, dy);
    if (!distanciaOjos) return null;

    const centroOjos = { x: (ojoDer.x + ojoIzq.x) / 2, y: (ojoDer.y + ojoIzq.y) / 2 };
    const anchoCara = Math.hypot(puntos[16].x - puntos[0].x, puntos[16].y - puntos[0].y) || distanciaOjos * 2.2;
    const menton = puntos[8];
    const altoCara = Math.hypot(menton.x - cejaDer.x, menton.y - cejaDer.y) || distanciaOjos * 2.4;

    const cara = {
      ojoDer,
      ojoIzq,
      centroOjos,
      cejaDer,
      cejaIzq,
      nariz: puntos[30],
      boca: media([puntos[48], puntos[51], puntos[54], puntos[57]]),
      menton,
      distanciaOjos,
      angulo: Math.atan2(dy, dx),
      anchoCara,
      altoCara,
    };
    cara.cejaDerLocal = aLocal(cara, cejaDer);
    cara.cejaIzqLocal = aLocal(cara, cejaIzq);
    cara.narizLocal = aLocal(cara, cara.nariz);
    cara.bocaLocal = aLocal(cara, cara.boca);
    cara.mentonLocal = aLocal(cara, menton);
    return cara;
  }

  // Medidas de una cara corriente, para dibujar las miniaturas del selector
  // sin necesidad de una foto ni del detector.
  function puntosSinteticos(centro = { x: 56, y: 52 }, distanciaOjos = 30) {
    return {
      centroOjos: centro,
      ojoDer: { x: centro.x - distanciaOjos / 2, y: centro.y },
      ojoIzq: { x: centro.x + distanciaOjos / 2, y: centro.y },
      distanciaOjos,
      angulo: 0,
      anchoCara: distanciaOjos * 2.6,
      altoCara: distanciaOjos * 3.1,
      cejaDerLocal: { x: -0.5, y: -0.62 },
      cejaIzqLocal: { x: 0.5, y: -0.62 },
      narizLocal: { x: 0, y: 0.62 },
      bocaLocal: { x: 0, y: 1.05 },
      mentonLocal: { x: 0, y: 1.95 },
    };
  }

  // ── Ayudas de dibujo ──────────────────────────────────────────────────────
  function redondeado(ctx, x, y, ancho, alto, radio) {
    const r = Math.min(radio, ancho / 2, alto / 2);
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(x, y, ancho, alto, r);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + ancho - r, y);
    ctx.quadraticCurveTo(x + ancho, y, x + ancho, y + r);
    ctx.lineTo(x + ancho, y + alto - r);
    ctx.quadraticCurveTo(x + ancho, y + alto, x + ancho - r, y + alto);
    ctx.lineTo(x + r, y + alto);
    ctx.quadraticCurveTo(x, y + alto, x, y + alto - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function elipse(ctx, x, y, rx, ry) {
    ctx.beginPath();
    if (ctx.ellipse) ctx.ellipse(x, y, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
    else ctx.arc(x, y, Math.max(Math.abs(rx), Math.abs(ry)), 0, Math.PI * 2);
  }

  function circulo(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, Math.abs(r), 0, Math.PI * 2);
    ctx.fill();
  }

  function triangulo(ctx, a, b, c) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
  }

  // Pone el lienzo en coordenadas del disfraz y llama al dibujo.
  function conMarco(ctx, cara, dibujo) {
    ctx.save();
    ctx.translate(cara.centroOjos.x, cara.centroOjos.y);
    ctx.rotate(cara.angulo || 0);
    ctx.scale(cara.distanciaOjos, cara.distanciaOjos);
    dibujo();
    ctx.restore();
  }

  // Silueta de la cara para las máscaras: desde un poco por encima de las
  // cejas hasta la punta de la barbilla, que es lo que dan los puntos.
  const CEJA_ARRIBA = -0.75;
  function caraElipse(cara) {
    const abajo = cara.mentonLocal ? cara.mentonLocal.y : 1.9;
    return {
      cy: (CEJA_ARRIBA + abajo) / 2,
      ry: (abajo - CEJA_ARRIBA) / 2,
      rx: ((cara.anchoCara || cara.distanciaOjos * 2.6) / 2) / cara.distanciaOjos * 0.92,
    };
  }

  // ── Cada disfraz ─────────────────────────────────────────────────────────
  function pintaGafas(ctx, cara, lentes, reflejo) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#111318';
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 0.06;
      // patillas
      ctx.beginPath(); ctx.moveTo(-0.74, -0.04); ctx.lineTo(-1.0, -0.12); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0.74, -0.04); ctx.lineTo(1.0, -0.12); ctx.stroke();
      // lentes
      for (const cx of [-0.5, 0.5]) {
        redondeado(ctx, cx - 0.29, -0.21, 0.58, 0.42, 0.16);
        ctx.fillStyle = lentes;
        ctx.fill();
        ctx.lineWidth = 0.05;
        ctx.strokeStyle = '#0a0b0e';
        ctx.stroke();
        if (reflejo) {
          ctx.fillStyle = 'rgba(255,255,255,.28)';
          ctx.beginPath();
          ctx.moveTo(cx - 0.2, 0.08);
          ctx.lineTo(cx + 0.02, -0.16);
          ctx.lineTo(cx + 0.14, -0.16);
          ctx.lineTo(cx - 0.08, 0.08);
          ctx.closePath();
          ctx.fill();
        }
      }
      // puente
      ctx.strokeStyle = '#0a0b0e';
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      ctx.moveTo(-0.2, -0.02);
      ctx.quadraticCurveTo(0, -0.12, 0.2, -0.02);
      ctx.stroke();
    });
  }

  function pintaSombrero(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#6b4a2f';
      elipse(ctx, 0, -0.72, 1.25, 0.19);
      ctx.fill();
      ctx.fillStyle = '#7d5738';
      redondeado(ctx, -0.55, -1.5, 1.1, 0.8, 0.2);
      ctx.fill();
      ctx.fillStyle = '#3f2a1a';
      redondeado(ctx, -0.56, -0.9, 1.12, 0.18, 0.06);
      ctx.fill();
    });
  }

  function pintaCorona(ctx, cara) {
    conMarco(ctx, cara, () => {
      const base = -0.66;
      const alto = 0.6;
      ctx.beginPath();
      ctx.moveTo(-0.8, base);
      ctx.lineTo(-0.8, base - alto);
      ctx.lineTo(-0.5, base - alto * 0.45);
      ctx.lineTo(-0.28, base - alto * 1.15);
      ctx.lineTo(0, base - alto * 0.5);
      ctx.lineTo(0.28, base - alto * 1.15);
      ctx.lineTo(0.5, base - alto * 0.45);
      ctx.lineTo(0.8, base - alto);
      ctx.lineTo(0.8, base);
      ctx.closePath();
      ctx.fillStyle = '#e8b84b';
      ctx.fill();
      ctx.strokeStyle = '#b98c26';
      ctx.lineWidth = 0.04;
      ctx.stroke();
      ctx.fillStyle = '#d43f5a';
      for (const x of [-0.5, 0, 0.5]) {
        elipse(ctx, x, base - 0.16, 0.08, 0.08);
        ctx.fill();
      }
    });
  }

  function pintaGato(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#3b3b44';
      for (const signo of [-1, 1]) {
        triangulo(ctx, { x: signo * 0.28, y: -0.6 }, { x: signo * 0.7, y: -0.95 }, { x: signo * 0.68, y: -0.22 });
        ctx.fill();
        ctx.fillStyle = '#f0a6b5';
        triangulo(ctx, { x: signo * 0.38, y: -0.56 }, { x: signo * 0.63, y: -0.82 }, { x: signo * 0.62, y: -0.34 });
        ctx.fill();
        ctx.fillStyle = '#3b3b44';
      }
      // bigotes
      ctx.strokeStyle = 'rgba(20,20,24,.85)';
      ctx.lineWidth = 0.035;
      for (const signo of [-1, 1]) {
        for (let i = 0; i < 3; i += 1) {
          const y = cara.narizLocal.y + 0.02 + i * 0.1;
          ctx.beginPath();
          ctx.moveTo(signo * 0.12, y);
          ctx.lineTo(signo * 0.85, y - 0.06 + i * 0.06);
          ctx.stroke();
        }
      }
      // nariz de gato
      ctx.fillStyle = '#e8788f';
      triangulo(ctx, { x: -0.09, y: cara.narizLocal.y - 0.04 }, { x: 0.09, y: cara.narizLocal.y - 0.04 }, { x: 0, y: cara.narizLocal.y + 0.09 });
      ctx.fill();
    });
  }

  function pintaPerro(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#8a6a4a';
      for (const signo of [-1, 1]) {
        ctx.save();
        ctx.translate(signo * 0.92, -0.12);
        ctx.rotate(signo * 0.28);
        elipse(ctx, 0, 0, 0.2, 0.5);
        ctx.fill();
        ctx.restore();
      }
      // hocico y nariz
      ctx.fillStyle = '#e8d7c3';
      elipse(ctx, 0, cara.bocaLocal.y - 0.28, 0.3, 0.22);
      ctx.fill();
      ctx.fillStyle = '#241a12';
      elipse(ctx, 0, cara.narizLocal.y + 0.02, 0.12, 0.09);
      ctx.fill();
      ctx.strokeStyle = '#241a12';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(0, cara.narizLocal.y + 0.1);
      ctx.lineTo(0, cara.bocaLocal.y - 0.12);
      ctx.stroke();
    });
  }

  function pintaBigote(ctx, cara) {
    conMarco(ctx, cara, () => {
      const y = cara.bocaLocal.y - 0.16;
      ctx.fillStyle = '#3a2a20';
      for (const signo of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.quadraticCurveTo(signo * 0.35, y - 0.18, signo * 0.62, y - 0.02);
        ctx.quadraticCurveTo(signo * 0.36, y + 0.16, 0, y + 0.1);
        ctx.closePath();
        ctx.fill();
      }
    });
  }

  function pintaCalavera(ctx, cara) {
    conMarco(ctx, cara, () => {
      const e = caraElipse(cara);
      ctx.fillStyle = 'rgba(238,243,247,.95)';
      elipse(ctx, 0, e.cy, e.rx, e.ry);
      ctx.fill();
      // cuencas
      ctx.fillStyle = '#1b1f26';
      for (const cx of [-0.5, 0.5]) {
        elipse(ctx, cx, -0.02, 0.24, 0.26);
        ctx.fill();
      }
      // nariz
      triangulo(ctx, { x: -0.1, y: cara.narizLocal.y - 0.02 }, { x: 0.1, y: cara.narizLocal.y - 0.02 }, { x: 0, y: cara.narizLocal.y + 0.2 });
      ctx.fill();
      // dientes
      ctx.fillStyle = '#f7fafc';
      redondeado(ctx, -0.34, cara.bocaLocal.y - 0.12, 0.68, 0.3, 0.06);
      ctx.fill();
      ctx.strokeStyle = '#8d99a6';
      ctx.lineWidth = 0.02;
      for (let i = -2; i <= 2; i += 1) {
        ctx.beginPath();
        ctx.moveTo(i * 0.13, cara.bocaLocal.y - 0.12);
        ctx.lineTo(i * 0.13, cara.bocaLocal.y + 0.18);
        ctx.stroke();
      }
    });
  }

  function pintaZombi(ctx, cara) {
    conMarco(ctx, cara, () => {
      const e = caraElipse(cara);
      ctx.fillStyle = 'rgba(96,148,72,.45)';
      elipse(ctx, 0, e.cy, e.rx, e.ry);
      ctx.fill();
      // ojeras y ojos rojos
      for (const cx of [-0.5, 0.5]) {
        ctx.fillStyle = 'rgba(28,38,24,.75)';
        elipse(ctx, cx, 0.04, 0.27, 0.24);
        ctx.fill();
        ctx.fillStyle = '#e03a2f';
        elipse(ctx, cx, -0.02, 0.1, 0.1);
        ctx.fill();
        ctx.fillStyle = '#1a0a08';
        elipse(ctx, cx, -0.02, 0.04, 0.04);
        ctx.fill();
      }
      // costurones
      ctx.strokeStyle = 'rgba(40,30,26,.85)';
      ctx.lineWidth = 0.035;
      for (const signo of [-1, 1]) {
        for (let i = 0; i < 3; i += 1) {
          const x = signo * (0.72 + i * 0.11);
          const y = 0.45 + i * 0.12;
          ctx.beginPath();
          ctx.moveTo(x, y - 0.1);
          ctx.lineTo(x, y + 0.1);
          ctx.stroke();
        }
      }
      // boca cosida
      ctx.strokeStyle = 'rgba(52,20,20,.9)';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.moveTo(-0.34, cara.bocaLocal.y);
      ctx.lineTo(0.34, cara.bocaLocal.y);
      ctx.stroke();
      ctx.lineWidth = 0.025;
      for (let i = -2; i <= 2; i += 1) {
        ctx.beginPath();
        ctx.moveTo(i * 0.14, cara.bocaLocal.y - 0.1);
        ctx.lineTo(i * 0.14, cara.bocaLocal.y + 0.1);
        ctx.stroke();
      }
    });
  }

  function pintaPajaro(ctx, cara) {
    conMarco(ctx, cara, () => {
      // pico
      ctx.fillStyle = '#f2a03d';
      triangulo(ctx, { x: -0.13, y: cara.narizLocal.y - 0.14 }, { x: 0.13, y: cara.narizLocal.y - 0.14 }, { x: 0, y: cara.narizLocal.y + 0.26 });
      ctx.fill();
      ctx.fillStyle = '#d9822b';
      triangulo(ctx, { x: -0.09, y: cara.narizLocal.y + 0.1 }, { x: 0.09, y: cara.narizLocal.y + 0.1 }, { x: 0, y: cara.narizLocal.y + 0.28 });
      ctx.fill();
      // plumero
      ctx.fillStyle = '#f2c94c';
      for (let i = -1; i <= 1; i += 1) {
        ctx.save();
        ctx.translate(i * 0.3, -0.95);
        ctx.rotate(i * 0.4);
        elipse(ctx, 0, -0.12, 0.09, 0.34);
        ctx.fill();
        ctx.restore();
      }
      // plumón bajo el pico
      ctx.fillStyle = 'rgba(242,201,76,.9)';
      elipse(ctx, 0, cara.bocaLocal.y - 0.35, 0.34, 0.14);
      ctx.fill();
    });
  }

  function pintaPirata(ctx, cara) {
    conMarco(ctx, cara, () => {
      // pañuelo
      ctx.fillStyle = '#c0392b';
      redondeado(ctx, -1.0, -1.0, 2.0, 0.34, 0.1);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      for (let i = -2; i <= 2; i += 1) {
        elipse(ctx, i * 0.38, -0.84, 0.05, 0.05);
        ctx.fill();
      }
      // parche
      ctx.strokeStyle = '#1a1a1a';
      ctx.lineWidth = 0.045;
      ctx.beginPath();
      ctx.moveTo(-0.95, -0.55);
      ctx.lineTo(0.3, 0.3);
      ctx.stroke();
      ctx.fillStyle = '#1a1a1a';
      redondeado(ctx, -0.78, -0.26, 0.56, 0.46, 0.1);
      ctx.fill();
    });
  }

  function pintaPayaso(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      for (const signo of [-1, 1]) {
        elipse(ctx, signo * 0.72, 0.5, 0.24, 0.18);
        ctx.fill();
      }
      ctx.fillStyle = '#e74c3c';
      elipse(ctx, 0, cara.narizLocal.y + 0.04, 0.17, 0.17);
      ctx.fill();
      // sonrisa pintada
      ctx.strokeStyle = '#c0392b';
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.arc(0, cara.bocaLocal.y - 0.25, 0.55, 0.35 * Math.PI, 0.65 * Math.PI);
      ctx.stroke();
    });
  }

  function pintaDiablo(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#a3242a';
      for (const signo of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(signo * 0.42, -0.62);
        ctx.quadraticCurveTo(signo * 0.72, -1.3, signo * 0.5, -1.5);
        ctx.quadraticCurveTo(signo * 0.95, -1.32, signo * 0.78, -0.52);
        ctx.closePath();
        ctx.fill();
      }
    });
  }

  function pintaVikingo(ctx, cara) {
    conMarco(ctx, cara, () => {
      // casco
      ctx.fillStyle = '#8d99ae';
      ctx.beginPath();
      ctx.arc(0, -0.42, 0.95, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#6b7688';
      redondeado(ctx, -0.98, -0.5, 1.96, 0.18, 0.05);
      ctx.fill();
      // cuernos
      ctx.fillStyle = '#efe3c8';
      for (const signo of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(signo * 0.86, -0.62);
        ctx.quadraticCurveTo(signo * 1.35, -1.15, signo * 1.12, -1.55);
        ctx.quadraticCurveTo(signo * 1.3, -1.0, signo * 0.98, -0.45);
        ctx.closePath();
        ctx.fill();
      }
      // remache
      ctx.fillStyle = '#c9ced8';
      elipse(ctx, 0, -0.95, 0.09, 0.09);
      ctx.fill();
    });
  }

  // ── Más sombreros ────────────────────────────────────────────────────────
  function pintaCopa(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#1c1f26';
      elipse(ctx, 0, -0.66, 1.08, 0.15);
      ctx.fill();
      redondeado(ctx, -0.58, -1.72, 1.16, 1.1, 0.08);
      ctx.fill();
      ctx.fillStyle = '#8b1e3f';
      redondeado(ctx, -0.59, -0.84, 1.18, 0.18, 0.04);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.18)';
      redondeado(ctx, -0.46, -1.62, 0.16, 0.9, 0.06);
      ctx.fill();
    });
  }

  function pintaVaquero(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#b98c5a';
      elipse(ctx, 0, -0.6, 1.38, 0.2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-0.62, -0.58);
      ctx.quadraticCurveTo(-0.5, -1.38, 0, -1.38);
      ctx.quadraticCurveTo(0.5, -1.38, 0.62, -0.58);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8a6338';
      redondeado(ctx, -0.63, -0.82, 1.26, 0.18, 0.05);
      ctx.fill();
    });
  }

  function pintaFiesta(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#e05a8a';
      triangulo(ctx, { x: -0.52, y: -0.58 }, { x: 0.52, y: -0.58 }, { x: 0, y: -1.85 });
      ctx.fill();
      ctx.fillStyle = '#ffd166';
      for (let i = 0; i < 4; i += 1) {
        const t = (i + 1) / 5;
        circulo(ctx, 0, -0.58 - t * 1.1, 0.07);
      }
      ctx.fillStyle = '#7bdff2';
      circulo(ctx, 0, -1.88, 0.13);
    });
  }

  function pintaGorra(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#2f6fd0';
      ctx.beginPath();
      ctx.arc(0, -0.55, 0.78, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#245ba8';
      ctx.beginPath();
      ctx.moveTo(-0.7, -0.52);
      ctx.quadraticCurveTo(0.25, -0.28, 1.08, -0.5);
      ctx.lineTo(1.08, -0.38);
      ctx.quadraticCurveTo(0.2, -0.12, -0.7, -0.38);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d8e6ff';
      circulo(ctx, 0, -1.3, 0.07);
    });
  }

  function pintaChef(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#f4f6f8';
      for (const cx of [-0.44, 0, 0.44]) circulo(ctx, cx, -1.05, 0.4);
      redondeado(ctx, -0.58, -0.72, 1.16, 0.34, 0.06);
      ctx.fill();
      ctx.fillStyle = 'rgba(160,175,190,.35)';
      redondeado(ctx, -0.58, -0.46, 1.16, 0.08, 0.03);
      ctx.fill();
    });
  }

  function pintaHalo(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.strokeStyle = '#ffe27a';
      ctx.lineWidth = 0.14;
      elipse(ctx, 0, -1.22, 0.62, 0.17);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.65)';
      ctx.lineWidth = 0.04;
      elipse(ctx, 0, -1.22, 0.5, 0.12);
      ctx.stroke();
    });
  }

  function pintaUnicornio(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#f2b8d0';
      for (const signo of [-1, 1]) {
        triangulo(ctx, { x: signo * 0.5, y: -0.62 }, { x: signo * 0.86, y: -1.22 }, { x: signo * 0.24, y: -0.95 });
        ctx.fill();
      }
      ctx.fillStyle = '#ffd166';
      triangulo(ctx, { x: -0.16, y: -0.7 }, { x: 0.16, y: -0.7 }, { x: 0, y: -1.9 });
      ctx.fill();
      ctx.strokeStyle = '#e8a93a';
      ctx.lineWidth = 0.05;
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.moveTo(-0.12 + i * 0.04, -0.9 - i * 0.28);
        ctx.lineTo(0.12 - i * 0.04, -1.0 - i * 0.28);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      circulo(ctx, 0, -1.95, 0.06);
    });
  }

  function pintaAntenas(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.strokeStyle = '#6ee7b7';
      ctx.lineWidth = 0.08;
      for (const signo of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(signo * 0.3, -0.66);
        ctx.quadraticCurveTo(signo * 0.72, -1.3, signo * 0.56, -1.72);
        ctx.stroke();
        circulo(ctx, signo * 0.56, -1.78, 0.13);
      }
    });
  }

  function pintaFlores(ctx, cara) {
    conMarco(ctx, cara, () => {
      const colores = ['#ff8fb1', '#ffd166', '#c2a4ff', '#7bdff2', '#ff9f68'];
      const posiciones = [[-0.86, -0.68], [-0.45, -0.98], [0, -1.08], [0.45, -0.98], [0.86, -0.68]];
      posiciones.forEach(([x, y], i) => {
        ctx.fillStyle = colores[i % colores.length];
        for (let p = 0; p < 5; p += 1) {
          const ang = (Math.PI * 2 * p) / 5;
          circulo(ctx, x + Math.cos(ang) * 0.12, y + Math.sin(ang) * 0.12, 0.09);
        }
        ctx.fillStyle = '#ffe27a';
        circulo(ctx, x, y, 0.07);
      });
    });
  }

  // ── Más caretas ──────────────────────────────────────────────────────────
  function siluetaCorazon(ctx, x, y, r) {
    ctx.beginPath();
    ctx.moveTo(x, y + r);
    ctx.quadraticCurveTo(x - r * 1.3, y - r * 0.1, x - r * 0.5, y - r * 0.6);
    ctx.quadraticCurveTo(x, y - r * 0.9, x, y - r * 0.35);
    ctx.quadraticCurveTo(x, y - r * 0.9, x + r * 0.5, y - r * 0.6);
    ctx.quadraticCurveTo(x + r * 1.3, y - r * 0.1, x, y + r);
    ctx.closePath();
  }

  function siluetaEstrella(ctx, x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const ang = (Math.PI / 5) * i - Math.PI / 2;
      const radio = i % 2 ? r * 0.45 : r;
      const px = x + Math.cos(ang) * radio;
      const py = y + Math.sin(ang) * radio;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function pintaTigre(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.strokeStyle = '#2b1a10';
      ctx.lineWidth = 0.06;
      for (const signo of [-1, 1]) {
        for (let i = 0; i < 3; i += 1) {
          ctx.beginPath();
          ctx.moveTo(signo * (0.55 + i * 0.12), 0.2 + i * 0.14);
          ctx.lineTo(signo * (0.82 + i * 0.12), 0.1 + i * 0.14);
          ctx.stroke();
        }
      }
      ctx.fillStyle = 'rgba(255,248,238,.9)';
      elipse(ctx, 0, cara.bocaLocal.y - 0.18, 0.3, 0.22);
      ctx.fill();
      ctx.fillStyle = '#2b1a10';
      triangulo(ctx, { x: -0.12, y: cara.narizLocal.y - 0.06 }, { x: 0.12, y: cara.narizLocal.y - 0.06 }, { x: 0, y: cara.narizLocal.y + 0.12 });
      ctx.fill();
      ctx.strokeStyle = '#2b1a10';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(0, cara.narizLocal.y + 0.1);
      ctx.lineTo(0, cara.bocaLocal.y - 0.12);
      ctx.stroke();
    });
  }

  function pintaRobot(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = 'rgba(120,150,180,.9)';
      redondeado(ctx, -0.98, -0.34, 1.96, 0.64, 0.18);
      ctx.fill();
      ctx.fillStyle = '#0f2437';
      redondeado(ctx, -0.82, -0.24, 1.64, 0.44, 0.12);
      ctx.fill();
      ctx.fillStyle = '#6ee7ff';
      for (const cx of [-0.5, 0.5]) circulo(ctx, cx, -0.02, 0.11);
      ctx.strokeStyle = 'rgba(110,231,255,.7)';
      ctx.lineWidth = 0.03;
      for (const y of [-0.14, 0.08]) {
        ctx.beginPath();
        ctx.moveTo(-0.75, y);
        ctx.lineTo(0.75, y);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(120,150,180,.9)';
      redondeado(ctx, -0.38, cara.bocaLocal.y - 0.08, 0.76, 0.26, 0.06);
      ctx.fill();
      ctx.strokeStyle = '#0f2437';
      ctx.lineWidth = 0.025;
      for (let i = -1; i <= 1; i += 1) {
        ctx.beginPath();
        ctx.moveTo(i * 0.18, cara.bocaLocal.y - 0.08);
        ctx.lineTo(i * 0.18, cara.bocaLocal.y + 0.18);
        ctx.stroke();
      }
    });
  }

  function pintaVampiro(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#1b1116';
      ctx.beginPath();
      ctx.arc(0, -0.55, 0.98, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-0.25, -0.56);
      ctx.lineTo(0, -0.95);
      ctx.lineTo(0.25, -0.56);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      for (const signo of [-1, 1]) {
        triangulo(ctx, { x: signo * 0.1, y: cara.bocaLocal.y - 0.04 }, { x: signo * 0.22, y: cara.bocaLocal.y - 0.04 }, { x: signo * 0.16, y: cara.bocaLocal.y + 0.2 });
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(122,31,43,.9)';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.moveTo(-0.28, cara.bocaLocal.y - 0.06);
      ctx.quadraticCurveTo(0, cara.bocaLocal.y + 0.08, 0.28, cara.bocaLocal.y - 0.06);
      ctx.stroke();
    });
  }

  function pintaCorazon(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#ff4d6d';
      for (const cx of [-0.5, 0.5]) {
        siluetaCorazon(ctx, cx, 0, 0.28);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.55)';
        circulo(ctx, cx - 0.1, -0.08, 0.05);
        ctx.fillStyle = '#ff4d6d';
      }
    });
  }

  function pintaEstrellas(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#ffd166';
      for (const cx of [-0.5, 0.5]) {
        siluetaEstrella(ctx, cx, 0, 0.3);
        ctx.fill();
        ctx.fillStyle = '#fff3b0';
        circulo(ctx, cx, 0, 0.07);
        ctx.fillStyle = '#ffd166';
      }
    });
  }

  function pintaRubor(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = 'rgba(255,120,140,.42)';
      for (const signo of [-1, 1]) {
        elipse(ctx, signo * 0.64, 0.42, 0.24, 0.15);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(230,80,105,.55)';
      ctx.lineWidth = 0.03;
      for (const signo of [-1, 1]) {
        for (let i = 0; i < 3; i += 1) {
          ctx.beginPath();
          ctx.moveTo(signo * 0.56 + i * 0.06, 0.34 + i * 0.06);
          ctx.lineTo(signo * 0.72 + i * 0.06, 0.34 + i * 0.06);
          ctx.stroke();
        }
      }
    });
  }

  function pintaLengua(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#ff6b81';
      redondeado(ctx, -0.2, cara.bocaLocal.y - 0.02, 0.4, 0.46, 0.18);
      ctx.fill();
      ctx.strokeStyle = '#c9184a';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.moveTo(0, cara.bocaLocal.y + 0.05);
      ctx.lineTo(0, cara.bocaLocal.y + 0.32);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(201,24,74,.5)';
      ctx.beginPath();
      ctx.moveTo(-0.1, cara.bocaLocal.y + 0.08);
      ctx.lineTo(0.1, cara.bocaLocal.y + 0.08);
      ctx.stroke();
    });
  }

  function pintaBeso(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.moveTo(-0.34, cara.bocaLocal.y - 0.02);
      ctx.quadraticCurveTo(-0.16, cara.bocaLocal.y - 0.2, 0, cara.bocaLocal.y - 0.05);
      ctx.quadraticCurveTo(0.16, cara.bocaLocal.y - 0.2, 0.34, cara.bocaLocal.y - 0.02);
      ctx.quadraticCurveTo(0.18, cara.bocaLocal.y + 0.22, 0, cara.bocaLocal.y + 0.24);
      ctx.quadraticCurveTo(-0.18, cara.bocaLocal.y + 0.22, -0.34, cara.bocaLocal.y - 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,20,35,.65)';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.moveTo(-0.3, cara.bocaLocal.y - 0.01);
      ctx.quadraticCurveTo(0, cara.bocaLocal.y + 0.05, 0.3, cara.bocaLocal.y - 0.01);
      ctx.stroke();
    });
  }

  function pintaEscarcha(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = 'rgba(160,220,255,.22)';
      elipse(ctx, 0, 0.3, 1.05, 1.2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(235,250,255,.9)';
      ctx.lineWidth = 0.035;
      const copos = [[-0.75, -0.35], [-0.5, 0.55], [0.65, -0.45], [0.8, 0.35], [0.1, -0.85]];
      for (const [x, y] of copos) {
        for (let i = 0; i < 3; i += 1) {
          const ang = (Math.PI / 3) * i;
          ctx.beginPath();
          ctx.moveTo(x - Math.cos(ang) * 0.11, y - Math.sin(ang) * 0.11);
          ctx.lineTo(x + Math.cos(ang) * 0.11, y + Math.sin(ang) * 0.11);
          ctx.stroke();
        }
      }
    });
  }

  function pintaConejo(ctx, cara) {
    conMarco(ctx, cara, () => {
      for (const signo of [-1, 1]) {
        ctx.save();
        ctx.translate(signo * 0.38, -1.3);
        ctx.rotate(signo * 0.1);
        ctx.fillStyle = '#f7f4f2';
        elipse(ctx, 0, 0, 0.2, 0.6);
        ctx.fill();
        ctx.fillStyle = '#f0b3c2';
        elipse(ctx, 0, 0.06, 0.1, 0.4);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#e8788f';
      elipse(ctx, 0, cara.narizLocal.y, 0.09, 0.07);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      redondeado(ctx, -0.12, cara.bocaLocal.y - 0.02, 0.1, 0.22, 0.02);
      ctx.fill();
      redondeado(ctx, 0.02, cara.bocaLocal.y - 0.02, 0.1, 0.22, 0.02);
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,45,40,.6)';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.moveTo(-0.13, cara.bocaLocal.y);
      ctx.lineTo(0.13, cara.bocaLocal.y);
      ctx.stroke();
    });
  }

  function pintaCerdo(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#f2a6b3';
      for (const signo of [-1, 1]) {
        triangulo(ctx, { x: signo * 0.4, y: -0.66 }, { x: signo * 0.86, y: -0.96 }, { x: signo * 0.8, y: -0.38 });
        ctx.fill();
      }
      elipse(ctx, 0, cara.narizLocal.y + 0.06, 0.32, 0.23);
      ctx.fill();
      ctx.fillStyle = '#c9768a';
      for (const signo of [-1, 1]) {
        elipse(ctx, signo * 0.11, cara.narizLocal.y + 0.06, 0.05, 0.08);
        ctx.fill();
      }
    });
  }

  function pintaVaca(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#e8dcc3';
      for (const signo of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(signo * 0.42, -0.7);
        ctx.quadraticCurveTo(signo * 0.72, -1.12, signo * 0.55, -1.35);
        ctx.quadraticCurveTo(signo * 0.82, -1, signo * 0.6, -0.56);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(40,40,45,.85)';
      elipse(ctx, -0.95, 0.75, 0.22, 0.16);
      ctx.fill();
      elipse(ctx, 0.95, 0.6, 0.17, 0.22);
      ctx.fill();
      elipse(ctx, 0.1, -0.62, 0.13, 0.09);
      ctx.fill();
      ctx.fillStyle = '#f3d6c8';
      elipse(ctx, 0, cara.bocaLocal.y - 0.16, 0.32, 0.21);
      ctx.fill();
      ctx.fillStyle = '#8a6a5c';
      for (const signo of [-1, 1]) {
        elipse(ctx, signo * 0.12, cara.bocaLocal.y - 0.16, 0.05, 0.07);
        ctx.fill();
      }
    });
  }

  function pintaLeon(ctx, cara) {
    conMarco(ctx, cara, () => {
      const e = caraElipse(cara);
      ctx.fillStyle = '#c9762f';
      for (let i = 0; i < 22; i += 1) {
        const ang = (i / 22) * Math.PI * 2;
        circulo(ctx, Math.cos(ang) * e.rx * 1.22, e.cy + Math.sin(ang) * e.ry * 1.12, 0.19);
      }
      ctx.fillStyle = 'rgba(224,161,92,.35)';
      elipse(ctx, 0, e.cy, e.rx * 0.95, e.ry * 0.95);
      ctx.fill();
      ctx.fillStyle = '#f0d0a8';
      elipse(ctx, 0, cara.bocaLocal.y - 0.2, 0.34, 0.23);
      ctx.fill();
      ctx.fillStyle = '#5a3520';
      triangulo(ctx, { x: -0.13, y: cara.narizLocal.y - 0.06 }, { x: 0.13, y: cara.narizLocal.y - 0.06 }, { x: 0, y: cara.narizLocal.y + 0.1 });
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,45,25,.8)';
      ctx.lineWidth = 0.03;
      for (const signo of [-1, 1]) {
        for (let i = 0; i < 3; i += 1) {
          ctx.beginPath();
          ctx.moveTo(signo * 0.14, cara.narizLocal.y + 0.02 + i * 0.06);
          ctx.lineTo(signo * 0.7, cara.narizLocal.y - 0.02 + i * 0.12);
          ctx.stroke();
        }
      }
    });
  }

  function pintaRana(ctx, cara) {
    conMarco(ctx, cara, () => {
      ctx.fillStyle = '#6aa84f';
      elipse(ctx, 0, 0.5, 1.02, 0.8);
      ctx.fill();
      for (const signo of [-1, 1]) {
        circulo(ctx, signo * 0.5, -0.52, 0.28);
        ctx.fill();
        ctx.fillStyle = '#f7f7f2';
        circulo(ctx, signo * 0.5, -0.53, 0.2);
        ctx.fill();
        ctx.fillStyle = '#1c1c1c';
        elipse(ctx, signo * 0.5, -0.53, 0.08, 0.1);
        ctx.fill();
        ctx.fillStyle = '#6aa84f';
      }
      ctx.strokeStyle = '#2f4a22';
      ctx.lineWidth = 0.055;
      ctx.beginPath();
      ctx.arc(0, cara.bocaLocal.y - 0.3, 0.46, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
    });
  }

  function pintaAlien(ctx, cara) {
    conMarco(ctx, cara, () => {
      const e = caraElipse(cara);
      ctx.fillStyle = 'rgba(126,217,87,.5)';
      elipse(ctx, 0, e.cy, e.rx, e.ry);
      ctx.fill();
      ctx.fillStyle = '#101010';
      for (const signo of [-1, 1]) {
        ctx.save();
        ctx.translate(signo * 0.55, -0.05);
        ctx.rotate(signo * 0.42);
        elipse(ctx, 0, 0, 0.15, 0.32);
        ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = '#4f8f34';
      ctx.lineWidth = 0.045;
      for (const signo of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(signo * 0.28, -0.85);
        ctx.quadraticCurveTo(signo * 0.5, -1.35, signo * 0.34, -1.5);
        ctx.stroke();
        ctx.fillStyle = '#9ef07a';
        circulo(ctx, signo * 0.34, -1.53, 0.08);
        ctx.fill();
      }
      ctx.strokeStyle = '#2b4a1c';
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.moveTo(-0.18, cara.bocaLocal.y);
      ctx.lineTo(0.18, cara.bocaLocal.y);
      ctx.stroke();
    });
  }

  function pintaBruja(ctx, cara) {
    conMarco(ctx, cara, () => {
      const e = caraElipse(cara);
      ctx.fillStyle = 'rgba(126,168,96,.35)';
      elipse(ctx, 0, e.cy, e.rx, e.ry);
      ctx.fill();
      ctx.fillStyle = '#3a2456';
      elipse(ctx, 0, -0.66, 1.3, 0.18);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-0.7, -0.7);
      ctx.quadraticCurveTo(-0.2, -1.68, 0.4, -1.98);
      ctx.quadraticCurveTo(0.1, -1.48, 0.7, -0.7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e8b84b';
      redondeado(ctx, -0.6, -0.92, 1.2, 0.14, 0.04);
      ctx.fill();
      ctx.fillStyle = '#5f7a48';
      circulo(ctx, 0.16, cara.narizLocal.y + 0.02, 0.05);
    });
  }

  const DIBUJOS = {
    gafas: (ctx, cara) => pintaGafas(ctx, cara, '#1b1d22', true),
    gafas3d: (ctx, cara) => {
      pintaGafas(ctx, cara, '#3a7bd5', false);
      conMarco(ctx, cara, () => {
        ctx.fillStyle = 'rgba(220,60,60,.85)';
        redondeado(ctx, -0.79, -0.21, 0.58, 0.42, 0.16);
        ctx.fill();
      });
    },
    sombrero: pintaSombrero,
    copa: pintaCopa,
    corona: pintaCorona,
    vaquero: pintaVaquero,
    fiesta: pintaFiesta,
    gorra: pintaGorra,
    chef: pintaChef,
    gato: pintaGato,
    perro: pintaPerro,
    bigote: pintaBigote,
    calavera: pintaCalavera,
    zombi: pintaZombi,
    pajaro: pintaPajaro,
    pirata: pintaPirata,
    payaso: pintaPayaso,
    diablo: pintaDiablo,
    vikingo: pintaVikingo,
    halo: pintaHalo,
    unicornio: pintaUnicornio,
    antenas: pintaAntenas,
    flores: pintaFlores,
    tigre: pintaTigre,
    robot: pintaRobot,
    vampiro: pintaVampiro,
    corazon: pintaCorazon,
    estrellas: pintaEstrellas,
    rubor: pintaRubor,
    lengua: pintaLengua,
    beso: pintaBeso,
    escarcha: pintaEscarcha,
    conejo: pintaConejo,
    cerdo: pintaCerdo,
    vaca: pintaVaca,
    leon: pintaLeon,
    rana: pintaRana,
    alien: pintaAlien,
    bruja: pintaBruja,
  };

  // Dibuja el disfraz sobre el fotograma ya pintado.
  function pintaDisfraz(ctx, id, cara) {
    const dibujo = DIBUJOS[id];
    if (!dibujo || !cara) return false;
    dibujo(ctx, cara);
    return true;
  }

  // Miniatura del selector: una cara sencilla con el disfraz puesto.
  function pintaMuestra(ctx, id, tamano = 112) {
    const cara = puntosSinteticos({ x: tamano / 2, y: tamano * 0.46 }, tamano * 0.27);
    ctx.save();
    ctx.fillStyle = '#f0d3b8';
    ctx.beginPath();
    ctx.arc(tamano / 2, tamano * 0.52, tamano * 0.33, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3c2f2a';
    for (const signo of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cara.centroOjos.x + signo * cara.distanciaOjos / 2, cara.centroOjos.y, tamano * 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
    if (id !== 'ninguno') pintaDisfraz(ctx, id, cara);
    ctx.restore();
  }

  const porCategoria = (categoria) => CATALOGO.filter((d) => d.categoria === categoria);

  return {
    CATALOGO,
    porId,
    porCategoria,
    puntosCara,
    puntosSinteticos,
    pintaDisfraz,
    pintaMuestra,
  };
});
