'use strict';

/* Comprueba que una firma corresponde a la dirección que la emite, sin depender
 * de la herramienta de Polygonscan (que está detrás de Cloudflare y a veces no
 * carga). Hace lo mismo: recupera la dirección del firmante a partir del
 * mensaje y de la firma.
 *
 * Uso:
 *   node scripts/verificar-firma.js "<mensaje firmado>" <firma> <dirección>
 *
 * El mensaje va entre comillas y tiene que ser exactamente el que se firmó, sin
 * añadir ni quitar espacios ni saltos de línea.
 */

const { ethers } = require('ethers');

const [mensaje, firma, esperada] = process.argv.slice(2);

if (!mensaje || !firma || !esperada) {
  console.error('Uso: node scripts/verificar-firma.js "<mensaje firmado>" <firma> <dirección>');
  process.exit(2);
}

let recuperada;
try {
  recuperada = ethers.verifyMessage(mensaje, firma);
} catch (error) {
  console.error('La firma no se pudo leer:', error.shortMessage || error.message);
  process.exit(1);
}

let objetivo;
try {
  objetivo = ethers.getAddress(esperada);
} catch {
  console.error('La dirección esperada no es válida:', esperada);
  process.exit(2);
}

const coincide = recuperada === objetivo;

console.log('mensaje    :', mensaje.length > 80 ? mensaje.slice(0, 77) + '...' : mensaje);
console.log('firmante   :', recuperada);
console.log('esperada   :', objetivo);
console.log(coincide ? '✅ la firma es de esa dirección' : '❌ la firma NO es de esa dirección');

process.exit(coincide ? 0 : 1);
