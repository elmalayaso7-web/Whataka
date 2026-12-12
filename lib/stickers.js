'use strict';

/* Stickers animados de Whataka.
 *
 * Un sticker es un emoji base al que se le da vida con una animación CSS
 * (`anim`). Puede llevar además emojis que salen volando alrededor (`spark`),
 * pensados para "fuegos artificiales" con corazones, confeti, etc.
 *
 * Este módulo es puro: no toca el DOM ni la red. Solo describe qué hay y
 * cómo buscarlo. El dibujado vive en app.js/index.html.
 */

const CATEGORIAS = [
  { id: 'saludos', nombre: 'Saludos', emoji: '👋' },
  { id: 'fiesta', nombre: 'Fiesta', emoji: '🎉' },
  { id: 'amor', nombre: 'Amor', emoji: '💜' },
  { id: 'extras', nombre: 'Extras', emoji: '✨' },
];

// `anim`: clase CSS aplicada al sticker base.
// `spark`: emojis que salen volando (fuegos artificiales).
const STICKERS = [
  // ── Saludos ──
  { id: 'buenos-dias', cat: 'saludos', emoji: '☀️', label: 'Buenos días', anim: 'st-rise', spark: ['🌅', '☕', '🐓'] },
  { id: 'buenas-tardes', cat: 'saludos', emoji: '🌤️', label: 'Buenas tardes', anim: 'st-swing', spark: ['🌞', '🍹'] },
  { id: 'buenas-noches', cat: 'saludos', emoji: '🌙', label: 'Buenas noches', anim: 'st-glow', spark: ['⭐', '✨', '😴'] },
  { id: 'hola', cat: 'saludos', emoji: '👋', label: 'Hola', anim: 'st-wave' },
  { id: 'gracias', cat: 'saludos', emoji: '🙏', label: 'Gracias', anim: 'st-bounce' },
  { id: 'bienvenido', cat: 'saludos', emoji: '🤗', label: 'Bienvenido', anim: 'st-pop' },

  // ── Fiesta ──
  { id: 'fuegos-corazon', cat: 'fiesta', emoji: '💖', label: 'Fuegos de corazones', anim: 'st-pulse', spark: ['❤️', '💖', '💜', '💛', '💚', '🤍'] },
  { id: 'fuegos', cat: 'fiesta', emoji: '🎆', label: 'Fuegos artificiales', anim: 'st-pop', spark: ['✨', '🎇', '🌟', '💥'] },
  { id: 'confeti', cat: 'fiesta', emoji: '🎉', label: 'Confeti', anim: 'st-bounce', spark: ['🎊', '✨', '🎈'] },
  { id: 'cumple', cat: 'fiesta', emoji: '🎂', label: 'Feliz cumpleaños', anim: 'st-swing', spark: ['🎈', '🎁', '🥳'] },
  { id: 'brindis', cat: 'fiesta', emoji: '🥂', label: 'Brindis', anim: 'st-clink', spark: ['🍾', '✨'] },
  { id: 'aplausos', cat: 'fiesta', emoji: '👏', label: 'Aplausos', anim: 'st-clap', spark: ['✨', '⭐'] },

  // ── Amor ──
  { id: 'corazon-latido', cat: 'amor', emoji: '💜', label: 'Corazón latiendo', anim: 'st-beat', spark: ['💜', '🩷', '💫'] },
  { id: 'beso', cat: 'amor', emoji: '😘', label: 'Beso', anim: 'st-pop', spark: ['💋', '💕'] },
  { id: 'abrazo', cat: 'amor', emoji: '🫶', label: 'Abrazo', anim: 'st-pulse', spark: ['💞', '✨'] },
  { id: 'te-quiero', cat: 'amor', emoji: '❤️', label: 'Te quiero', anim: 'st-beat', spark: ['❤️', '💘', '💝'] },

  // ── Extras ──
  { id: 'cafe', cat: 'extras', emoji: '☕', label: 'Café', anim: 'st-steam', spark: ['💨', '♨️'] },
  { id: 'fuego', cat: 'extras', emoji: '🔥', label: 'Fuego', anim: 'st-flicker', spark: ['✨', '🔥'] },
  { id: 'dinero', cat: 'extras', emoji: '💰', label: 'Dinero', anim: 'st-bounce', spark: ['💵', '🪙'] },
  { id: 'mango', cat: 'extras', emoji: '🥭', label: 'Mango Whataka', anim: 'st-swing', spark: ['🥭', '✨'] },
  { id: 'gracias-total', cat: 'extras', emoji: '💯', label: 'Total', anim: 'st-pop', spark: ['✅', '✨'] },
  { id: 'cohete', cat: 'extras', emoji: '🚀', label: 'A tope', anim: 'st-rise', spark: ['💫', '⭐'] },
];

/** Formato propio de los packs importables de Whataka. */
const FORMATO_PACK = 'WHATAKA-STICKERS-1';
const MAX_PACKS = 20;
const MAX_STICKERS_PACK = 40;
const MAX_PACK_BYTES = 64 * 1024;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,23}$/;
const ANIMACIONES = new Set(STICKERS.map((st) => st.anim).filter(Boolean));

let PACKS = [];
let EXTRA_STICKERS = [];

function texto(valor, max) {
  return typeof valor === 'string' ? valor.trim().slice(0, max) : '';
}

function emojis(valor) {
  if (!Array.isArray(valor)) return [];
  return valor.map((e) => texto(e, 16)).filter(Boolean).slice(0, 8);
}

/**
 * Valida un pack importado y lo normaliza.
 * Devuelve { ok: true, pack } o { ok: false, error }.
 */
