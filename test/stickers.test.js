'use strict';

const test = require('node:test');
const assert = require('node:assert');
const s = require('../lib/stickers.js');

test('hay stickers suficientes y con campos completos', () => {
  assert.ok(s.todos().length >= 20);
  const categorias = new Set(s.porCategorias().map((c) => c.id));
  for (const st of s.todos()) {
    assert.ok(st.id, 'id');
    assert.ok(st.emoji, `emoji de ${st.id}`);
    assert.ok(st.label, `label de ${st.id}`);
    assert.ok(st.anim && st.anim.startsWith('st-'), `anim de ${st.id}`);
    assert.ok(categorias.has(st.cat), `cat de ${st.id}`);
  }
});

test('los ids no se repiten', () => {
  const ids = s.todos().map((x) => x.id);
  assert.strictEqual(new Set(ids).size, ids.length);
});

test('incluye los saludos pedidos', () => {
  assert.ok(s.porId('buenos-dias'));
  assert.ok(s.porId('buenas-tardes'));
  assert.ok(s.porId('buenas-noches'));
});

test('el fuego de corazones existe y suelta corazones', () => {
  const f = s.porId('fuegos-corazon');
  assert.ok(f);
  assert.ok(f.spark.length >= 3);
  assert.ok(f.spark.some((e) => e.includes('❤') || e.includes('💖')));
});

test('porId devuelve null si no existe', () => {
  assert.strictEqual(s.porId('no-existe'), null);
  assert.strictEqual(s.porId(undefined), null);
});

test('esStickerId valida correctamente', () => {
  assert.strictEqual(s.esStickerId('fuegos'), true);
  assert.strictEqual(s.esStickerId('🥭'), false);
  assert.strictEqual(s.esStickerId(''), false);
});

test('normalizar convierte un id válido y descarta lo demás', () => {
  assert.strictEqual(s.normalizar('confeti'), 'confeti');
  assert.strictEqual(s.normalizar('basura'), null);
});

test('porCategorias cubre todos los stickers sin perder ninguno', () => {
  const total = s.porCategorias().reduce((n, c) => n + c.stickers.length, 0);
  assert.strictEqual(total, s.todos().length);
});

test('cada categoría declarada tiene al menos un sticker', () => {
  for (const c of s.porCategorias()) {
    assert.ok(c.stickers.length > 0, `categoría vacía: ${c.id}`);
  }
});

test('porCategoria filtra bien', () => {
  assert.strictEqual(s.porCategoria('amor').every((x) => x.cat === 'amor'), true);
  assert.strictEqual(s.porCategoria('inexistente').length, 0);
});

test('todos() devuelve una copia (no la lista interna)', () => {
  const a = s.todos();
  a.push({ id: 'falso' });
  assert.strictEqual(s.todos().length, a.length - 1);
});


const PACK_DEMO = {
  formato: 'WHATAKA-STICKERS-1',
  id: 'demo',
  nombre: 'Demo',
  emoji: '🎨',
  stickers: [
    { id: 'hola', label: 'Hola', emoji: '👋', anim: 'st-wave' },
    { id: 'amor', label: 'Amor', emoji: '💜', spark: ['✨', '💜'] },
  ],
};

test('un pack válido se carga y aparece en el catálogo', () => {
  const resultado = s.cargarPacks([PACK_DEMO]);
  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.packs[0].count, 2);
  assert.ok(s.porId('pack:demo:hola'));
  assert.equal(s.porId('pack:demo:amor').spark.length, 2);
  assert.ok(s.porCategorias().some((c) => c.id === 'pack:demo' && c.nombre === 'Demo'));
  assert.ok(s.todos().length >= 22);
  s.cargarPacks([]);
});

test('un pack con formato ajeno se rechaza', () => {
  const resultado = s.cargarPacks([{ ...PACK_DEMO, formato: 'OTRO' }]);
  assert.equal(resultado.packs.length, 0);
  assert.match(resultado.errores[0], /formato/i);
});

test('un pack con ids repetidos se rechaza', () => {
  const repetido = {
    ...PACK_DEMO,
    stickers: [PACK_DEMO.stickers[0], PACK_DEMO.stickers[0]],
  };
  const resultado = s.cargarPacks([repetido]);
  assert.equal(resultado.packs.length, 0);
  assert.match(resultado.errores[0], /repetido/i);
});

test('cargarPacks reemplaza los packs anteriores', () => {
  s.cargarPacks([PACK_DEMO]);
  assert.ok(s.porId('pack:demo:hola'));
  s.cargarPacks([]);
  assert.equal(s.porId('pack:demo:hola'), null);
  assert.equal(s.packs().length, 0);
});
