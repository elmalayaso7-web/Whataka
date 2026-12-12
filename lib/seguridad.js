/* Número de seguridad y aviso de cambio de clave (puro, sin DOM).
 *
 * El relé solo transporta sobres cifrados, pero también sirve la clave pública
 * del contacto. Si esa clave cambia sin avisar, alguien podría intentar leer la
 * conversación. Aquí se calcula un número que los dos contactos ven igual y se
 * decide cuándo hay que avisar de un cambio.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WhaTakaSeguridad = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  // Solo hay cambio que avisar si teníamos una clave anterior, la nueva es
  // distinta y el usuario no había marcado ya esa misma clave como verificada.
  function cambioDeClave(anterior, nueva, verificada) {
    return Boolean(anterior && nueva && anterior !== nueva && nueva !== verificada);
  }

  // 60 cifras en grupos de 5, iguales para los dos contactos: se ordenan las
  // claves y se resume el conjunto con SHA-256. El orden evita que cada móvil
  // obtenga un número distinto según quién sea A y quién sea B.
  async function numeroSeguridad(claveA, claveB) {
    if (!claveA || !claveB) return '';
    const ordenadas = [String(claveA), String(claveB)].sort();
    const datos = new TextEncoder().encode(ordenadas.join('|'));
    const hash = await root.crypto.subtle.digest('SHA-256', datos);
    let hex = '';
    for (const byte of new Uint8Array(hash)) hex += byte.toString(16).padStart(2, '0');
    const numero = BigInt('0x' + hex) % (10n ** 60n);
    return numero.toString().padStart(60, '0').match(/.{5}/g).join(' ');
  }

  return { numeroSeguridad, cambioDeClave };
});