function validarPack(entrada) {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) {
    return { ok: false, error: 'El pack no es un objeto JSON' };
  }
  if (entrada.formato !== FORMATO_PACK) {
    return { ok: false, error: `Falta el formato ${FORMATO_PACK}` };
  }
  const id = texto(entrada.id, 24);
  if (!ID_RE.test(id)) {
    return { ok: false, error: 'El id del pack debe ser minúsculas, números o guiones (2-24)' };
  }
  const nombre = texto(entrada.nombre, 40);
  if (!nombre) return { ok: false, error: 'El pack necesita un nombre' };
  const emoji = texto(entrada.emoji, 16) || '🎨';
  if (!Array.isArray(entrada.stickers) || entrada.stickers.length === 0) {
    return { ok: false, error: 'El pack no tiene stickers' };
  }
  if (entrada.stickers.length > MAX_STICKERS_PACK) {
    return { ok: false, error: `Un pack no puede tener más de ${MAX_STICKERS_PACK} stickers` };
  }

  const vistos = new Set();
  const stickers = [];
  const guardables = [];
  for (const [indice, raw] of entrada.stickers.entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: `El sticker ${indice + 1} no es un objeto` };
    }
    const sid = texto(raw.id, 24);
    if (!ID_RE.test(sid)) {
      return { ok: false, error: `El id del sticker ${indice + 1} no es válido` };
    }
    if (vistos.has(sid)) {
      return { ok: false, error: `El sticker ${sid} está repetido dentro del pack` };
    }
    const label = texto(raw.label, 40);
    if (!label) return { ok: false, error: `El sticker ${sid} necesita una etiqueta` };
    const em = texto(raw.emoji, 16);
    if (!em) return { ok: false, error: `El sticker ${sid} necesita un emoji` };
    const anim = texto(raw.anim, 24);
    if (anim && !ANIMACIONES.has(anim)) {
      return { ok: false, error: `La animación ${anim} no existe en Whataka` };
    }
    const spark = emojis(raw.spark);
    stickers.push({
      id: `pack:${id}:${sid}`,
      sid,
      label,
      emoji: em,
      anim: anim || 'st-pop',
      spark,
      cat: `pack:${id}`,
      pack: id,
    });
    guardables.push({ id: sid, label, emoji: em, anim: anim || 'st-pop', spark });
    vistos.add(sid);
  }

  const pack = { formato: FORMATO_PACK, id, nombre, emoji, stickers };
  const guardable = { formato: FORMATO_PACK, id, nombre, emoji, stickers: guardables };
  if (JSON.stringify(guardable).length > MAX_PACK_BYTES) {
    return { ok: false, error: 'El pack ocupa demasiado (máximo 64 KB)' };
  }
  return { ok: true, pack, guardable };
}

/**
 * Carga la lista de packs guardados. Reemplaza los packs anteriores.
 * Devuelve { packs, errores }.
 */
function cargarPacks(lista) {
  const errores = [];
  const nuevos = [];
  const ids = new Set();
  for (const entrada of Array.isArray(lista) ? lista.slice(0, MAX_PACKS) : []) {
    const resultado = validarPack(entrada);
    if (!resultado.ok) {
      errores.push(resultado.error);
      continue;
    }
    if (ids.has(resultado.pack.id)) {
      errores.push(`El pack ${resultado.pack.id} está repetido`);
      continue;
    }
    ids.add(resultado.pack.id);
    nuevos.push(resultado.pack);
  }
  PACKS = nuevos;
  EXTRA_STICKERS = PACKS.flatMap((p) => p.stickers);
  return {
    packs: PACKS.map((p) => ({ id: p.id, nombre: p.nombre, emoji: p.emoji, count: p.stickers.length })),
    errores,
  };
}

/** Metadatos de los packs importados activos. */
function packs() {
  return PACKS.map((p) => ({ id: p.id, nombre: p.nombre, emoji: p.emoji, count: p.stickers.length }));
}

/** Devuelve todos los stickers, incluidos los de los packs importados. */
function todos() {
  return STICKERS.concat(EXTRA_STICKERS);
}

/** Busca un sticker por su id (o null). */
function porId(id) {
  if (typeof id !== 'string') return null;
  return todos().find((s) => s.id === id) || null;
}

/** Stickers de una categoría. */
function porCategoria(cat) {
  return todos().filter((s) => s.cat === cat);
}

/** Categorías con sus stickers, listas para pintar un panel. */
function porCategorias() {
  const base = CATEGORIAS.map((c) => ({ ...c, stickers: porCategoria(c.id) }));
  const importadas = PACKS.map((p) => ({
    id: `pack:${p.id}`,
    nombre: p.nombre,
    emoji: p.emoji,
    pack: p.id,
    stickers: porCategoria(`pack:${p.id}`),
  }));
  return base.concat(importadas).filter((c) => c.stickers.length > 0);
}

/** ¿El texto guardado es un id de sticker válido? */
function esStickerId(id) {
  return Boolean(porId(id));
}

/** Normaliza lo que llega de un mensaje al id de sticker, o null si no lo es. */
function normalizar(id) {
  return esStickerId(id) ? id : null;
}

const STICKERS_API = {
  CATEGORIAS,
  STICKERS,
  FORMATO_PACK,
  ANIMACIONES,
  MAX_STICKERS_PACK,
  MAX_PACK_BYTES,
  validarPack,
  cargarPacks,
  packs,
  todos,
  porId,
  porCategoria,
  porCategorias,
  esStickerId,
  normalizar,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = STICKERS_API;
} else if (typeof window !== 'undefined') {
  window.WhaTakaStickers = STICKERS_API;
}
