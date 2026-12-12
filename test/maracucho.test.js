const test = require('node:test');
const assert = require('node:assert');

const maracucho = require('../lib/maracucho.js');

const aMaracucho = (texto) => maracucho.traducir(texto, maracucho.SENTIDOS.AMARACUCHO).texto;
const aEspanol = (texto) => maracucho.traducir(texto, maracucho.SENTIDOS.AESPANOL).texto;

test('traduce las palabras del diccionario al maracucho', () => {
  assert.equal(aMaracucho('amigo'), 'pana');
  assert.equal(aMaracucho('trabajo'), 'camello');
  assert.equal(aMaracucho('dinero'), 'real');
  assert.equal(aMaracucho('hola'), 'epa');
});

test('traduce también de vuelta al español', () => {
  assert.equal(aEspanol('pana'), 'amigo');
  assert.equal(aEspanol('camello'), 'trabajo');
  assert.equal(aEspanol('real'), 'dinero');
});

test('la frase más larga gana: «un poco» no se parte en dos', () => {
  assert.equal(aMaracucho('un poco'), 'un chin');
  assert.equal(aMaracucho('Necesito un poco de dinero'), 'Necesito un chin de real');
  assert.equal(aMaracucho('mucho gusto'), 'a la orden');
});

test('respeta las mayúsculas de la palabra original', () => {
  assert.equal(aMaracucho('Hola amigo'), 'Epa pana');
  assert.equal(aEspanol('Epa pana'), 'Hola amigo');
});

test('no toca las palabras que solo contienen la clave', () => {
  assert.equal(aMaracucho('panadería'), 'panadería');
  assert.equal(aMaracucho('trabajador'), 'trabajador');
  assert.equal(aMaracucho('realidad'), 'realidad');
});

test('entiende el texto con o sin tildes', () => {
  assert.equal(aMaracucho('¿como estas?'), '¿cómo es la vaina?');
  assert.equal(aMaracucho('¿cómo estás?'), '¿cómo es la vaina?');
});

test('conserva la puntuación y el texto que no conoce', () => {
  assert.equal(aMaracucho('Hola, amigo. ¿Vamos a la playa?'), 'Epa, pana. ¿Vamos a la playa?');
});

test('no traduce dos veces lo que ya tradujo', () => {
  const { texto, cambios } = maracucho.traducir('listo', maracucho.SENTIDOS.AESPANOL);
  assert.equal(texto, 'vale');
  assert.equal(cambios, 1);
});

test('cuenta las palabras cambiadas', () => {
  const resultado = maracucho.traducir('Hola amigo, necesito dinero');
  assert.equal(resultado.cambios, 3);
  assert.equal(resultado.texto, 'Epa pana, necesito real');
});

test('ida y vuelta devuelve el texto original', () => {
  const original = 'Hola amigo, necesito un poco de dinero para el trabajo';
  const ida = maracucho.traducir(original);
  const vuelta = maracucho.traducir(ida.texto, maracucho.SENTIDOS.AESPANOL);
  assert.equal(vuelta.texto, original);
});

test('con texto vacío no inventa nada', () => {
  assert.deepEqual(maracucho.traducir(''), { texto: '', cambios: 0 });
  assert.deepEqual(maracucho.traducir('   '), { texto: '', cambios: 0 });
  assert.deepEqual(maracucho.traducir(null), { texto: '', cambios: 0 });
});

test('el diccionario no tiene claves repetidas', () => {
  const espanol = maracucho.PARES.map(([es]) => es.toLowerCase());
  assert.equal(new Set(espanol).size, espanol.length, 'hay una palabra española repetida');
  assert.ok(maracucho.palabras() >= 40, 'el diccionario debería tener al menos 40 entradas');
});
