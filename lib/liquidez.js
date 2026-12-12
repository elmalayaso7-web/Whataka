'use strict';

/* Liquidez wtk/POL en QuickSwap.
 *
 * El token no está en ninguna lista del exchange, así que el desplegable de
 * QuickSwap no lo deja elegir hasta que el par existe. Se crea llamando al
 * router, que hace las dos cosas de una vez: crea el par y mete la liquidez.
 *
 * Este módulo es puro: no toca la red ni la cadena, solo calcula.
 */

// QuickSwap V2 en Polygon (comprobado en la cadena: factory 0x5757…3Ab32).
const ROUTER = '0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff';
const FACTORY = '0x5757371414417b8C6CAad45bAeF941aBc7d3Ab32';
// WPOL: el router envuelve el POL nativo con este contrato.
const WPOL = '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270';

const MINIMO_POL = 0.5;
const MAXIMO_WTK = 50000;

// "10000" o "1,5" -> 10000n / 1500000000000000000n. Devuelve null si no es un
// número usable, para que la interfaz avise en vez de mandar una transacción
// con ceros o con decimales inventados.
function aWei(texto, decimales = 18) {
  const limpio = String(texto == null ? '' : texto).trim().replace(',', '.');
  if (!/^\d*(\.\d*)?$/.test(limpio) || limpio === '' || limpio === '.') return null;
  const [entera, fraccion = ''] = limpio.split('.');
  if (fraccion.length > decimales) return null;
  const relleno = fraccion.padEnd(decimales, '0');
  const valor = BigInt((entera || '0') + relleno);
  return valor > 0n ? valor : null;
}

function deWei(valor, decimales = 18) {
  const v = BigInt(valor);
  const base = 10n ** BigInt(decimales);
  const entera = v / base;
  const resto = (v % base).toString().padStart(decimales, '0').replace(/0+$/, '');
  return resto ? `${entera}.${resto}` : entera.toString();
}

// Mínimos con un margen para que la transacción no falle por un cambio de
// precio entre que se pulsa y se confirma.
function minimos(wtkWei, polWei) {
  return { wtkMin: (BigInt(wtkWei) * 99n) / 100n, polMin: (BigInt(polWei) * 95n) / 100n };
}

function precioPolPorWtk(wtkWei, polWei) {
  const wtk = BigInt(wtkWei);
  if (wtk === 0n) return '0';
  const base = 10n ** 18n;
  const escalado = (BigInt(polWei) * base * 1000000n) / wtk;
  return deWei(escalado, 24);
}

function validar(wtkTexto, polTexto) {
  const wtkWei = aWei(wtkTexto, 18);
  const polWei = aWei(polTexto, 18);
  if (!wtkWei) return { ok: false, error: 'Escribe cuántos wtk quieres poner (número mayor que 0).' };
  if (!polWei) return { ok: false, error: 'Escribe cuántos POL quieres poner (número mayor que 0).' };
  if (polWei < aWei(String(MINIMO_POL), 18)) {
    return { ok: false, error: `Pon al menos ${MINIMO_POL} POL: con menos, el par queda inservible.` };
  }
  if (wtkWei > aWei(String(MAXIMO_WTK), 18)) {
    return { ok: false, error: `Como mucho ${MAXIMO_WTK} wtk por vez: salen del fondo de los mineros.` };
  }
  return { ok: true, wtkWei, polWei, ...minimos(wtkWei, polWei) };
}

const LIQUIDEZ_API = {
  ROUTER,
  FACTORY,
  WPOL,
  MINIMO_POL,
  MAXIMO_WTK,
  aWei,
  deWei,
  minimos,
  precioPolPorWtk,
  validar,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = LIQUIDEZ_API;
} else if (typeof window !== 'undefined') {
  window.WhaTakaLiquidez = LIQUIDEZ_API;
}
