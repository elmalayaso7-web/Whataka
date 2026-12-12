'use strict';

// El módulo de efectos vive en el navegador, así que aquí se carga en un
// contexto de mentira y se comprueban las partes que no necesitan pantalla: el
// catálogo y los fondos, que se dibujan con un lienzo simulado que apunta lo
// que se le pide. Sirve para que un fondo nuevo no reviente en la cara del
// usuario a mitad de una llamada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const codigo = fs.readFileSync(path.join(__dirname, '..', 'lib', 'efectos.js'), 'utf8');
const ventana = {};
vm.runInNewContext(codigo, { window: ventana, document: { createElement: () => ({}) }, requestAnimationFrame: () => 0, setInterval: () => 0 });

const { FILTROS, FONDOS, AMBIENTES, pintaFondo, pintaAmbiente, tamanoLienzo } = ventana.WhatakaEfectos;

function lienzoFalso() {
  const llamadas = [];
  const ctx = {
    llamadas,
    createLinearGradient: () => ({ addColorStop: (...a) => llamadas.push(['parada', ...a]) }),
    fillRect: (...a) => llamadas.push(['fillRect', ...a]),
    clearRect: (...a) => llamadas.push(['clearRect', ...a]),
    drawImage: (...a) => llamadas.push(['drawImage', ...a]),
    save: () => llamadas.push(['save']),
    restore: () => llamadas.push(['restore']),
    beginPath: () => llamadas.push(['beginPath']),
    moveTo: (...a) => llamadas.push(['moveTo', ...a]),
    lineTo: (...a) => llamadas.push(['lineTo', ...a]),
    closePath: () => llamadas.push(['closePath']),
    arc: (...a) => llamadas.push(['arc', ...a]),
    ellipse: (...a) => llamadas.push(['ellipse', ...a]),
    translate: (...a) => llamadas.push(['translate', ...a]),
    rotate: (...a) => llamadas.push(['rotate', ...a]),
    scale: (...a) => llamadas.push(['scale', ...a]),
    quadraticCurveTo: (...a) => llamadas.push(['quadraticCurveTo', ...a]),
    bezierCurveTo: (...a) => llamadas.push(['bezierCurveTo', ...a]),
    strokeRect: (...a) => llamadas.push(['strokeRect', ...a]),
    fill: () => llamadas.push(['fill']),
    stroke: () => llamadas.push(['stroke']),
  };
  return ctx;
}

test('hay varios fondos y varios filtros, sin identificadores repetidos', () => {
  assert.ok(FONDOS.length >= 6, `fondos: ${FONDOS.length}`);
  assert.ok(FILTROS.length >= 20, `filtros: ${FILTROS.length}`);
  assert.ok(AMBIENTES.length >= 12, `efectos animados: ${AMBIENTES.length}`);
  // Cada fila del panel es independiente, así que un id puede repetirse entre
  // fondos y filtros, pero no dentro de la misma fila.
  const fondos = FONDOS.map((x) => x.id);
  const filtros = FILTROS.map((x) => x.id);
  assert.equal(new Set(fondos).size, fondos.length, 'ningún fondo repetido');
  assert.equal(new Set(filtros).size, filtros.length, 'ningún filtro repetido');
  for (const filtro of FILTROS) {
    assert.ok(filtro.nombre, `${filtro.id} tiene nombre`);
    assert.ok(filtro.css, `${filtro.id} tiene filtro CSS`);
    assert.ok(filtro.muestra, `${filtro.id} tiene miniatura`);
  }
});

test('el lienzo conserva la proporción de la cámara, también en vertical', () => {
  const medida = (vw, vh) => {
    const t = tamanoLienzo(vw, vh);
    return `${t.ancho}x${t.alto}`;
  };
  assert.equal(medida(1280, 720), '720x405');
  assert.equal(medida(720, 1280), '405x720');
  assert.equal(medida(480, 640), '480x640');
  assert.equal(medida(640, 480), '640x480');
  for (const [vw, vh] of [[480, 640], [720, 1280], [1280, 720], [640, 480], [1920, 1080]]) {
    const t = tamanoLienzo(vw, vh);
    assert.ok(Math.abs(t.ancho / t.alto - vw / vh) < 0.02, `${vw}x${vh} conserva la proporción`);
    assert.ok(Math.max(t.ancho, t.alto) <= 720, `${vw}x${vh} no se pasa de 720`);
  }
});

