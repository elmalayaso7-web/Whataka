// Traductor español ↔ maracucho para el Modo Zulia.
//
// No es un traductor de verdad: es un diccionario de palabras y frases del
// Zulia que cambia lo que reconoce y deja igual lo que no. Sirve para escribir
// en la app con gracia, no para entender un contrato. Por eso la interfaz dice
// claramente cuántas palabras ha cambiado.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WhaTakaMaracucho = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // [español, maracucho]
  const PARES = [
    ['hola', 'epa'],
    ['adiós', 'nos vemos'],
    ['amigo', 'pana'],
    ['amiga', 'pana'],
    ['hermano', 'pana'],
    ['muchacho', 'chamo'],
    ['muchacha', 'chama'],
    ['niño', 'carajito'],
    ['niña', 'carajita'],
    ['mujer', 'jeva'],
    ['dinero', 'real'],
    ['trabajo', 'camello'],
    ['trabajar', 'camellar'],
    ['fiesta', 'rumba'],
    ['bailar', 'rumbear'],
    ['cerveza', 'birra'],
    ['autobús', 'buseta'],
    ['cosa', 'vaina'],
    ['muy', 'burda'],
    ['mucho', 'full'],
    ['un poco', 'un chin'],
    ['poco', 'chin'],
    ['nada', 'ni un chin'],
    ['cansado', 'matao'],
    ['excelente', 'fino'],
    ['bueno', 'chévere'],
    ['genial', 'chévere'],
    ['comer', 'papear'],
    ['comida', 'papeo'],
    ['hambre', 'gusa'],
    ['rápido', 'ligero'],
    ['enojado', 'arrecho'],
    ['increíble', 'naguará'],
    ['vale', 'listo'],
    ['ok', 'listo'],
    ['ahora', 'ahorita'],
    ['luego', 'al rato'],
    ['espera', 'espérate'],
    ['profesor', 'profe'],
    ['¿cómo estás?', '¿cómo es la vaina?'],
    ['¿qué pasa?', '¿qué es la vaina?'],
    ['de nada', 'a la orden'],
    ['mucho gusto', 'a la orden'],
    ['bienvenido', 'a la orden'],
    ['por favor', 'hazme el favor'],
    ['gracias', 'mil gracias'],
    ['sí', 'ajá'],
  ];

  const SENTIDOS = {
    AMARACUCHO: 'a-maracucho',
    AESPANOL: 'a-espanol',
  };

  // Cada vocal se busca con y sin tilde, y la ñ con n: quien escribe «cómo»
  // sin tilde también quiere que le entiendan.
  const VARIANTES = {
    a: 'aáà',
    e: 'eé',
    i: 'ií',
    o: 'oó',
    u: 'uúü',
    n: 'nñ',
  };

  const escapa = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function patron(clave) {
    const sinTildes = clave.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return sinTildes
      .split('')
      .map((letra) => {
        if (/\s/.test(letra)) return '\\s+';
        const grupo = VARIANTES[letra];
        return grupo ? `[${grupo}]` : escapa(letra);
      })
      .join('');
  }

  // «Hola» tiene que seguir empezando por mayúscula después de traducirse.
  function ajustaMayusculas(original, valor) {
    const primera = original.match(/\p{L}/u);
    if (!primera) return valor;
    if (primera[0] !== primera[0].toLowerCase()) {
      return valor.charAt(0).toUpperCase() + valor.slice(1);
    }
    return valor;
  }

  function mapa(sentido) {
    const aMaracucho = sentido !== SENTIDOS.AESPANOL;
    const entradas = new Map();
    for (const [espanol, maracucho] of PARES) {
      const clave = aMaracucho ? espanol : maracucho;
      const valor = aMaracucho ? maracucho : espanol;
      const normal = clave.toLowerCase();
      if (!entradas.has(normal)) entradas.set(normal, valor);
    }
    // Las frases largas primero: si no, «mucho gusto» se comería el «mucho».
    return [...entradas.entries()].sort((a, b) => b[0].length - a[0].length);
  }

  const A_MARACUCHO = mapa(SENTIDOS.AMARACUCHO);
  const A_ESPANOL = mapa(SENTIDOS.AESPANOL);

  // Los marcadores van en el área de uso privado de Unicode: no son letras, así
  // que ninguna palabra del diccionario puede coincidir dentro de ellos, y una
  // traducción no se vuelve a traducir por accidente.
  const MARCA = '\uE000';
  const FIN = '\uE001';

  function traducir(texto, sentido) {
    const original = texto == null ? '' : String(texto);
    if (!original.trim()) return { texto: '', cambios: 0 };

    const tabla = sentido === SENTIDOS.AESPANOL ? A_ESPANOL : A_MARACUCHO;
    const guardados = [];
    let actual = original;

    for (const [clave, valor] of tabla) {
      const re = new RegExp(`(^|[^\\p{L}])(${patron(clave)})(?![\\p{L}])`, 'giu');
      actual = actual.replace(re, (todo, antes, hallado) => {
        guardados.push(ajustaMayusculas(hallado, valor));
        return `${antes}${MARCA}${guardados.length - 1}${FIN}`;
      });
    }

    const final = actual.replace(
      new RegExp(`${MARCA}(\\d+)${FIN}`, 'g'),
      (todo, indice) => guardados[Number(indice)] || '',
    );

    return { texto: final, cambios: guardados.length };
  }

  return {
    PARES,
    SENTIDOS,
    traducir,
    palabras: () => PARES.length,
  };
});
