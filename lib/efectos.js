// Efectos de vídeo para las videollamadas: fondos y filtros aplicados al
// fotograma que sale hacia el otro lado.
//
// La cámara se redibuja en un lienzo y lo que se envía es el lienzo
// (canvas.captureStream), no la cámara. Así el otro lado ve el efecto sin
// enterarse de nada y la llamada sigue siendo P2P y cifrada.
//
// Los fondos necesitan saber qué píxeles son persona: eso lo resuelve
// MediaPipe Selfie Segmentation, que se carga solo cuando hace falta. Los
// filtros de color no dependen de él y funcionan siempre.
(function () {
  'use strict';

  const ANCHO = 640;
  const ALTO = 360;
  // Lado largo del lienzo: 720 da más nitidez que 640 sin disparar el gasto
  // de batería en un teléfono.
  const LADO_MAX = 720;
  const FPS = 24;
  const CADA_MASCARA_MS = 90;

  const FILTROS = [
    { id: 'normal', nombre: 'Normal', css: 'none', muestra: 'linear-gradient(135deg,#7d97ae,#3a556f)' },
    { id: 'calido', nombre: 'Cálido', css: 'saturate(1.15) sepia(.18) brightness(1.05)', muestra: 'linear-gradient(135deg,#f6b26b,#c96a3c)' },
    { id: 'frio', nombre: 'Frío', css: 'saturate(1.05) hue-rotate(-14deg) brightness(1.04)', muestra: 'linear-gradient(135deg,#8fd3ff,#3f6fa8)' },
    { id: 'bw', nombre: 'B/N', css: 'grayscale(1) contrast(1.12)', muestra: 'linear-gradient(135deg,#d8d8d8,#4a4a4a)' },
    { id: 'vintage', nombre: 'Vintage', css: 'sepia(.5) contrast(1.06) saturate(.85) brightness(1.02)', muestra: 'linear-gradient(135deg,#d9b48f,#7a5c3e)' },
    { id: 'comic', nombre: 'Cómic', css: 'saturate(1.9) contrast(1.4)', muestra: 'linear-gradient(135deg,#ffd166,#ef476f)' },
    { id: 'suave', nombre: 'Suave', css: 'brightness(1.08) saturate(1.06) blur(.6px)', muestra: 'linear-gradient(135deg,#ffd9e8,#c2a4ff)' },
    { id: 'noche', nombre: 'Noche', css: 'brightness(.82) contrast(1.18) hue-rotate(8deg)', muestra: 'linear-gradient(135deg,#2b3a67,#101a33)' },
    { id: 'neon', nombre: 'Neón', css: 'saturate(1.8) contrast(1.25) hue-rotate(300deg) brightness(1.08)', muestra: 'linear-gradient(135deg,#00f5d4,#9b5de5)' },
    { id: 'cyber', nombre: 'Cyber', css: 'saturate(1.55) contrast(1.3) hue-rotate(180deg) brightness(1.02)', muestra: 'linear-gradient(135deg,#00d9ff,#ff00c8)' },
    { id: 'dorado', nombre: 'Dorado', css: 'sepia(.35) saturate(1.6) brightness(1.08)', muestra: 'linear-gradient(135deg,#ffe29a,#b8860b)' },
    { id: 'menta', nombre: 'Menta', css: 'hue-rotate(110deg) saturate(1.25) brightness(1.05)', muestra: 'linear-gradient(135deg,#b8f2e6,#2a9d8f)' },
    { id: 'lavanda', nombre: 'Lavanda', css: 'hue-rotate(250deg) saturate(1.3) brightness(1.04)', muestra: 'linear-gradient(135deg,#e0c3fc,#8ec5fc)' },
    { id: 'infrarrojo', nombre: 'Infrarrojo', css: 'hue-rotate(-40deg) saturate(2.1) contrast(1.2)', muestra: 'linear-gradient(135deg,#ff4d6d,#3a0ca3)' },
    { id: 'hielo', nombre: 'Hielo', css: 'hue-rotate(170deg) saturate(.8) brightness(1.14)', muestra: 'linear-gradient(135deg,#d6f6ff,#4ea8de)' },
    { id: 'sueno', nombre: 'Sueño', css: 'brightness(1.14) saturate(1.1) blur(.5px)', muestra: 'linear-gradient(135deg,#ffd6e8,#b8c0ff)' },
    { id: 'polaroid', nombre: 'Polaroid', css: 'sepia(.28) contrast(1.1) saturate(.9) brightness(1.06)', muestra: 'linear-gradient(135deg,#f8f4e3,#9a8f7a)' },
    { id: 'cine', nombre: 'Cine', css: 'contrast(1.22) saturate(.88) brightness(.96)', muestra: 'linear-gradient(135deg,#4b5563,#111827)' },
    { id: 'duotono', nombre: 'Duotono', css: 'grayscale(1) sepia(1) hue-rotate(175deg) saturate(1.6) contrast(1.1)', muestra: 'linear-gradient(135deg,#00b4d8,#023e8a)' },
    { id: 'vaporwave', nombre: 'Vaporwave', css: 'hue-rotate(300deg) saturate(1.7) contrast(1.12)', muestra: 'linear-gradient(135deg,#ff71ce,#01cdfe)' },
    { id: 'anime', nombre: 'Anime', css: 'saturate(1.55) contrast(1.16) brightness(1.08)', muestra: 'linear-gradient(135deg,#ffb3c1,#8ecae6)' },
    { id: 'retro', nombre: 'Retro', css: 'sepia(.45) contrast(1.22) saturate(1.2) brightness(1.02)', muestra: 'linear-gradient(135deg,#f4a261,#264653)' },
    { id: 'contraste', nombre: 'Contraste', css: 'contrast(1.45) saturate(1.15)', muestra: 'linear-gradient(135deg,#ffffff,#000000)' },
    { id: 'brillo', nombre: 'Brillo', css: 'brightness(1.22) saturate(1.12) contrast(.96)', muestra: 'linear-gradient(135deg,#fff3b0,#ffffff)' },
  ];

  // Efectos animados que se dibujan encima del vídeo. No necesitan detector de
  // cara ni segmentación: funcionan en cualquier móvil y se ven también en la
  // miniatura del selector.
  const AMBIENTES = [
    { id: 'ninguno', nombre: 'Ninguno' },
    { id: 'confeti', nombre: 'Confeti' },
    { id: 'corazones', nombre: 'Corazones' },
    { id: 'estrellas', nombre: 'Estrellas' },
    { id: 'nieve', nombre: 'Nieve' },
    { id: 'burbujas', nombre: 'Burbujas' },
    { id: 'destellos', nombre: 'Destellos' },
    { id: 'mariposas', nombre: 'Mariposas' },
    { id: 'lluvia', nombre: 'Lluvia' },
    { id: 'marco-neon', nombre: 'Marco neón' },
    { id: 'marco-corazon', nombre: 'Marco corazón' },
    { id: 'vhs', nombre: 'VHS' },
    { id: 'glitch', nombre: 'Glitch' },
    { id: 'arcoiris', nombre: 'Arcoíris' },
    { id: 'humo', nombre: 'Humo' },
  ];

  const ambientePorId = (id) => AMBIENTES.find((a) => a.id === id) || AMBIENTES[0];

  const FONDOS = [
    { id: 'ninguno', nombre: 'Sin fondo' },
    { id: 'desenfoque', nombre: 'Desenfocado' },
    { id: 'estudio', nombre: 'Estudio' },
    { id: 'oficina', nombre: 'Oficina' },
    { id: 'atardecer', nombre: 'Atardecer' },
    { id: 'playa', nombre: 'Playa' },
    { id: 'bosque', nombre: 'Bosque' },
    { id: 'noche', nombre: 'Noche' },
  ];

  const filtroPorId = (id) => FILTROS.find((f) => f.id === id) || FILTROS[0];

  // El lienzo tiene que conservar la proporción de la cámara. Si se fuerza
  // 16:9, una cámara vertical sale estirada y luego el CSS la recorta.
  function tamanoLienzo(vw, vh) {
    if (!vw || !vh) return { ancho: ANCHO, alto: ALTO };
    const escala = Math.min(1, LADO_MAX / Math.max(vw, vh));
    return {
      ancho: Math.max(2, Math.round(vw * escala)),
      alto: Math.max(2, Math.round(vh * escala)),
    };
  }

  function degradado(ctx, w, h, paradas) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    paradas.forEach(([pos, color]) => g.addColorStop(pos, color));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function circulo(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fondos dibujados a mano: nada de imágenes que descargar. Cada uno ocupa
  // pocas líneas y se ve igual en el lienzo pequeño de la miniatura y a tamaño
  // de llamada.
  function pintaFondo(ctx, id, video, w, h) {
    if (id === 'desenfoque') {
      if (video) {
        ctx.save();
        ctx.filter = 'blur(16px) brightness(.9) saturate(1.05)';
        ctx.drawImage(video, -w * 0.08, -h * 0.08, w * 1.16, h * 1.16);
        ctx.restore();
      } else {
        degradado(ctx, w, h, [[0, '#5c7183'], [1, '#2d3f4f']]);
      }
      return;
    }
    if (id === 'estudio') {
      degradado(ctx, w, h, [[0, '#f2f5f8'], [1, '#b9c6d2']]);
      return;
    }
    if (id === 'oficina') {
      degradado(ctx, w, h, [[0, '#e8edf2'], [1, '#9fb0c0']]);
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.fillRect(w * 0.08, h * 0.12, w * 0.34, h * 0.44);
      ctx.fillStyle = 'rgba(120,150,180,.45)';
      ctx.fillRect(w * 0.08, h * 0.34, w * 0.34, h * 0.02);
      ctx.fillRect(w * 0.24, h * 0.12, w * 0.02, h * 0.44);
      return;
    }
    if (id === 'atardecer') {
      degradado(ctx, w, h, [[0, '#3b1f5e'], [0.45, '#b8456f'], [0.75, '#f0824a'], [1, '#ffc16b']]);
      circulo(ctx, w * 0.7, h * 0.62, h * 0.12, 'rgba(255,224,150,.85)');
      return;
    }
    if (id === 'playa') {
      degradado(ctx, w, h, [[0, '#8fd0f0'], [0.55, '#d9f0f7'], [0.58, '#2f9ec4'], [1, '#1b6f92']]);
      circulo(ctx, w * 0.2, h * 0.2, h * 0.09, 'rgba(255,246,200,.9)');
      ctx.fillStyle = '#f0dfae';
      ctx.fillRect(0, h * 0.78, w, h * 0.22);
      return;
    }
    if (id === 'bosque') {
      degradado(ctx, w, h, [[0, '#0f2d1e'], [0.6, '#1d5236'], [1, '#0b1f14']]);
      ctx.fillStyle = 'rgba(10,40,25,.85)';
      for (let i = 0; i < 7; i += 1) {
        const x = (i + 0.5) * (w / 7);
        const alto = h * (0.45 + (i % 3) * 0.12);
        ctx.beginPath();
        ctx.moveTo(x, h - alto);
        ctx.lineTo(x - w * 0.06, h);
        ctx.lineTo(x + w * 0.06, h);
        ctx.closePath();
        ctx.fill();
      }
      return;
    }
    if (id === 'noche') {
      degradado(ctx, w, h, [[0, '#0a1230'], [1, '#1c2a55']]);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (let i = 0; i < 40; i += 1) {
        const x = ((i * 97) % 100) / 100 * w;
        const y = ((i * 53) % 100) / 100 * h * 0.6;
        ctx.fillRect(x, y, 1.6, 1.6);
      }
      circulo(ctx, w * 0.82, h * 0.2, h * 0.06, 'rgba(240,245,255,.9)');
      return;
    }
    ctx.clearRect(0, 0, w, h);
  }

  // Ruido determinista: las partículas se colocan igual en cada fotograma y no
  // bailan de forma caótica. El tiempo solo mueve su posición.
  function azar(indice, sal) {
    const valor = Math.sin(indice * 127.1 + sal * 311.7) * 43758.5453;
    return valor - Math.floor(valor);
  }

  function corazon(ctx, x, y, tamano, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(tamano / 20, tamano / 20);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.bezierCurveTo(-14, -6, -20, 8, 0, 19);
    ctx.bezierCurveTo(20, 8, 14, -6, 0, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function estrella(ctx, x, y, radio, color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? radio : radio * 0.44;
      const px = x + Math.cos(ang) * r;
      const py = y + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function mariposa(ctx, x, y, tamano, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    for (const signo of [-1, 1]) {
      ctx.save();
      ctx.scale(signo, 1);
      ctx.beginPath();
      ctx.ellipse(tamano * 0.34, -tamano * 0.14, tamano * 0.34, tamano * 0.46, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(tamano * 0.26, tamano * 0.36, tamano * 0.24, tamano * 0.3, 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(20,20,30,.7)';
    ctx.fillRect(-tamano * 0.04, -tamano * 0.42, tamano * 0.08, tamano * 0.8);
    ctx.restore();
  }

  // Efectos animados que se pintan encima del vídeo. No necesitan cara ni
  // segmentación, así que funcionan en cualquier móvil y en la miniatura.
  function pintaAmbiente(ctx, id, w, h, ahora) {
    if (!id || id === 'ninguno') return false;
    const t = (Number(ahora) || Date.now()) / 1000;
    ctx.save();
    switch (id) {
      case 'confeti': {
        const colores = ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#9b5de5', '#f15bb5'];
        for (let i = 0; i < 55; i += 1) {
          const x = azar(i, 1) * w;
          const y = ((azar(i, 2) * h + t * (35 + azar(i, 3) * 55)) % (h + 50)) - 25;
          const s = 2 + azar(i, 4) * 5;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(t * (1 + azar(i, 5) * 2) + i);
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = colores[i % colores.length];
          ctx.fillRect(-s / 2, -s / 4, s, s * 1.6);
          ctx.restore();
        }
        break;
      }
      case 'corazones': {
        for (let i = 0; i < 18; i += 1) {
          const x = azar(i, 1) * w + Math.sin(t * 0.8 + i) * 18;
          const y = h - ((t * (22 + azar(i, 2) * 26) + azar(i, 3) * h) % (h + 80));
          ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t * 2 + i);
          corazon(ctx, x, y, 8 + azar(i, 4) * 16, i % 3 === 0 ? '#ff8fab' : '#ff4d6d');
        }
        break;
      }
      case 'estrellas': {
        for (let i = 0; i < 30; i += 1) {
          const x = azar(i, 1) * w;
          const y = azar(i, 2) * h;
          ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 2 + i));
          estrella(ctx, x, y, 3 + azar(i, 3) * 7, i % 4 === 0 ? '#fff3b0' : '#ffffff');
        }
        break;
      }
      case 'nieve': {
        for (let i = 0; i < 55; i += 1) {
          const x = azar(i, 1) * w + Math.sin(t * 0.6 + i) * 12;
          const y = ((azar(i, 2) * h + t * (18 + azar(i, 3) * 32)) % (h + 20)) - 10;
          ctx.globalAlpha = 0.45 + azar(i, 4) * 0.45;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(x, y, 1.2 + azar(i, 5) * 3, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'burbujas': {
        for (let i = 0; i < 24; i += 1) {
          const x = azar(i, 1) * w + Math.sin(t * 0.9 + i) * 14;
          const y = h - ((t * (16 + azar(i, 2) * 22) + azar(i, 3) * h) % (h + 60));
          const r = 5 + azar(i, 4) * 16;
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = '#bde0fe';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        break;
      }
      case 'destellos': {
        for (let i = 0; i < 20; i += 1) {
          const x = azar(i, 1) * w;
          const y = azar(i, 2) * h;
          const s = 4 + azar(i, 3) * 8;
          ctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(t * 2.4 + i));
          ctx.strokeStyle = '#fff7ae';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x - s, y);
          ctx.lineTo(x + s, y);
          ctx.moveTo(x, y - s);
          ctx.lineTo(x, y + s);
          ctx.stroke();
        }
        break;
      }
      case 'mariposas': {
        for (let i = 0; i < 10; i += 1) {
          const x = azar(i, 1) * w + Math.sin(t * 0.9 + i) * 30;
          const y = azar(i, 2) * h + Math.cos(t * 0.7 + i) * 24;
          ctx.globalAlpha = 0.75;
          mariposa(ctx, x, y, 12 + azar(i, 3) * 12, i % 2 ? '#ff8fab' : '#4cc9f0');
        }
        break;
      }
      case 'lluvia': {
        ctx.strokeStyle = 'rgba(180,220,255,.65)';
        ctx.lineWidth = 1.5;
        for (let i = 0; i < 60; i += 1) {
          const x = azar(i, 1) * w;
          const y = ((azar(i, 2) * h + t * (180 + azar(i, 3) * 160)) % (h + 40)) - 20;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - 4, y + 14);
          ctx.stroke();
        }
        break;
      }
      case 'marco-neon': {
        const grosor = Math.max(4, w * 0.012);
        ctx.shadowBlur = 18;
        ctx.shadowColor = '#00f5d4';
        ctx.strokeStyle = '#00f5d4';
        ctx.lineWidth = grosor;
        ctx.strokeRect(grosor, grosor, w - grosor * 2, h - grosor * 2);
        ctx.shadowColor = '#ff4dd2';
        ctx.strokeStyle = '#ff4dd2';
        ctx.lineWidth = Math.max(2, grosor * 0.5);
        ctx.strokeRect(grosor * 2.4, grosor * 2.4, w - grosor * 4.8, h - grosor * 4.8);
        break;
      }
      case 'marco-corazon': {
        const grosor = Math.max(4, w * 0.01);
        ctx.strokeStyle = '#ff4d6d';
        ctx.lineWidth = grosor;
        ctx.strokeRect(grosor, grosor, w - grosor * 2, h - grosor * 2);
        for (const [x, y] of [[grosor * 3, grosor * 3], [w - grosor * 3, grosor * 3], [grosor * 3, h - grosor * 3], [w - grosor * 3, h - grosor * 3]]) {
          corazon(ctx, x, y, 22, '#ff8fab');
        }
        break;
      }
      case 'vhs': {
        ctx.globalAlpha = 0.08;
        ctx.fillStyle = '#000000';
        for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 2);
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = '#ffffff';
        for (let i = 0; i < 26; i += 1) {
          ctx.fillRect(azar(i, 1) * w, azar(i, 2) * h, 8 + azar(i, 3) * 30, 1.5);
        }
        break;
      }
      case 'glitch': {
        const colores = ['#00f5d4', '#ff00c8', '#ffffff', '#ffd166'];
        const bloque = Math.floor(t * 8);
        for (let i = 0; i < 9; i += 1) {
          const y = azar(i, bloque) * h;
          const alto = 3 + azar(i, bloque + 1) * h * 0.08;
          ctx.globalAlpha = 0.2 + azar(i, bloque + 2) * 0.25;
          ctx.fillStyle = colores[i % colores.length];
          ctx.fillRect(0, y, w, alto);
        }
        break;
      }
      case 'arcoiris': {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#9b5de5'].forEach((color, i, lista) => {
          g.addColorStop(i / (lista.length - 1), color);
        });
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        break;
      }
      case 'humo': {
        for (let i = 0; i < 14; i += 1) {
          const x = azar(i, 1) * w + Math.sin(t * 0.3 + i) * w * 0.05;
          const y = h - ((t * (8 + azar(i, 2) * 10) + azar(i, 3) * h) % (h + 100));
          const r = w * (0.05 + azar(i, 4) * 0.08);
          ctx.globalAlpha = 0.06;
          ctx.fillStyle = '#e5e7eb';
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      default:
        ctx.restore();
        return false;
    }
    ctx.restore();
    return true;
  }

  const CADA_CARA_MS = 110;
  const OPCIONES_CARA = { inputSize: 320, scoreThreshold: 0.35 };

  let promesaSegmentacion = null;
  let promesaCara = null;

  // face-api trae su propio TensorFlow dentro: son ~1,9 MB entre el script y
  // los dos modelos, y solo se descargan la primera vez que alguien se pone
  // un disfraz.
  function cargaCara() {
    if (promesaCara) return promesaCara;
    promesaCara = new Promise((resolve, reject) => {
      const cargarModelos = async () => {
        if (!window.faceapi) throw new Error('el detector de cara no se cargó');
        await window.faceapi.nets.tinyFaceDetector.loadFromUri('./vendor/cara/models');
        await window.faceapi.nets.faceLandmark68Net.loadFromUri('./vendor/cara/models');
        return window.faceapi;
      };
      if (window.faceapi) { cargarModelos().then(resolve).catch(reject); return; }
      const script = document.createElement('script');
      script.src = './vendor/cara/face-api.js';
      script.onload = () => cargarModelos().then(resolve).catch(reject);
      script.onerror = () => reject(new Error('no se pudo descargar el detector de cara'));
      document.head.appendChild(script);
    });
    return promesaCara;
  }

  function cargaSegmentacion() {
    if (promesaSegmentacion) return promesaSegmentacion;
    promesaSegmentacion = new Promise((resolve, reject) => {
      if (window.SelfieSegmentation) { resolve(window.SelfieSegmentation); return; }
      const script = document.createElement('script');
      script.src = './vendor/mediapipe/selfie_segmentation.js';
      script.onload = () => {
        if (window.SelfieSegmentation) resolve(window.SelfieSegmentation);
        else reject(new Error('la segmentación no se cargó'));
      };
      script.onerror = () => reject(new Error('no se pudo descargar la segmentación'));
      document.head.appendChild(script);
    });
    return promesaSegmentacion;
  }

  function crear(video) {
    let ancho = ANCHO;
    let alto = ALTO;
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const ctx = lienzo.getContext('2d', { alpha: false });

    const persona = document.createElement('canvas');
    persona.width = ancho;
    persona.height = alto;
    const pctx = persona.getContext('2d');

    function ajustaTamano() {
      const nuevo = tamanoLienzo(video.videoWidth, video.videoHeight);
      if (nuevo.ancho === ancho && nuevo.alto === alto) return;
      ancho = nuevo.ancho;
      alto = nuevo.alto;
      lienzo.width = ancho;
      lienzo.height = alto;
      persona.width = ancho;
      persona.height = alto;
    }

    const estado = {
      filtro: 'normal',
      fondo: 'ninguno',
      ambiente: 'ninguno',
      sombrero: 'ninguno',
      careta: 'ninguna',
      mascara: null,
      cara: null,
      parado: false,
    };
    let segmentador = null;
    let detector = null;
    let opcionesCara = null;
    let ultimaCara = 0;
    let caraEnCurso = false;
    let enviando = false;
    let ultimaMascara = 0;
    let ultimoDibujo = 0;
    let raf = 0;
    let vigilante = 0;

    function dibuja() {
      if (estado.parado) return;
      ultimoDibujo = Date.now();
      if (video.readyState < 2) return;
      ajustaTamano();
      const w = ancho;
      const h = alto;
      const filtro = filtroPorId(estado.filtro).css;

      if (estado.fondo === 'ninguno') {
        ctx.filter = filtro;
        ctx.drawImage(video, 0, 0, w, h);
        ctx.filter = 'none';
        pintaCara(ctx, w, h);
        pintaAmbiente(ctx, estado.ambiente, w, h, ultimoDibujo);
        return;
      }

      pintaFondo(ctx, estado.fondo, video, w, h);

      // La persona va en un lienzo aparte para recortarla con la máscara sin
      // tocar el fondo ya pintado.
      pctx.setTransform(1, 0, 0, 1, 0, 0);
      pctx.globalCompositeOperation = 'source-over';
      pctx.filter = 'none';
      pctx.clearRect(0, 0, w, h);
      if (estado.mascara) {
        pctx.filter = 'blur(2px)';
        pctx.drawImage(estado.mascara, 0, 0, w, h);
        pctx.filter = filtro;
        pctx.globalCompositeOperation = 'source-in';
        pctx.drawImage(video, 0, 0, w, h);
        pctx.filter = 'none';
        pctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(persona, 0, 0);
      }
      pintaCara(ctx, w, h);
      pintaAmbiente(ctx, estado.ambiente, w, h, ultimoDibujo);
    }

    // Las caretas y los sombreros van encima de todo (fondo, persona y filtro
    // de color). Se dibujan por separado para poder llevar los dos a la vez.
    function pintaCara(ctx, w, h) {
      if (!estado.cara || !window.WhaTakaDisfraces) return;
      if (estado.careta !== 'ninguna') {
        window.WhaTakaDisfraces.pintaDisfraz(ctx, estado.careta, estado.cara);
      }
      if (estado.sombrero !== 'ninguno') {
        window.WhaTakaDisfraces.pintaDisfraz(ctx, estado.sombrero, estado.cara);
      }
    }

    // Los puntos vienen en píxeles de la cámara (640x480, 1280x720…) y el
    // lienzo mide otra cosa: sin esta conversión el disfraz se iría de sitio.
    function aLienzo(posiciones) {
      const sx = ancho / (video.videoWidth || ancho);
      const sy = alto / (video.videoHeight || alto);
      if (sx === 1 && sy === 1) return posiciones;
      return posiciones.map((q) => ({ x: q.x * sx, y: q.y * sy }));
    }

    // El detector de cara es lo único caro de los disfraces: se pide una vez
    // cada ~110 ms y se reutiliza la última posición entre medias, así el
    // fotograma sale a 24 por segundo aunque la detección vaya a 9.
    function pideCara() {
      if (!detector || caraEnCurso) return;
      if (estado.sombrero === 'ninguno' && estado.careta === 'ninguna') return;
      const ahora = Date.now();
      if (ahora - ultimaCara < CADA_CARA_MS) return;
      ultimaCara = ahora;
      caraEnCurso = true;
      detector
        .detectSingleFace(video, opcionesCara)
        .withFaceLandmarks()
        .then((resultado) => {
          if (!resultado || !resultado.landmarks) {
            // Sin cara un instante no borra el disfraz: se aguanta un segundo
            // para que no parpadee cuando el detector falla un fotograma.
            if (ahora - (estado.caraVista || 0) > 1000) estado.cara = null;
            return;
          }
          estado.caraVista = ahora;
          const cara = window.WhaTakaDisfraces
            ? window.WhaTakaDisfraces.puntosCara(aLienzo(resultado.landmarks.positions))
            : null;
          // Una detección con los ojos pegados o la cabeza torcida casi nunca
          // es una cara: se descarta antes de plantar un sombrero gigante.
          estado.cara = (cara && cara.distanciaOjos > ancho * 0.03 && Math.abs(cara.angulo) < 0.9)
            ? cara
            : null;
        })
        .catch(() => {})
        .finally(() => { caraEnCurso = false; });
    }

    function pideMascara() {
      if (!segmentador || enviando) return;
      const ahora = Date.now();
      if (ahora - ultimaMascara < CADA_MASCARA_MS) return;
      ultimaMascara = ahora;
      enviando = true;
      try {
        segmentador.send({ image: video })
          .catch(() => {})
          .finally(() => { enviando = false; });
      } catch {
        enviando = false;
      }
    }

    function bucle() {
      if (estado.parado) return;
      dibuja();
      if (estado.fondo !== 'ninguno') pideMascara();
      if (estado.sombrero !== 'ninguno' || estado.careta !== 'ninguna') pideCara();
      raf = requestAnimationFrame(bucle);
    }

    function arranca() {
      estado.parado = false;
      raf = requestAnimationFrame(bucle);
      // En segundo plano el navegador frena requestAnimationFrame: este
      // vigilante mantiene el vídeo saliendo, aunque sea a menos fotogramas.
      vigilante = setInterval(() => {
        if (estado.parado) return;
        if (Date.now() - ultimoDibujo > 400) dibuja();
      }, 500);
    }

    async function ponFondo(id) {
      if (!FONDOS.some((f) => f.id === id)) return false;
      if (id !== 'ninguno') {
        if (!segmentador) {
          const SelfieSegmentation = await cargaSegmentacion();
          segmentador = new SelfieSegmentation({
            locateFile: (archivo) => `./vendor/mediapipe/${archivo}`,
          });
          segmentador.setOptions({ modelSelection: 1, selfieMode: false });
          segmentador.onResults((resultados) => {
            if (resultados && resultados.segmentationMask) estado.mascara = resultados.segmentationMask;
          });
        }
      }
      estado.fondo = id;
      return true;
    }

    function ponFiltro(id) {
      if (!FILTROS.some((f) => f.id === id)) return false;
      estado.filtro = id;
      return true;
    }

    function ponAmbiente(id) {
      if (!AMBIENTES.some((a) => a.id === id)) return false;
      estado.ambiente = id;
      return true;
    }

    async function ponDisfraz(id) {
      if (!window.WhaTakaDisfraces) return false;
      if (id === 'ninguno') {
        estado.sombrero = 'ninguno';
        if (estado.careta === 'ninguna') estado.cara = null;
        return true;
      }
      if (id === 'ninguna') {
        estado.careta = 'ninguna';
        if (estado.sombrero === 'ninguno') estado.cara = null;
        return true;
      }
      const disfraz = window.WhaTakaDisfraces.porId(id);
      if (!disfraz || disfraz.id !== id) return false;
      if (disfraz.categoria !== 'sombrero' && disfraz.categoria !== 'careta') return false;
      if (!detector) {
        const api = await cargaCara();
        detector = api;
        opcionesCara = new api.TinyFaceDetectorOptions(OPCIONES_CARA);
        estado.cara = null;
      }
      if (disfraz.categoria === 'sombrero') estado.sombrero = id;
      else estado.careta = id;
      return true;
    }

    function parar() {
      estado.parado = true;
      if (raf) cancelAnimationFrame(raf);
      if (vigilante) clearInterval(vigilante);
      if (segmentador && segmentador.close) {
        try { segmentador.close(); } catch { /* ya estaba cerrado */ }
      }
      segmentador = null;
    }

    const stream = typeof lienzo.captureStream === 'function' ? lienzo.captureStream(FPS) : null;

    arranca();

    return {
      lienzo,
      stream,
      ponFondo,
      ponFiltro,
      ponAmbiente,
      parar,
      ponDisfraz,
      ponSombrero: ponDisfraz,
      ponCareta: ponDisfraz,
      estado: () => ({ ...estado }),
      tieneMascara: () => Boolean(estado.mascara),
      fotogramas: () => ultimoDibujo,
    };
  }

  const disfraces = (typeof window !== 'undefined' && window.WhaTakaDisfraces) ? window.WhaTakaDisfraces : null;
  const DISFRAZES = disfraces ? disfraces.CATALOGO : [];
  const SOBREROS = disfraces ? disfraces.porCategoria('sombrero') : [];
  const CARETAS = disfraces ? disfraces.porCategoria('careta') : [];
  const pintaMuestra = (ctx, id, tamano) => (disfraces ? disfraces.pintaMuestra(ctx, id, tamano) : false);

  window.WhatakaEfectos = {
    FILTROS, FONDOS, AMBIENTES, DISFRAZES, SOBREROS, CARETAS,
    crear, pintaFondo, pintaAmbiente, pintaMuestra, tamanoLienzo, ambientePorId,
  };
})();