test('el vídeo de la llamada se ve entero, sin recortes ni zoom', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const regla = (clase) => {
    const m = html.match(new RegExp(`\\.${clase}\\s*\\{[^}]*\\}`, 's'));
    return m ? m[0] : '';
  };
  assert.match(regla('call-remote-video'), /object-fit:\s*contain/);
  assert.match(regla('call-local-video'), /object-fit:\s*contain/);
});

test('los fondos que se ofrecen saben pintarse', () => {
  for (const fondo of FONDOS) {
    if (fondo.id === 'ninguno') continue;
    const ctx = lienzoFalso();
    assert.doesNotThrow(() => pintaFondo(ctx, fondo.id, null, 112, 112), `${fondo.id} se pinta`);
    const pinta = ctx.llamadas.some((c) => c[0] === 'fillRect' || c[0] === 'drawImage' || c[0] === 'fill');
    assert.ok(pinta, `${fondo.id} deja algo dibujado`);
  }
});

test('un fondo desconocido no rompe: deja el lienzo limpio', () => {
  const ctx = lienzoFalso();
  pintaFondo(ctx, 'inventado', null, 112, 112);
  assert.deepEqual(ctx.llamadas, [['clearRect', 0, 0, 112, 112]]);
});

test('los fondos con vídeo desenfocan el fotograma en vez de taparlo', () => {
  const ctx = lienzoFalso();
  const video = { readyState: 4 };
  pintaFondo(ctx, 'desenfoque', video, 640, 360);
  assert.ok(ctx.llamadas.some((c) => c[0] === 'drawImage' && c[1] === video),
    'se dibuja el vídeo, no un color plano');
  assert.ok(ctx.llamadas.some((c) => c[0] === 'save') && ctx.llamadas.some((c) => c[0] === 'restore'),
    'el desenfoque no se queda pegado al resto del dibujo');
});

test('los disfraces llegan al módulo de efectos, separados en sombreros y caretas', () => {
  const ventana2 = {
    document: { createElement: () => ({}) },
    requestAnimationFrame: () => 0,
    setInterval: () => 0,
  };
  ventana2.window = ventana2;
  vm.createContext(ventana2);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'lib', 'disfraces.js'), 'utf8'), ventana2);
  vm.runInContext(codigo, ventana2);

  const { DISFRAZES, SOBREROS, CARETAS, pintaMuestra } = ventana2.WhatakaEfectos;
  assert.ok(DISFRAZES.length >= 30, `solo ${DISFRAZES.length} disfraces`);
  assert.ok(SOBREROS.length >= 10, `solo ${SOBREROS.length} sombreros`);
  assert.ok(CARETAS.length >= 10, `solo ${CARETAS.length} caretas`);
  assert.ok(SOBREROS.some((d) => d.id === 'copa'));
  assert.ok(SOBREROS.some((d) => d.id === 'unicornio'));
  assert.ok(CARETAS.some((d) => d.id === 'tigre'));
  assert.ok(CARETAS.some((d) => d.id === 'robot'));
  // Cada fila del panel necesita sus propias miniaturas.
  assert.equal(typeof pintaMuestra, 'function');
  const ctx = lienzoFalso();
  assert.doesNotThrow(() => pintaMuestra(ctx, 'corona', 112));
  assert.ok(ctx.llamadas.length > 0);
});


test('los efectos animados se pintan sin romperse', () => {
  for (const ambiente of AMBIENTES) {
    if (ambiente.id === 'ninguno') continue;
    const ctx = lienzoFalso();
    assert.doesNotThrow(() => pintaAmbiente(ctx, ambiente.id, 112, 112, Date.now()), ambiente.id);
    assert.ok(ctx.llamadas.length > 3, `${ambiente.id} no dibujó nada`);
    assert.equal(ctx.llamadas.filter((l) => l[0] === 'save').length,
      ctx.llamadas.filter((l) => l[0] === 'restore').length, `${ambiente.id} descuadra el lienzo`);
  }
});

test('«ninguno» no pinta efecto animado', () => {
  const ctx = lienzoFalso();
  assert.equal(pintaAmbiente(ctx, 'ninguno', 112, 112, Date.now()), false);
  assert.deepEqual(ctx.llamadas, []);
});
