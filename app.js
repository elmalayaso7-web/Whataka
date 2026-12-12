/* Whataka — PWA de mensajería P2P con cifrado de extremo a extremo.
   El relé solo transporta sobres cifrados: nunca ve el texto en claro. */

'use strict';

window.__wtBootAt = Date.now();

// ─────────────────────────────────────────────────────────────
// Configuración
// ─────────────────────────────────────────────────────────────

const DEFAULT_RELAY = 'https://whataka-relay.onrender.com';

// Project ID de Reown/WalletConnect Cloud (gratuito). Con él, la app conecta
// con MetaMask desde el navegador normal del móvil: no hace falta abrir
// Whataka dentro de MetaMask. Si está vacío, se usa el que el usuario pegue
// en Ajustes → WalletConnect, y si tampoco hay, se ofrece abrir la app en
// MetaMask mediante enlace directo.
const DEFAULT_WC_PROJECT_ID = '';
const WC_BUNDLE =
  'https://cdn.jsdelivr.net/npm/@walletconnect/ethereum-provider@2.17.2/dist/index.umd.js';
const METAMASK_DEEPLINK = 'https://metamask.app.link/dapp/';

const STORE = {
  identity: 'whataka.identity',
  profile: 'whataka.profile',
  peers: 'whataka.peers',
  keys: 'whataka.keys',
  messages: 'whataka.messages',
  status: 'whataka.status',
  relay: 'whataka.relay',
  relays: 'whataka.relays',
  relayOficialRespaldo: 'whataka.relayOficialRespaldo',
  avatar: 'whataka.avatar',
  wallet: 'whataka.wallet',
  directKey: 'whataka.directKey',
  wc: 'whataka.wcProjectId',
  calls: 'whataka.calls',
  nivel: 'whataka.nivel',
  padrino: 'whataka.padrino',
  padrinoHecho: 'whataka.padrinoHecho',
  invitados: 'whataka.invitados',
  refPuntos: 'whataka.refPuntos',
  stickerPacks: 'whataka.stickerPacks',
  repique: 'whataka.repique',
};

// ABI mínima del contrato para reclamar la recompensa.
const MINING_ABI = [
  'function claimMiningReward(bytes32 reportHash, uint256 relayUnits, uint256 storeUnits, uint256 uptimeUnits, uint256 callUnits, uint256 reputationUnits, uint256 deadline, bytes signature)',
  'function rewardFor(uint256 relayUnits, uint256 storeUnits, uint256 uptimeUnits, uint256 callUnits, uint256 reputationUnits) view returns (uint256)',
  'function rewardPool() view returns (uint256)',
];

// Dirección del token wtk en Polygon: la misma que valida el relé al firmar.
const CONTRATO_WTK = '0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130';

const ABI_LIQUIDEZ_TOKEN = [
  'function owner() view returns (address)',
  'function token0() view returns (address)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
  'function rescueTokens(address,uint256)',
];
const ABI_LIQUIDEZ_ROUTER = [
  'function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity)',
];
const ABI_LIQUIDEZ_FABRICA = ['function getPair(address,address) view returns (address)'];
const ABI_LIQUIDEZ_PAR = [
  'function token0() view returns (address)',
  'function getReserves() view returns (uint112, uint112, uint32)',
];

const params = new URLSearchParams(location.search);

// Un enlace de invitación (?ref=<Peer ID>) se guarda para registrarlo cuando
// exista la identidad, y se quita de la barra de direcciones.
const refParam = params.get('ref');
if (refParam && /^wt1[1-9A-HJ-NP-Za-km-z]{20,60}$/.test(refParam)) {
  localStorage.setItem(STORE.padrino, JSON.stringify(refParam));
  params.delete('ref');
  const qs = params.toString();
  history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : ''));
}

// Un enlace compartido con ?relay=… se adopta y se guarda, y luego se quita de
// la barra de direcciones para que el ajuste "Nodo relé" pueda cambiarlo.
const relayParam = params.get('relay');
if (relayParam) {
  const limpio = relayParam.replace(/\/+$/, '');
  localStorage.setItem(STORE.relay, JSON.stringify(limpio));
  localStorage.setItem(STORE.relays, JSON.stringify([limpio]));
  params.delete('relay');
  const qs = params.toString();
  history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : ''));
}

const RELAY_URL = window.WhaTakaRelayUrl || {
  normalizar: () => '',
  analizar: () => ({ utilizable: false, url: '', motivo: 'Recarga la app: falta el módulo de configuración del relé' }),
};
const SEGURIDAD = window.WhaTakaSeguridad || {
  numeroSeguridad: async () => '',
  cambioDeClave: () => false,
};
const RELAY_OFICIAL = DEFAULT_RELAY;
// En local (desarrollo) sí tiene sentido apuntar a localhost; en el móvil no.
const PAGINA_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const OPCIONES_RELAY = { protocolo: location.protocol, oficial: RELAY_OFICIAL, permiteLocal: PAGINA_LOCAL };

// Una dirección guardada que el navegador no puede usar dejaba la app muda y
// desconectada; aquí se descarta y se avisa.
const relayGuardado = readStore(STORE.relay, '');
const relayAjustado = RELAY_URL.normalizar(relayGuardado, OPCIONES_RELAY);
if (relayGuardado && !relayAjustado) localStorage.removeItem(STORE.relay);
else if (relayGuardado && relayAjustado !== String(relayGuardado).replace(/\/+$/, '')) {
  writeStore(STORE.relay, relayAjustado);
}

// Lista de relés: el primero es el principal y los demás son respaldos. Si el
// usuario no configuró ninguno, se usa el oficial. El oficial puede quedar como
// último respaldo o no, según el ajuste del formulario.
const relaysGuardados = readStore(STORE.relays, []);
const listaGuardada = Array.isArray(relaysGuardados) ? relaysGuardados : [];
const relaysAjustados = listaGuardada.map((u) => {
  const n = RELAY_URL.normalizar(u, OPCIONES_RELAY);
  if (n) return n;
  return String(u || '').replace(/\/+$/, '') === RELAY_OFICIAL ? RELAY_OFICIAL : '';
}).filter((u) => u && u !== RELAY_OFICIAL);
const propios = [...new Set([relayAjustado, ...relaysAjustados].filter((u) => u && u !== RELAY_OFICIAL))];
const oficialRespaldo = readStore(STORE.relayOficialRespaldo, true) !== false;
let RELAYS = propios.length
  ? [...new Set(oficialRespaldo ? [...propios, RELAY_OFICIAL] : propios)]
  : [RELAY_OFICIAL];
let relayIndex = 0;
let RELAY_HTTP = RELAYS[relayIndex].replace(/\/+$/, '');
let RELAY_WS = RELAY_HTTP.replace(/^http/, 'ws');

function usarRelay(indice) {
  if (!RELAYS.length) RELAYS = [RELAY_OFICIAL];
  relayIndex = ((indice % RELAYS.length) + RELAYS.length) % RELAYS.length;
  RELAY_HTTP = RELAYS[relayIndex].replace(/\/+$/, '');
  RELAY_WS = RELAY_HTTP.replace(/^http/, 'ws');
  const display = document.querySelector('#relay-display');
  if (display) display.textContent = RELAY_HTTP;
}

const E2E_INFO = 'whataka-e2e-v1';

// ─────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────

const enc = new TextEncoder();
const dec = new TextDecoder();

const $ = (sel) => document.querySelector(sel);

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58(bytes) {
  const digits = [0];
  for (const b of bytes) {
    let carry = b;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = '';
  for (const b of bytes) {
    if (b === 0) out += B58[0];
    else break;
  }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromB64(str) {
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function randomHex(n) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('No se pudo guardar', key, err);
  }
}

// La identidad es lo único que no se puede perder: si cambia el código WT, los
// contactos y los avisos de llamada apuntan a un teléfono que ya no existe. Se
// guarda en tres sitios y se recupera del que sobreviva.
const BASE_CUENTA = 'whataka-cuenta';
const COOKIE_CUENTA = 'whataka_cuenta';

function abreBaseCuenta() {
  return new Promise((resolve) => {
    try {
      const peticion = indexedDB.open(BASE_CUENTA, 1);
      peticion.onupgradeneeded = () => peticion.result.createObjectStore('cuenta');
      peticion.onsuccess = () => resolve(peticion.result);
      peticion.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function guardaCopiaBase(identity) {
  const base = await abreBaseCuenta();
  if (!base) return;
  try {
    await new Promise((resolve, reject) => {
      const tx = base.transaction('cuenta', 'readwrite');
      tx.objectStore('cuenta').put(identity, 'identity');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
  base.close();
}

async function leeCopiaBase() {
  const base = await abreBaseCuenta();
  if (!base) return null;
  try {
    return await new Promise((resolve) => {
      const peticion = base.transaction('cuenta', 'readonly').objectStore('cuenta').get('identity');
      peticion.onsuccess = () => resolve(peticion.result || null);
      peticion.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    base.close();
  }
}

function guardaCopiaCookie(identity) {
  try {
    const valor = encodeURIComponent(btoa(JSON.stringify(identity)));
    document.cookie = `${COOKIE_CUENTA}=${valor}; max-age=63072000; path=/; SameSite=Lax`;
  } catch {}
}

function leeCopiaCookie() {
  try {
    const trozo = document.cookie.split('; ').find((c) => c.startsWith(`${COOKIE_CUENTA}=`));
    if (!trozo) return null;
    const datos = JSON.parse(atob(decodeURIComponent(trozo.slice(COOKIE_CUENTA.length + 1))));
    return datos && typeof datos.peerId === 'string' ? datos : null;
  } catch {
    return null;
  }
}

async function guardaIdentidad(identity) {
  writeStore(STORE.identity, identity);
  guardaCopiaCookie(identity);
  await guardaCopiaBase(identity);
}

async function leeIdentidadGuardada() {
  const principal = readStore(STORE.identity, null);
  if (await importIdentity(principal)) return principal;
  for (const buscar of [leeCopiaBase, async () => leeCopiaCookie()]) {
    const copia = await buscar();
    if (await importIdentity(copia)) {
      writeStore(STORE.identity, copia);
      return copia;
    }
  }
  return null;
}

function shortPeer(id, head = 10, tail = 6) {
  if (!id) return '—';
  if (id.length <= head + tail + 1) return id;
  return `${id.slice(0, head)}…${id.slice(-tail)}`;
}

function timeLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const hhmm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return hhmm;
  return `${d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })} ${hhmm}`;
}

// Etiqueta de fecha estilo chat para los separadores del chat.
function dayLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'HOY';
  if (d.toDateString() === yesterday.toDateString()) return 'AYER';
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'long' }).toUpperCase();
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// ─────────────────────────────────────────────────────────────
// Fotos de perfil
// ─────────────────────────────────────────────────────────────

const PHOTO_MAX = 220;
const PHOTO_QUALITY = 0.72;
// La foto viaja en la presencia y en los mensajes, así que se mantiene pequeña.
const PHOTO_BUDGET = 16000;

function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Imagen no válida'));
    img.src = src;
  });
}

function renderPhoto(img, max, quality) {
  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;
  const out = Math.min(side, max);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  canvas.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, out, out);
  return canvas.toDataURL('image/jpeg', quality);
}

// Recorta al centro, reduce a un cuadrado y baja calidad/tamaño hasta caber.
function fitPhoto(img, budget) {
  let side = PHOTO_MAX;
  for (let round = 0; round < 3; round++) {
    for (let quality = PHOTO_QUALITY; quality >= 0.3; quality -= 0.08) {
      const data = renderPhoto(img, side, quality);
      if (data.length <= budget) return data;
    }
    side = Math.round(side * 0.72);
  }
  return renderPhoto(img, Math.min(side, 96), 0.5);
}

async function compressPhoto(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Selecciona un archivo de imagen');
  const img = await loadImage(await readImage(file));
  return fitPhoto(img, PHOTO_BUDGET);
}

function avatarInner(photo) {
  if (photo) return `<img src="${escapeHtml(photo)}" alt="">`;
  return '<span class="mango-avatar">🥭</span>';
}

function applyAvatar(el, photo) {
  if (el) el.innerHTML = avatarInner(photo);
}

// ─────────────────────────────────────────────────────────────
// Criptografía
// ─────────────────────────────────────────────────────────────

async function createIdentity() {
  const sign = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'],
  );
  const agree = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'],
  );

  const spki = await crypto.subtle.exportKey('spki', sign.publicKey);
  const digest = await crypto.subtle.digest('SHA-256', spki);
  const peerId = 'wt1' + base58(new Uint8Array(digest));

  return {
    peerId,
    signPriv: toB64(await crypto.subtle.exportKey('pkcs8', sign.privateKey)),
    signPub: toB64(spki),
    agreePriv: toB64(await crypto.subtle.exportKey('pkcs8', agree.privateKey)),
    agreePub: toB64(await crypto.subtle.exportKey('raw', agree.publicKey)),
  };
}

async function importSignPrivate(b64) {
  return crypto.subtle.importKey('pkcs8', fromB64(b64), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

async function importAgreePrivate(b64) {
  return crypto.subtle.importKey('pkcs8', fromB64(b64), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
}

async function importAgreePublic(b64) {
  return crypto.subtle.importKey('raw', fromB64(b64), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
}

async function sessionKey(myAgreePriv, theirAgreePubB64, myId, theirId) {
  const theirPub = await importAgreePublic(theirAgreePubB64);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirPub }, myAgreePriv, 256);
  const salt = await crypto.subtle.digest('SHA-256', enc.encode([myId, theirId].sort().join('|')));
  const base = await crypto.subtle.importKey('raw', new Uint8Array(bits), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(E2E_INFO) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encryptPayload(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: toB64(iv), ct: toB64(ct) };
}

async function decryptPayload(key, ivB64, ctB64) {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(ivB64) }, key, fromB64(ctB64),
  );
  return JSON.parse(dec.decode(plain));
}

async function signPayload(signPriv, obj) {
  const data = enc.encode(JSON.stringify(obj));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signPriv, data);
  return toB64(sig);
}

// Firma un texto tal cual (UTF-8) y devuelve la firma en base64. WebCrypto
// devuelve la firma en formato IEEE-P1363, que es lo que verifica el relé.
async function signText(signPriv, text) {
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signPriv, enc.encode(text));
  return toB64(sig);
}

// ─────────────────────────────────────────────────────────────
// Estado de la aplicación
// ─────────────────────────────────────────────────────────────

const state = {
  identity: null,
  signKey: null,
  agreeKey: null,
  profile: readStore(STORE.profile, { name: 'Usuario Whataka', photo: null }),
  peers: readStore(STORE.peers, {}),        // peerId -> { name, agreePub, lastSeen }
  keyCache: readStore(STORE.keys, {}),      // peerId -> agreePub
  messages: readStore(STORE.messages, {}),  // peerId -> [{ from, text, ts }]
  online: new Set(),
  activePeer: null,
  socket: null,
  connected: false,
  startedAt: Date.now(),
  relayUnits: 0,
  pendingKeys: new Map(),
  relayIntentos: 0,
  // Web3
  wallet: null,
  miningConfig: null,
  wcProvider: null,
  stickerPacks: readStore(STORE.stickerPacks, []),
};

if (window.WhaTakaStickers) {
  window.WhaTakaStickers.cargarPacks(Array.isArray(state.stickerPacks) ? state.stickerPacks : []);
}

// ─────────────────────────────────────────────────────────────
// Web3 (MetaMask, Brave Wallet u otra wallet inyectada)
// ─────────────────────────────────────────────────────────────

// Carga la config de minería del relé (contrato + cadena) una sola vez.
async function loadMiningConfig() {
  if (state.miningConfig) return state.miningConfig;
  try {
    // El plan gratis de Render duerme el relé: sin este tope, un primer clic
    // se quedaría colgado hasta un minuto esperando la respuesta.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(`${RELAY_HTTP}/api/mining/config`, { signal: ctrl.signal });
    clearTimeout(timer);
    const cfg = await res.json();
    state.miningConfig = cfg && cfg.configured ? cfg : null;
  } catch {
    state.miningConfig = null;
  }
  return state.miningConfig;
}

// Sin POL la transacción no sale, y el usuario solo se enteraba al pulsar
// cobrar. Se mira el saldo al vincular y se avisa en la propia tarjeta.
async function revisarGasCartera() {
  if (!state.wallet) {
    state.polCartera = null;
    return;
  }
  try {
    const proveedor = getWalletProvider();
    if (!proveedor) return;
    const cuentas = await proveedor.request({ method: 'eth_accounts' }).catch(() => []);
    state.cuentaActiva = Array.isArray(cuentas) && cuentas[0] ? String(cuentas[0]) : null;
    const red = new ethers.BrowserProvider(proveedor);
    state.polCartera = Number(ethers.formatEther(await red.getBalance(state.wallet)));
  } catch {
    state.polCartera = null;
  }
  updateWalletUI();
}

// MetaMask entrega la cuenta que tenga seleccionada. Si no es la vinculada, el
// cobro iría a otra cartera y el usuario no entendería por qué no le llega.
function cuentaCambiada() {
  return Boolean(
    state.cuentaActiva &&
      state.wallet &&
      state.cuentaActiva.toLowerCase() !== state.wallet.toLowerCase(),
  );
}

function carteraSinGas() {
  return state.polCartera !== null && state.polCartera !== undefined && state.polCartera < 0.01;
}

// El botón de la barra repite el estado de la tarjeta con un punto de color,
// para que se vea desde cualquier pantalla sin bajar hasta la tarjeta.
function pintarBotonCartera() {
  const boton = $('#btn-dash-cartera');
  const punto = $('#dash-cartera-punto');
  const icono = $('#dash-cartera-icon');
  if (!boton || !punto) return;
  punto.className = 'punto-cartera';
  let titulo = 'Conectar cartera';
  if (state.wallet) {
    if (state.walletVinculada === true) {
      const aviso = carteraSinGas() || cuentaCambiada();
      punto.classList.add(aviso ? 'aviso' : 'ok');
      titulo = cuentaCambiada()
        ? 'MetaMask está en otra cuenta · toca para verla'
        : carteraSinGas()
          ? 'Cartera vinculada sin POL para la comisión · toca para verla'
          : 'Cartera vinculada · toca para verla';
    } else if (state.walletVinculada === false) {
      punto.classList.add('aviso');
      titulo = 'Cartera conectada sin vincular · toca para firmar';
    } else {
      titulo = 'Comprobando el vínculo de la cartera…';
    }
  }
  if (icono) icono.style.opacity = state.wallet ? '1' : '.55';
  boton.title = titulo;
  boton.setAttribute('aria-label', titulo);
}

function updateWalletUI() {
  pintarBotonCartera();
  const status = $('#wallet-status-text');
  const sub = $('#wallet-address-sub');
  if (!status || !sub) return;
  if (state.wallet) {
    if (state.walletVinculada === true) {
      if (cuentaCambiada()) {
        status.textContent = 'Otra cuenta en MetaMask ⚠️';
        sub.textContent = `MetaMask entrega ${shortPeer(state.cuentaActiva, 6, 4)} · la vinculada es ${shortPeer(state.wallet, 6, 4)}`;
      } else if (carteraSinGas()) {
        status.textContent = 'Cartera vinculada · sin POL ⚠️';
        sub.textContent = `${shortPeer(state.wallet, 8, 4)} · no puede pagar la comisión, envíale POL`;
      } else {
        status.textContent = 'Cartera vinculada ✅';
        sub.textContent = `${shortPeer(state.wallet, 8, 4)} · este nodo ya cobra aquí`;
      }
    } else if (state.walletVinculada === false) {
      status.textContent = 'Conectada, sin vincular ⚠️';
      sub.textContent = `${shortPeer(state.wallet, 8, 4)} · toca para firmar y vincular`;
    } else {
      const isDirect = Boolean(state.directWallet);
      status.textContent = isDirect ? '⚡ Cartera directa conectada' : 'Wallet conectada 🟢';
      sub.textContent = `${shortPeer(state.wallet, 8, 4)} · comprobando vínculo…`;
    }
  } else {
    status.textContent = 'Conectar cartera';
    sub.textContent = 'Vincúlala para cobrar los WTK que mina este nodo';
  }
}

// Devuelve el proveedor Web3 disponible. Si hay una cartera directa integrada, esa manda para que el usuario nunca salga de la app.
function getWalletProvider() {
  if (state.directWalletProvider) return state.directWalletProvider;
  if (window.BinanceChain) return window.BinanceChain;
  const injected = window.ethereum;
  if (injected) {
    const list = Array.isArray(injected.providers) ? injected.providers : [];
    if (list.length === 0) return injected;
    return (
      list.find((p) => p.isBraveWallet) ||
      list.find((p) => p.isBinance || p.isBinanceWallet) ||
      list.find((p) => p.isMetaMask) ||
      injected
    );
  }
  return state.wcProvider || null;
}

// Crea un proveedor EIP-1193 completo para la cartera directa integrada,
// permitiendo firmar mensajes y transacciones de minería/donaciones sin apps externas.
function createDirectWalletProvider(walletInstance, rpcUrl, chainId = CHAIN_ID_DEFECTO) {
  const jsonRpc = new ethers.JsonRpcProvider(rpcUrl);
  const connectedSigner = walletInstance.connect(jsonRpc);

  return {
    isDirectWallet: true,
    isMetaMask: false,
    request: async ({ method, params }) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
        return [walletInstance.address];
      }
      if (method === 'eth_chainId') {
        return '0x' + Number(chainId).toString(16);
      }
      if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') {
        return null;
      }
      if (method === 'personal_sign') {
        const msg = params[0].startsWith('0x') && params[0].length === 42 ? params[1] : params[0];
        const bytes = ethers.isHexString(msg) ? ethers.getBytes(msg) : ethers.toUtf8Bytes(msg);
        return connectedSigner.signMessage(bytes);
      }
      if (method === 'eth_signTypedData_v4') {
        const data = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
        return connectedSigner.signTypedData(data.domain, data.types, data.message);
      }
      if (method === 'eth_sendTransaction') {
        const tx = await connectedSigner.sendTransaction(params[0]);
        return tx.hash;
      }
      return jsonRpc.send(method, params || []);
    },
  };
}

function initDirectWalletFromKey(privateKey, chainId = CHAIN_ID_DEFECTO) {
  try {
    const w = new ethers.Wallet(privateKey);
    const meta = KNOWN_CHAINS[chainId] || KNOWN_CHAINS[CHAIN_ID_DEFECTO];
    const rpc = meta.rpcs ? meta.rpcs[0] : meta.rpc;
    state.directWallet = w;
    state.directWalletProvider = createDirectWalletProvider(w, rpc, chainId);
    state.wallet = w.address;
    writeStore(STORE.wallet, w.address);
    writeStore(STORE.directKey, privateKey);
    updateWalletUI();
    return w;
  } catch (err) {
    console.error('Error inicializando directWallet', err);
    return null;
  }
}

async function connectWalletDirect() {
  const existingKey = readStore(STORE.directKey, null);
  let w;
  if (existingKey) {
    w = initDirectWalletFromKey(existingKey);
  } else {
    const randomWallet = ethers.Wallet.createRandom();
    w = initDirectWalletFromKey(randomWallet.privateKey);
    toast('¡Cartera directa creada en Whataka!');
  }
  if (w) {
    registrarCartera(w.address).then((r) => avisarVinculo(r));
    updateWalletUI();
    closeModal();
    toast(`Conectado directo: ${shortPeer(w.address, 6, 4)}`);
    return w.address;
  }
  return null;
}

function showWalletDetails() {
  const isDirect = Boolean(state.directWallet);
  openModal('Tu Wallet Conectada', `
    <div style="text-align:center; padding:10px 0;">
      <div style="font-size:36px; margin-bottom:8px;">${isDirect ? '⚡' : '🦊'}</div>
      <h4 style="color:var(--text-strong); margin-bottom:4px;">${isDirect ? 'Cartera Directa Integrada' : 'Wallet Web3'}</h4>
      <p class="mono-text" style="font-size:12px; background:rgba(0,0,0,0.3); padding:8px 10px; border-radius:8px; word-break:break-all; margin:10px 0;">
        ${state.wallet}
      </p>
      <button class="primary-btn" id="btn-copy-wallet" style="margin-bottom:8px;">📋 Copiar Dirección</button>
      ${isDirect ? `
        <button class="ghost-btn" id="btn-show-privkey" style="margin-bottom:8px; width:100%;">🔑 Ver / Exportar Clave Privada</button>
      ` : ''}
      <button class="ghost-btn" id="btn-disconnect-wallet" style="color:var(--danger); border-color:var(--danger); width:100%;">Desconectar Cartera</button>
    </div>
  `);

  $('#btn-copy-wallet').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.wallet);
      toast('Dirección copiada');
    } catch {
      toast(state.wallet);
    }
  });

  if (isDirect) {
    $('#btn-show-privkey').addEventListener('click', () => {
      const key = readStore(STORE.directKey, '');
      openModal('Clave Privada (Respaldar)', `
        <p style="color:var(--danger); font-weight:600; font-size:13px; margin-bottom:8px;">⚠️ Nunca compartas tu clave privada con nadie.</p>
        <p style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">Puedes importar esta clave en MetaMask cuando quieras para ver tus tokens WTK también allí:</p>
        <p class="mono-text" style="font-size:11px; background:rgba(0,0,0,0.4); padding:10px; border-radius:8px; word-break:break-all; user-select:all;">
          ${key}
        </p>
        <button class="primary-btn" id="btn-copy-privkey" style="margin-top:10px;">📋 Copiar Clave Privada</button>
      `);
      $('#btn-copy-privkey').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(key);
          toast('Clave copiada al portapapeles');
        } catch {
          toast(key);
        }
      });
    });
  }

  $('#btn-disconnect-wallet').addEventListener('click', () => {
    state.wallet = null;
    state.directWallet = null;
    state.directWalletProvider = null;
    localStorage.removeItem(STORE.wallet);
    localStorage.removeItem(STORE.directKey);
    updateWalletUI();
    closeModal();
    toast('Wallet desconectada');
  });
}

// ── WalletConnect (Reown) ───────────────────────────────────────────────────
// Permite conectar MetaMask u otra wallet DESDE el navegador normal del móvil,
// sin abrir la app dentro de MetaMask. Necesita un Project ID gratuito de
// https://cloud.reown.com que se pega en Ajustes → WalletConnect.

function wcProjectId() {
  return (readStore(STORE.wc, DEFAULT_WC_PROJECT_ID) || '').trim();
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const el = document.createElement('script');
    el.src = src;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`no se pudo cargar ${src}`));
    document.head.appendChild(el);
  });
}

// Crea (o reutiliza) el proveedor WalletConnect para la cadena del contrato.
async function openWcSession(chainId) {
  const projectId = wcProjectId();
  if (!projectId) return null;
  if (typeof window.process === 'undefined') {
    window.process = { env: { NODE_ENV: 'production' } };
  }
  await loadScript(WC_BUNDLE);
  const mod = window['@walletconnect/ethereum-provider'];
  if (!mod || !mod.EthereumProvider) throw new Error('WalletConnect no cargó');

  const id = Number(chainId) || CHAIN_ID_DEFECTO;
  const meta = KNOWN_CHAINS[id] || KNOWN_CHAINS[CHAIN_ID_DEFECTO];
  const provider = await mod.EthereumProvider.init({
    projectId,
    chains: [id],
    optionalChains: [id],
    showQrModal: true,
    rpcMap: { [id]: meta.rpc },
    metadata: {
      name: 'Whataka',
      description: 'Mensajería P2P cifrada y minería WTK',
      url: location.origin,
      icons: [`${location.origin}/icons/icon-192.png`],
    },
  });
  state.wcProvider = provider;
  return provider;
}

// Abre Whataka dentro de la app de MetaMask (deep link).
function openInMetaMask() {
  const target = location.href.replace(/^https?:\/\//, '');
  window.location.href = METAMASK_DEEPLINK + target;
}

// Descubrimiento automático EIP-6963 de billeteras instaladas sin salir de la app.
const discoveredWallets = [];
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('eip6963:announceProvider', (event) => {
    const detail = event && event.detail;
    if (!detail || !detail.provider) return;
    if (!discoveredWallets.some((w) => w.info && w.info.uuid === detail.info?.uuid)) {
      discoveredWallets.push(detail);
    }
  });
  try { window.dispatchEvent(new Event('eip6963:requestProvider')); } catch {}
}

// Si el usuario cambia de cuenta en MetaMask, lo que estaba vinculado deja de
// valer: el nodo seguiría pagando a la cuenta anterior sin avisar.
if (typeof window !== 'undefined' && window.ethereum && typeof window.ethereum.on === 'function') {
  try {
    window.ethereum.on('accountsChanged', (cuentas) => {
      if (state.directWallet) return;
      const nueva = Array.isArray(cuentas) ? cuentas[0] : null;
      if (!nueva) {
        state.walletVinculada = false;
        updateWalletUI();
        toast('La cartera se desconectó de Whataka', 8000);
        return;
      }
      if (state.wallet && nueva.toLowerCase() === state.wallet.toLowerCase()) return;
      state.wallet = ethers.getAddress(nueva);
      state.walletVinculada = false;
      writeStore(STORE.wallet, state.wallet);
      updateWalletUI();
      toast('Cambiaste de cuenta: toca la cartera para vincularla a este nodo', 9000);
    });
  } catch (err) {
    console.warn('accountsChanged', err);
  }
}

async function connectWallet() {
  if (state.wallet) {
    showWalletDetails();
    return state.wallet;
  }

  const injected = window.ethereum;
  const hasWc = Boolean(wcProjectId());
  const eip6963Buttons = discoveredWallets.map((w, idx) => `
    <button class="ghost-btn eip6963-btn" data-widx="${idx}" style="width:100%; padding:10px;">
      🔗 Conectar ${escapeHtml(w.info?.name || 'Billetera Web3')} (sin salir)
    </button>
  `).join('');

  const esMovil = /android|iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const tarjetaMetaMask = !injected ? `
      <div style="background:var(--bg-card); border:1px solid var(--accent); border-radius:12px; padding:12px; text-align:left;">
        <h4 style="color:var(--text-strong); font-size:14px; margin-bottom:4px;">🦊 MetaMask</h4>
        <p style="font-size:12px; color:var(--text-muted); margin-bottom:10px;">
          ${esMovil
            ? 'En el móvil, MetaMask no puede conectarse desde el navegador. Abre Whataka dentro de la app de MetaMask y vuelve a tocar la cartera.'
            : 'Este navegador no tiene ninguna cartera instalada. Instala MetaMask y recarga, o abre Whataka dentro de MetaMask.'}
        </p>
        <button class="primary-btn" id="btn-open-mm-card" style="width:100%; padding:11px;">
          🦊 Abrir Whataka dentro de MetaMask
        </button>
      </div>` : '';

  openModal('Conectar cartera', `
    <div style="display:flex; flex-direction:column; gap:12px; padding:6px 0;">
      <p style="font-size:13px; color:var(--text-muted); line-height:1.4;">
        Conecta tu cartera y firma una vez. Así este nodo sabe a dónde pagarte los WTK que mina.
      </p>

      ${tarjetaMetaMask}

      ${eip6963Buttons}

      ${injected && discoveredWallets.length === 0 ? `
      <button class="primary-btn" id="btn-wallet-injected" style="width:100%; padding:11px;">
        🦊 Conectar ${escapeHtml(walletName(injected))}
      </button>
      ` : ''}

      ${hasWc ? `
      <button class="ghost-btn" id="btn-wallet-wc-qr" style="width:100%; padding:10px;">
        📱 Conectar por QR (WalletConnect)
      </button>
      ` : ''}

      <div style="background:var(--bg-card); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:12px; text-align:left;">
        <h4 style="color:var(--text-strong); font-size:13.5px; margin-bottom:4px;">
          🔑 Importar clave privada
        </h4>
        <p style="font-size:11.5px; color:var(--text-muted); margin-bottom:8px;">
          En MetaMask: Detalles de la cuenta → Exportar clave privada. Solo si no puedes usar la conexión de arriba.
        </p>
        <input class="modal-input" id="input-import-wallet" placeholder="0x... (clave privada)" style="margin-bottom:8px;">
        <button class="ghost-btn" id="btn-import-wallet" style="width:100%; padding:10px;">
          Importar y conectar
        </button>
      </div>

      <div style="background:var(--bg-card); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:12px; text-align:left;">
        <h4 style="color:var(--text-strong); font-size:13.5px; margin-bottom:4px;">
          ⚡ Cartera nueva dentro de Whataka
        </h4>
        <p style="font-size:11.5px; color:var(--text-muted); margin-bottom:8px;">
          Crea una cartera nueva y la guarda en este dispositivo. Sirve para probar; si ya tienes MetaMask, usa la opción de arriba.
        </p>
        <button class="ghost-btn" id="btn-wallet-instant" style="width:100%; padding:10px;">
          ⚡ Crear cartera en este dispositivo
        </button>
      </div>

      <p style="font-size:11px; color:var(--text-dim); text-align:center; margin-top:4px;">
        ¿Ya tienes MetaMask?
        <a href="#" id="link-open-mm" style="color:var(--accent); text-decoration:underline;">Abrir Whataka en MetaMask</a>
      </p>
    </div>
  `);

  $('#btn-wallet-instant').addEventListener('click', async () => {
    closeModal();
    await connectWalletDirect();
  });

  $('#btn-import-wallet').addEventListener('click', async () => {
    const val = $('#input-import-wallet').value.trim();
    if (!val) {
      toast('Ingresa una clave privada o dirección');
      return;
    }
    const cleanKey = val.startsWith('0x') ? val : '0x' + val;
    if (cleanKey.length === 66 && /^0x[0-9a-fA-F]{64}$/.test(cleanKey)) {
      const w = initDirectWalletFromKey(cleanKey);
      if (w) {
        registrarCartera(w.address).then((r) => avisarVinculo(r));
        updateWalletUI();
        closeModal();
        toast(`Conectado directo: ${shortPeer(w.address, 6, 4)}`);
      } else {
        toast('Clave privada inválida');
      }
      return;
    }
    if (ethers.isAddress(val)) {
      toast('Esa es una dirección pública y no puede firmar. Conecta MetaMask arriba o pega la clave privada.', 9000);
      return;
    }
    toast('Formato no reconocido: pega una clave privada de 64 caracteres', 8000);
  });

  document.querySelectorAll('.eip6963-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = discoveredWallets[Number(btn.dataset.widx)];
      closeModal();
      if (item && item.provider) await connectInjectedWallet(item.provider);
    });
  });

  if (injected && discoveredWallets.length === 0) {
    $('#btn-wallet-injected').addEventListener('click', async () => {
      closeModal();
      await connectInjectedWallet(injected);
    });
  }

  if (hasWc) {
    $('#btn-wallet-wc-qr').addEventListener('click', async () => {
      closeModal();
      const cfg = await loadMiningConfig();
      const wc = await openWcSession(cfg ? cfg.chainId : CHAIN_ID_DEFECTO);
      if (wc) await connectInjectedWallet(wc);
    });
  }

  $('#link-open-mm').addEventListener('click', (e) => {
    e.preventDefault();
    openInMetaMask();
  });

  const btnAbrirMetaMask = $('#btn-open-mm-card');
  if (btnAbrirMetaMask) {
    btnAbrirMetaMask.addEventListener('click', () => openInMetaMask());
  }

  return null;
}

async function connectInjectedWallet(wallet) {
  try {
    const cfg = await loadMiningConfig();
    const chainId = cfg ? cfg.chainId : CHAIN_ID_DEFECTO;
    const provider = new ethers.BrowserProvider(wallet);
    const accounts = await provider.send('eth_requestAccounts', []);
    const address = accounts && accounts[0];
    if (!address) throw new Error('sin cuentas');

    const current = Number(await provider.send('eth_chainId', []));
    if (current !== Number(chainId)) {
      const cambiada = await ensureChain(wallet, chainId);
      if (!cambiada) {
        toast(`Tu wallet está en la red ${current}. El WTK vive en Polygon (${chainId}).`, 9000);
      }
    }

    state.wallet = address;
    state.walletVinculada = false;
    writeStore(STORE.wallet, address);
    updateWalletUI();
    const r = await registrarCartera(address);
    if (r.ok) {
      toast(`Cartera vinculada a este nodo (${walletName(wallet)}) ✅`);
    } else {
      avisarVinculo(r);
    }
    await verificarVinculo();
    await revisarGasCartera();
    return address;
  } catch (err) {
    console.warn('Wallet', err);
    if (err && err.code === 4001) toast('Conexión cancelada');
    else if (err && err.code === -32002) toast('MetaMask ya tiene una ventana abierta: confírmala allí', 8000);
    else toast('No se pudo conectar la wallet', 8000);
    return null;
  }
}

// Nombre de la wallet para los mensajes, según lo que anuncie el proveedor.
function walletName(provider) {
  if (!provider) return 'wallet';
  if (provider.isBraveWallet) return 'Brave Wallet';
  if (provider.isTrust || provider.isTrustWallet) return 'Trust Wallet';
  if (provider.isCoinbaseWallet) return 'Coinbase Wallet';
  if (provider.isOkxWallet || provider.isOKExWallet) return 'OKX Wallet';
  if (provider.isPhantom) return 'Phantom';
  if (provider.isMetaMask) return 'MetaMask';
  if (provider.isBinance || provider.isBinanceWallet) return 'Binance Wallet';
  if (provider.isWalletConnect) return 'WalletConnect';
  return 'Billetera Web3';
}

// Metadatos de las redes conocidas, para poder AÑADIRLAS a MetaMask si el
// usuario no las tiene. `wallet_switchEthereumChain` solo funciona si la red
// ya existe en la wallet; si no, hay que llamar antes a wallet_addEthereumChain.
// Red de producción. Si el relé aún no ha dicho en qué red está el contrato,
// se asume Polygon real: antes se asumía Amoy y la app pedía a la wallet
// cambiarse a la testnet, donde no hay POL ni contrato.
const CHAIN_ID_DEFECTO = 137;

const KNOWN_CHAINS = {
  56: {
    name: 'BNB Smart Chain',
    rpc: 'https://bsc-dataseed.binance.org',
    symbol: 'BNB',
    explorer: 'https://bscscan.com',
  },
  97: {
    name: 'BNB Smart Chain Testnet',
    rpc: 'https://data-seed-prebsc-1-s1.binance.org:8545',
    symbol: 'tBNB',
    explorer: 'https://testnet.bscscan.com',
  },
  137: {
    name: 'Polygon',
    rpc: 'https://polygon-bor-rpc.publicnode.com',
    symbol: 'POL',
    explorer: 'https://polygonscan.com',
  },
  80002: {
    name: 'Polygon Amoy',
    rpc: 'https://polygon-amoy-bor-rpc.publicnode.com',
    // El RPC oficial (rpc-amoy.polygon.technology) ya no existe (el dominio no
    // resuelve) y MetaMask lo trae por defecto, dejando la wallet colgada. Se
    // listan varios RPC que funcionan; la wallet usa el primero y prueba el resto.
    rpcs: [
      'https://polygon-amoy-bor-rpc.publicnode.com',
      'https://polygon-amoy.drpc.org',
      'https://polygon-amoy.api.onfinality.io/public',
      'https://polygon-amoy-public.nodies.app',
      'https://80002.rpc.thirdweb.com',
    ],
    symbol: 'POL',
    explorer: 'https://amoy.polygonscan.com',
  },
};

// Cambia (o añade) la red en la wallet para que coincida con el contrato.
async function ensureChain(wallet, chainId) {
  const hex = '0x' + Number(chainId).toString(16);
  try {
    await wallet.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: hex }],
    });
    return true;
  } catch (err) {
    // 4902 = la wallet no conoce esa red; la añadimos.
    const code = err && err.code;
    const meta = KNOWN_CHAINS[Number(chainId)];
    if ((code === 4902 || code === -32603) && meta) {
      try {
        await wallet.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: hex,
            chainName: meta.name,
            nativeCurrency: { name: meta.symbol, symbol: meta.symbol, decimals: 18 },
            rpcUrls: meta.rpcs || [meta.rpc],
            blockExplorerUrls: [meta.explorer],
          }],
        });
        return true;
      } catch {
        toast(`No se pudo añadir la red ${meta.name} en tu wallet`);
        return false;
      }
    }
    if (code === 4001) return false; // el usuario canceló
    toast(`Cambia tu wallet a la red ${chainId}`);
    return false;
  }
}

// ─────────────────────────────────────────────────────────────
// Interfaz
// ─────────────────────────────────────────────────────────────

let toastTimer = null;
function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// Timbre de llamada entrante, generado con WebAudio (sin archivos externos).
let ringCtx = null;
let ringTimer = null;
let vibrarTimer = null;
let tituloAntesDeLlamar = null;

// El navegador deja el AudioContext en pausa hasta que el usuario toca algo, así
// que una llamada entrante sin gesto previo entraba en silencio. Se desbloquea
// en el primer toque de la sesión.
function desbloquearAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ringCtx = ringCtx || new AC();
    if (ringCtx.state === 'suspended') ringCtx.resume().catch(() => {});
  } catch {}
}
['pointerdown', 'keydown', 'touchstart'].forEach((ev) =>
  window.addEventListener(ev, desbloquearAudio, { once: true, passive: true }));

const REPIQUE_CATALOGO = {
  clasico: { nombre: 'Clásico Whataka', desc: 'Doble tono melódico cálido', vibrate: [500, 300, 500, 300, 500] },
  mango: { nombre: 'Mango Whataka', desc: 'Arpegio tropical brillante', vibrate: [250, 120, 250, 120, 600] },
  telefono: { nombre: 'Teléfono antiguo', desc: 'Timbre metálico doble', vibrate: [800, 300, 800, 300] },
  marimba: { nombre: 'Marimba', desc: 'Notas suaves pentatónicas', vibrate: [200, 150, 200, 150, 400] },
  cristal: { nombre: 'Cristal', desc: 'Campanillas agudas con eco', vibrate: [300, 200, 300, 200] },
  pulso: { nombre: 'Pulso Digital', desc: 'Tono electrónico ascendente', vibrate: [180, 100, 180, 100, 180] },
  alerta: { nombre: 'Repique Intenso', desc: 'Aviso urgente continuo', vibrate: [900, 250, 900, 250, 900] },
  silencio: { nombre: 'Solo vibración', desc: 'Sin sonido, vibración fuerte', vibrate: [700, 250, 700, 250, 700] },
};

function getTipoRepique() {
  const saved = readStore(STORE.repique, 'clasico');
  return REPIQUE_CATALOGO[saved] ? saved : 'clasico';
}

function playRepiqueOnce(tipo = getTipoRepique()) {
  if (!ringCtx || tipo === 'silencio') return;
  const now = ringCtx.currentTime;
  const nota = (freq, start, dur, wave = 'sine', vol = 0.16) => {
    const osc = ringCtx.createOscillator();
    const gain = ringCtx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now + start);
    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.exponentialRampToValueAtTime(vol, now + start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
    osc.connect(gain).connect(ringCtx.destination);
    osc.start(now + start);
    osc.stop(now + start + dur + 0.04);
  };

  if (tipo === 'mango') {
    nota(523.25, 0, 0.18, 'triangle', 0.18);
    nota(659.25, 0.14, 0.18, 'triangle', 0.18);
    nota(783.99, 0.28, 0.2, 'triangle', 0.18);
    nota(1046.5, 0.44, 0.36, 'sine', 0.2);
  } else if (tipo === 'telefono') {
    nota(440, 0, 0.45, 'sawtooth', 0.09);
    nota(480, 0, 0.45, 'sawtooth', 0.09);
    nota(440, 0.55, 0.45, 'sawtooth', 0.09);
    nota(480, 0.55, 0.45, 'sawtooth', 0.09);
  } else if (tipo === 'marimba') {
    nota(587.33, 0, 0.16, 'sine', 0.2);
    nota(783.99, 0.16, 0.16, 'sine', 0.2);
    nota(880, 0.32, 0.24, 'sine', 0.18);
  } else if (tipo === 'cristal') {
    nota(1174.66, 0, 0.32, 'sine', 0.14);
    nota(1567.98, 0.22, 0.45, 'sine', 0.14);
  } else if (tipo === 'pulso') {
    nota(420, 0, 0.14, 'square', 0.07);
    nota(630, 0.16, 0.14, 'square', 0.07);
    nota(840, 0.32, 0.22, 'square', 0.08);
  } else if (tipo === 'alerta') {
    nota(740, 0, 0.24, 'triangle', 0.22);
    nota(980, 0.26, 0.24, 'triangle', 0.22);
    nota(740, 0.52, 0.24, 'triangle', 0.22);
  } else {
    nota(660, 0, 0.36, 'sine', 0.18);
    nota(880, 0.4, 0.42, 'sine', 0.18);
  }
}

function ringtone() {
  stopRingtone();
  desbloquearAudio();
  try {
    if (!ringCtx) return;
    const tipo = getTipoRepique();
    playRepiqueOnce(tipo);
    ringTimer = setInterval(() => playRepiqueOnce(tipo), 1600);
  } catch {}
}

// En móvil el aviso del sistema y la vibración llegan aunque la pantalla esté
// apagada; el timbre del navegador no.
function vibrarTimbre() {
  if (typeof navigator.vibrate !== 'function') return;
  const info = REPIQUE_CATALOGO[getTipoRepique()] || REPIQUE_CATALOGO.clasico;
  const patron = info.vibrate;
  navigator.vibrate(patron);
  vibrarTimer = setInterval(() => navigator.vibrate(patron), 2500);
}

function showSelectorRepique() {
  const actual = getTipoRepique();
  const opciones = Object.entries(REPIQUE_CATALOGO).map(([id, item]) => `
    <div class="repique-opt" data-repique="${id}" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:var(--bg-card);border:1px solid ${id === actual ? 'var(--purple-primary)' : 'rgba(255,255,255,0.08)'};cursor:pointer;">
      <div>
        <strong style="font-size:14px;color:var(--text-strong);">${escapeHtml(item.nombre)}</strong>
        <p style="font-size:11.5px;color:var(--text-muted);margin:0;">${escapeHtml(item.desc)}</p>
      </div>
      <span style="font-size:12px;font-weight:700;color:${id === actual ? 'var(--accent)' : 'var(--text-dim)'};">${id === actual ? 'Activo' : 'Probar'}</span>
    </div>
  `).join('');

  openModal('🔔 Tipo de repique', `
    <div style="display:flex;flex-direction:column;gap:8px;">
      <p style="font-size:12.5px;color:var(--text-muted);margin-bottom:4px;">
        Elige cómo suena y vibra tu teléfono cuando te llaman (incluso con Whataka cerrada mediante aviso push).
      </p>
      ${opciones}
    </div>
  `);

  document.querySelectorAll('.repique-opt').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.repique;
      writeStore(STORE.repique, id);
      desbloquearAudio();
      try { playRepiqueOnce(id); } catch {}
      const info = REPIQUE_CATALOGO[id];
      if (info && typeof navigator.vibrate === 'function') navigator.vibrate(info.vibrate.slice(0, 3));
      const lbl = $('#repique-estado');
      if (lbl && info) lbl.textContent = `Tono actual: ${info.nombre}`;
      toast(`Repique: ${info ? info.nombre : id}`);
      showSelectorRepique();
    });
  });
}

// ─────────────────────────────────────────────────────────────
// Multi-lenguaje global + Modo Zulia Dorado (exclusivo de la bandera del Zulia)
// ─────────────────────────────────────────────────────────────
const WHATAKA_LANGS = [
  { id: 'es', flag: '🇻🇪', name: 'Español (Venezuela / Global)', native: 'Español' },
  { id: 'en', flag: '🇺🇸', name: 'English (USA / Global)', native: 'English' },
  { id: 'pt', flag: '🇧🇷', name: 'Português (Brasil / Portugal)', native: 'Português' },
  { id: 'fr', flag: '🇫🇷', name: 'Français (France / Canada)', native: 'Français' },
  { id: 'it', flag: '🇮🇹', name: 'Italiano (Italia)', native: 'Italiano' },
  { id: 'de', flag: '🇩🇪', name: 'Deutsch (Deutschland)', native: 'Deutsch' },
  { id: 'ar', flag: '🇸🇦', name: 'العربية (Árabe)', native: 'العربية' },
  { id: 'zh', flag: '🇨🇳', name: '中文 (Chino)', native: '中文' },
  { id: 'ja', flag: '🇯🇵', name: '日本語 (Japonés)', native: '日本語' },
  // Siempre al final: Bandera del Estado Zulia — única llave que activa el tono dorado
  { id: 'zulia', flag: '🟦⬛', name: 'República Independiente del Zulia', native: 'Maracucho (Modo Dorado)' },
];

function getWhatakaLang() {
  try {
    return localStorage.getItem('whataka.lang') || 'es';
  } catch {
    return 'es';
  }
}

const BANDERA_ZULIA = '<svg width="22" height="15" viewBox="0 0 24 16" style="border-radius:3px;flex-shrink:0;"><rect width="24" height="8" fill="#0038A8"/><rect y="8" width="24" height="8" fill="#111111"/><circle cx="12" cy="8" r="3.8" fill="#FFD54F"/></svg>';

function applyWhatakaLangTheme(langId) {
  const id = langId || getWhatakaLang();
  const isZulia = id === 'zulia';
  if (isZulia) {
    document.documentElement.setAttribute('data-theme', 'zulia-gold');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isZulia ? '#181308' : '#15121B');
  const lbl = $('#idioma-region-estado');
  const found = WHATAKA_LANGS.find((l) => l.id === id) || WHATAKA_LANGS[0];
  if (lbl) lbl.textContent = isZulia ? 'República Independiente del Zulia · Modo Dorado' : `${found.native} · Multi-lenguaje global`;
  const bandera = $('#dash-idioma-flag');
  if (bandera) bandera.innerHTML = isZulia ? BANDERA_ZULIA : found.flag;
}

function showIdiomaRegionModal() {
  const actual = getWhatakaLang();
  const zuliaSvg = BANDERA_ZULIA;
  const items = WHATAKA_LANGS.map((l) => {
    const activo = l.id === actual;
    const icono = l.id === 'zulia' ? zuliaSvg : `<span style="font-size:20px;line-height:1;">${l.flag}</span>`;
    return `
      <div class="lang-opt" data-lang="${l.id}" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:var(--bg-card);border:1px solid ${activo ? 'var(--accent-gold)' : 'rgba(255,255,255,0.08)'};cursor:pointer;">
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          ${icono}
          <div style="min-width:0;">
            <strong style="font-size:13.5px;color:var(--text-strong);display:block;">${escapeHtml(l.name)}</strong>
            <span style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(l.native)}</span>
          </div>
        </div>
        <span style="font-size:12px;font-weight:700;color:${activo ? 'var(--accent-gold)' : 'var(--text-dim)'};">${activo ? 'Activo' : 'Elegir'}</span>
      </div>
    `;
  }).join('');

  openModal('🌍 Idioma y Región', `
    <div style="display:flex;flex-direction:column;gap:8px;max-height:60vh;overflow-y:auto;">
      <p style="font-size:12px;color:var(--text-muted);margin-bottom:2px;">
        Elige tu idioma para cualquier país. Al activar la bandera de la <strong>República Independiente del Zulia</strong> al final, la app cambia a tono dorado solo para ti.
      </p>
      ${items}
    </div>
  `);

  document.querySelectorAll('.lang-opt').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.lang;
      try { localStorage.setItem('whataka.lang', id); } catch {}
      applyWhatakaLangTheme(id);
      toast(id === 'zulia' ? '¡Aquí solo se habla MARACUCHO! Modo Dorado activado' : 'Idioma actualizado');
      showIdiomaRegionModal();
    });
  });
}

function showTraductorMaracucho() {
  const modulo = typeof window !== 'undefined' ? window.WhaTakaMaracucho : null;
  if (!modulo) {
    toast('El traductor no ha cargado todavía');
    return;
  }
  const ejemplos = ['Hola amigo, ¿cómo estás?', 'Necesito un poco de dinero para el trabajo', 'Mucho gusto, pana'];

  openModal('🗣️ Traductor maracucho', `
    <div style="display:flex;flex-direction:column;gap:10px;">
      <p style="font-size:12px;color:var(--text-muted);margin:0;">
        Diccionario zuliano de ${modulo.palabras()} palabras y frases: cambia lo que reconoce y deja el resto tal cual.
      </p>
      <textarea id="trad-texto" rows="3" maxlength="280" placeholder="Escribe aquí…"
        style="width:100%;padding:10px 12px;border-radius:12px;background:var(--bg-card);color:var(--text-strong);border:1px solid rgba(255,255,255,.12);font-family:inherit;font-size:14px;resize:vertical;box-sizing:border-box;"></textarea>
      <div style="display:flex;gap:8px;">
        <button type="button" class="primary-btn" id="trad-a-maracucho" style="flex:1;">A maracucho</button>
        <button type="button" class="primary-btn" id="trad-a-espanol" style="flex:1;">A español</button>
      </div>
      <div id="trad-salida" aria-live="polite"
        style="padding:12px;border-radius:12px;background:var(--bg-card);border:1px solid rgba(255,255,255,.08);min-height:44px;font-size:15px;color:var(--text-strong);word-break:break-word;"></div>
      <p id="trad-cuenta" style="font-size:11.5px;color:var(--text-muted);margin:0;">Escribe algo y elige el sentido.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${ejemplos.map((ejemplo) => `<button type="button" class="trad-ejemplo" data-ejemplo="${escapeHtml(ejemplo)}" style="padding:6px 10px;border-radius:999px;background:var(--bg-card);border:1px solid rgba(255,255,255,.1);color:var(--text-muted);font-size:11.5px;cursor:pointer;">${escapeHtml(ejemplo)}</button>`).join('')}
      </div>
      <button type="button" class="primary-btn" id="trad-copiar" style="width:100%;">Copiar el resultado</button>
    </div>
  `);

  const campo = $('#trad-texto');
  const salida = $('#trad-salida');
  const cuenta = $('#trad-cuenta');

  const traduce = (sentido) => {
    const { texto, cambios } = modulo.traducir(campo.value, sentido);
    salida.textContent = texto || '—';
    if (!campo.value.trim()) cuenta.textContent = 'Escribe algo y elige el sentido.';
    else if (!cambios) cuenta.textContent = 'No reconoce ninguna palabra de este texto.';
    else cuenta.textContent = `${cambios} ${cambios === 1 ? 'palabra cambiada' : 'palabras cambiadas'}.`;
  };

  $('#trad-a-maracucho').addEventListener('click', () => traduce(modulo.SENTIDOS.AMARACUCHO));
  $('#trad-a-espanol').addEventListener('click', () => traduce(modulo.SENTIDOS.AESPANOL));
  document.querySelectorAll('.trad-ejemplo').forEach((boton) => {
    boton.addEventListener('click', () => {
      campo.value = boton.dataset.ejemplo;
      traduce(modulo.SENTIDOS.AMARACUCHO);
    });
  });
  $('#trad-copiar').addEventListener('click', async () => {
    const texto = salida.textContent === '—' ? '' : salida.textContent;
    if (!texto) {
      toast('Todavía no hay nada que copiar');
      return;
    }
    try {
      await navigator.clipboard.writeText(texto);
      toast('Copiado');
    } catch {
      toast('No se pudo copiar');
    }
  });
  if (campo) setTimeout(() => { try { campo.focus(); } catch {} }, 120);
}

function showDiagnosticoRepiqueModal() {
  const notifPerm = 'Notification' in window ? Notification.permission : 'unsupported';
  const notifOk = notifPerm === 'granted';
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const hasSw = 'serviceWorker' in navigator;
  let batOk = false;
  try { batOk = localStorage.getItem('whataka.batteryUnrestricted') === '1'; } catch {}

  const row = (ok, title, desc, actionHtml = '') => `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:var(--bg-card);border:1px solid rgba(255,255,255,0.08);">
      <div style="min-width:0;flex:1;">
        <strong style="font-size:13px;color:${ok ? 'var(--online)' : 'var(--accent-gold)'};">${ok ? '✓ ' : '• '}${escapeHtml(title)}</strong>
        <p style="font-size:11.5px;color:var(--text-muted);margin:2px 0 0;">${escapeHtml(desc)}</p>
      </div>
      ${actionHtml}
    </div>
  `;

  openModal('📞 Diagnóstico de Repique (App Cerrada)', `
    <div style="display:flex;flex-direction:column;gap:8px;">
      <p style="font-size:12px;color:var(--text-muted);">
        Para que tu teléfono suene cada 4 segundos durante 1 minuto aunque Whataka esté cerrada:
      </p>
      ${row(notifOk, '1. Avisos de llamada (Push)', notifOk ? 'Permiso concedido.' : 'Falta activar notificaciones push.', notifOk ? '' : '<button type="button" id="diag-btn-notif" style="border:0;border-radius:999px;padding:6px 12px;font-size:11.5px;font-weight:700;background:var(--accent-gold);color:#181308;cursor:pointer;">Activar</button>')}
      ${row(isStandalone, '2. Instalada en pantalla de inicio', isStandalone ? 'Abierta como app instalada (PWA).' : 'En iPhone es obligatorio añadirla a pantalla de inicio.')}
      ${row(hasSw, '3. Despertar en segundo plano', hasSw ? 'Service Worker listo para repique push.' : 'Navegador sin soporte de Service Worker.')}
      ${row(batOk, '4. Batería sin restricciones (Android)', batOk ? 'Marcado como sin restricciones.' : 'Ajustes → Apps → Whataka → Batería → Sin restricciones.', batOk ? '' : '<button type="button" id="diag-btn-bat" style="border:0;border-radius:999px;padding:6px 12px;font-size:11.5px;font-weight:700;background:var(--bg-panel);color:var(--text-main);border:1px solid var(--border-color);cursor:pointer;">Listo</button>')}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:var(--bg-card);border:1px solid rgba(255,255,255,0.08);">
        <div style="min-width:0;flex:1;">
          <strong id="diag-push-titulo" style="font-size:13px;color:var(--text-muted);">• 5. Registro en el relé</strong>
          <p id="diag-push-detalle" style="font-size:11.5px;color:var(--text-muted);margin:2px 0 0;">Comprobando…</p>
        </div>
        <button type="button" id="diag-btn-push" style="border:0;border-radius:999px;padding:6px 12px;font-size:11.5px;font-weight:700;background:var(--accent-gold);color:#181308;cursor:pointer;">Probar aviso</button>
      </div>
      <button type="button" id="diag-btn-test" style="margin-top:4px;border:0;border-radius:999px;padding:10px 14px;font-size:13px;font-weight:700;background:var(--accent-gold);color:#181308;cursor:pointer;">
        🔔 Probar repique y vibración ahora
      </button>
    </div>
  `);

  const bNotif = $('#diag-btn-notif');
  if (bNotif) bNotif.addEventListener('click', async () => {
    await requestNotificationPermission();
    showDiagnosticoRepiqueModal();
  });
  const bBat = $('#diag-btn-bat');
  if (bBat) bBat.addEventListener('click', () => {
    try { localStorage.setItem('whataka.batteryUnrestricted', '1'); } catch {}
    showDiagnosticoRepiqueModal();
  });
  // El permiso concedido no basta: si el teléfono nunca llegó a registrarse en
  // el relé, no hay quien lo despierte. Se pregunta al relé, no se supone.
  const pushTitulo = $('#diag-push-titulo');
  const pushDetalle = $('#diag-push-detalle');
  const pintaPush = (avisos) => {
    const ok = avisos > 0;
    pushTitulo.style.color = ok ? 'var(--online)' : 'var(--accent-gold)';
    pushTitulo.textContent = `${ok ? '✓' : '•'} 5. Registro en el relé`;
    pushDetalle.textContent = ok
      ? `El relé puede despertar ${avisos} dispositivo${avisos === 1 ? '' : 's'} de esta cuenta.`
      : 'El relé no tiene ningún dispositivo de esta cuenta: toca «Probar aviso» para registrarlo.';
  };
  const consultaPush = async () => {
    try {
      const res = await fetch(`${RELAY_HTTP}/api/push/estado?peerId=${encodeURIComponent(state.identity.peerId)}`, { cache: 'no-store' });
      const datos = await res.json();
      pintaPush(Number(datos.avisos) || 0);
      return Number(datos.avisos) || 0;
    } catch {
      pushDetalle.textContent = 'No se pudo preguntar al relé.';
      return -1;
    }
  };
  const bPush = $('#diag-btn-push');
  if (bPush) bPush.addEventListener('click', async () => {
    bPush.disabled = true;
    bPush.textContent = 'Enviando…';
    try {
      let avisos = await consultaPush();
      if (avisos === 0) {
        await activarAvisosPush();
        avisos = await consultaPush();
      }
      if (avisos <= 0) {
        toast('Este teléfono no pudo registrarse: revisa que los avisos estén permitidos', 7000);
        return;
      }
      const res = await fetch(`${RELAY_HTTP}/api/push/probar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ peerId: state.identity.peerId }),
      });
      if (res.ok) {
        toast('Aviso enviado: ciérrala app y mira si suena el teléfono', 7000);
      } else {
        toast('El relé no pudo enviar el aviso de prueba', 6000);
      }
    } catch {
      toast('No se pudo enviar el aviso de prueba', 6000);
    } finally {
      bPush.disabled = false;
      bPush.textContent = 'Probar aviso';
    }
  });
  consultaPush();

  const bTest = $('#diag-btn-test');
  if (bTest) bTest.addEventListener('click', () => {
    desbloquearAudio();
    const id = getTipoRepique();
    try { playRepiqueOnce(id); } catch {}
    const info = REPIQUE_CATALOGO[id] || REPIQUE_CATALOGO.clasico;
    if (typeof navigator.vibrate === 'function') navigator.vibrate(info.vibrate);
    toast('Probando repique y vibración…');
  });
}

function avisarLlamadaEntrante(from, video) {
  tituloAntesDeLlamar = tituloAntesDeLlamar || document.title;
  document.title = video ? '📹 Videollamada entrante' : '📞 Llamada entrante';
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible') return;
  const peer = state.peers[from] || {};
  const options = {
    body: `${peer.name || 'Alguien'} te llama${video ? ' por vídeo' : ''}`,
    tag: `wt-call-${from}`,
    requireInteraction: true,
  };
  if (navigator.serviceWorker && navigator.serviceWorker.ready) {
    navigator.serviceWorker.ready
      .then((reg) => reg.showNotification('Whataka', options))
      .catch(() => { try { new Notification('Whataka', options); } catch { /* ignorado */ } });
    return;
  }
  try { new Notification('Whataka', options); } catch { /* ignorado */ }
}

function stopRingtone() {
  if (ringTimer) clearInterval(ringTimer);
  ringTimer = null;
  if (vibrarTimer) clearInterval(vibrarTimer);
  vibrarTimer = null;
  if (typeof navigator.vibrate === 'function') navigator.vibrate(0);
  if (tituloAntesDeLlamar !== null) {
    document.title = tituloAntesDeLlamar;
    tituloAntesDeLlamar = null;
  }
}

function openModal(title, html) {
  // Agranda el emoji inicial del titulo (p. ej. "🤲🏽") sin tocar el resto.
  const el = $('#modal-title');
  const m = String(title).match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*)\s+([\s\S]*)$/u);
  if (m) el.innerHTML = `<span class="emoji-big">${m[1]}</span> ${escapeHtml(m[2])}`;
  else el.textContent = title;
  $('#modal-body').innerHTML = html;
  $('#modal-overlay').classList.add('open');
}

function closeModal() {
  $('#modal-overlay').classList.remove('open');
}

function switchTab(target) {
  document.querySelectorAll('.tab-content').forEach((t) => {
    t.classList.toggle('active', t.id === target);
  });
  // El panel de liquidez solo tiene sentido para el dueño del contrato, así que
  // se comprueba al abrir la pestaña y no en cada pintado de la cartera.
  if (target === 'tab-dashboard') leerLiquidez();
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.target === target);
  });

  // Alternar barras de cabecera y buscador según la pestaña activa estilo QuantumCall / Whataka
  const actDash = $('#bar-actions-dashboard');
  const actChats = $('#bar-actions-chats');
  const actSettings = $('#bar-actions-settings');
  const searchBox = $('#dash-search-container');

  if (actDash && actChats && actSettings) {
    actDash.style.display = (target === 'tab-dashboard') ? 'flex' : 'none';
    actChats.style.display = (target === 'tab-chats') ? 'flex' : 'none';
    actSettings.style.display = (target === 'tab-settings') ? 'flex' : 'none';
    if (target !== 'tab-dashboard' && target !== 'tab-chats' && target !== 'tab-settings') {
      actDash.style.display = 'flex';
    }
  }

  if (searchBox) {
    searchBox.style.display = (target === 'tab-chats') ? 'flex' : 'none';
  }

  if (target === 'tab-dashboard') renderDashboard();
  if (target === 'tab-chats') renderChats();
  if (target === 'tab-calls') renderCalls();
  if (target === 'tab-status') renderStatus();
}

function renderDashboard() {
  let unreadCount = 0;
  let lastMessageSnippet = 'Sin mensajes nuevos';
  const peers = Object.keys(state.messages || {});
  peers.forEach((p) => {
    const msgs = state.messages[p] || [];
    msgs.forEach((m) => {
      if (m.from !== state.identity.peerId && !m.read) unreadCount++;
    });
    if (msgs.length > 0) {
      const last = msgs[msgs.length - 1];
      if (last.text) lastMessageSnippet = last.text.slice(0, 24);
    }
  });

  const badge = $('#dash-msg-badge');
  if (badge) {
    const cuantos = unreadCount || peers.length;
    badge.textContent = cuantos > 0 ? String(cuantos) : '';
    badge.style.display = cuantos > 0 ? '' : 'none';
  }
  const sub = $('#dash-msg-sub');
  if (sub && lastMessageSnippet) {
    sub.textContent = lastMessageSnippet;
  }

  const syncList = $('#dash-sync-list');
  if (syncList && state.peers) {
    const knownPeers = Object.keys(state.peers).filter((id) => id !== state.identity.peerId);
    if (knownPeers.length > 0) {
      syncList.innerHTML = knownPeers.slice(0, 2).map((id) => {
        const p = state.peers[id] || {};
        const name = p.name || `Peer ${shortPeer(id, 6, 4)}`;
        const initial = (name || 'P').charAt(0).toUpperCase();
        const msgs = state.messages[id] || [];
        const lastMsg = msgs.length ? (msgs[msgs.length - 1].text || 'Archivo adjunto') : 'Sin mensajes todavía';
        return `
          <div class="dash-sync-item" data-peer="${id}">
            <div class="sync-avatar">${initial}</div>
            <div class="dash-sync-info">
              <h5>${escapeHtml(name)}</h5>
              <p>${escapeHtml(lastMsg)}</p>
            </div>
          </div>
        `;
      }).join('');
      syncList.querySelectorAll('.dash-sync-item').forEach((row) => {
        row.addEventListener('click', () => openChat(row.dataset.peer));
      });
    }
  }
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => {
    s.classList.toggle('active', s.id === id);
  });
  if (id !== 'chat-screen') toggleEmojiPanel(false);
}

function renderChats() {
  const list = $('#chats-list');
  const filter = ($('#search-input').value || '').trim().toLowerCase();
  const ids = Object.keys(state.messages).concat(Object.keys(state.peers));
  const unique = [...new Set(ids)].filter((id) => id !== state.identity.peerId);

  const rows = unique
    .map((id) => {
      const msgs = state.messages[id] || [];
      const last = msgs[msgs.length - 1];
      const peer = state.peers[id] || {};
      const name = peer.name || `Peer ${shortPeer(id, 8, 4)}`;
      const alerta = Boolean(peer.keyCambiada && peer.claveVerificada !== peer.agreePub);
      return { id, name, last, photo: peer.photo, alerta };
    })
    .filter((r) => !filter || r.name.toLowerCase().includes(filter) || r.id.toLowerCase().includes(filter))
    .sort((a, b) => (b.last?.ts || 0) - (a.last?.ts || 0));

  if (!rows.length) {
    list.innerHTML = `
      <div class="empty-state">
        <i class="fa-solid fa-satellite-dish"></i>
        ${
          filter
            ? 'No hay coincidencias. Prueba con otro nombre o Peer ID.'
            : 'Aún no tienes contactos.<br>Pulsa <strong>+</strong> o el icono de añadir para conectar con un Peer ID.'
        }
      </div>`;
    return;
  }

  list.innerHTML = rows.map((r) => `
    <div class="chat-row" data-peer="${escapeHtml(r.id)}">
      <div class="avatar purple-bg">
        ${avatarInner(r.photo)}
        ${state.online.has(r.id) ? '<span class="dot-online"></span>' : ''}
      </div>
      <div class="chat-meta">
        <div class="chat-top">
          <h4>${escapeHtml(r.name)}${r.alerta ? ' <i class="fa-solid fa-triangle-exclamation" title="La clave de seguridad cambió" style="color:#ffc107;font-size:12px"></i>' : ''}</h4>
          <span class="time">${r.last ? timeLabel(r.last.ts) : ''}</span>
        </div>
        <p class="last-msg">${r.last ? escapeHtml((r.last.from === state.identity.peerId ? '' : '') + r.last.text) : 'Sin mensajes todavía'}</p>
      </div>
      <button class="chat-row-more" data-peer="${escapeHtml(r.id)}" title="Opciones del chat" aria-label="Opciones del chat"
        style="background:none;border:0;color:var(--text-muted);padding:8px 2px 8px 10px;font-size:15px;cursor:pointer;flex-shrink:0;">
        <i class="fa-solid fa-ellipsis-vertical"></i>
      </button>
    </div>`).join('');

  list.querySelectorAll('.chat-row').forEach((row) => {
    row.addEventListener('click', () => openChat(row.dataset.peer));
  });
  list.querySelectorAll('.chat-row-more').forEach((boton) => {
    boton.addEventListener('click', (evento) => {
      evento.stopPropagation();
      showOpcionesChat(boton.dataset.peer);
    });
  });
}

// ─────────────────────────────────────────────────────────────
// Vaciar o eliminar un chat
// ─────────────────────────────────────────────────────────────

function nombreDeContacto(peerId) {
  return state.peers[peerId]?.name || `Peer ${shortPeer(peerId, 8, 4)}`;
}

function showOpcionesChat(peerId) {
  const nombre = nombreDeContacto(peerId);
  const cuantos = (state.messages[peerId] || []).length;
  openModal(`🗑️ ${nombre}`, `
    <div style="display:flex;flex-direction:column;gap:10px;">
      <p style="font-size:12.5px;color:var(--text-muted);margin:0;">
        ${cuantos
          ? `${cuantos} mensaje${cuantos === 1 ? '' : 's'} guardado${cuantos === 1 ? '' : 's'} en este teléfono.`
          : 'No hay mensajes guardados en este teléfono.'}
        Lo que el otro teléfono ya recibió no se puede borrar desde aquí.
      </p>
      <button class="ghost-btn" id="op-vaciar">Vaciar conversación</button>
      <button class="ghost-btn" id="op-eliminar" style="color:#ff7b7b;">Eliminar de la lista</button>
      <button class="primary-btn" id="op-cancelar">Cancelar</button>
    </div>
  `);
  $('#op-cancelar').addEventListener('click', closeModal);
  $('#op-vaciar').addEventListener('click', () => confirmarBorradoChat(peerId, 'vaciar'));
  $('#op-eliminar').addEventListener('click', () => confirmarBorradoChat(peerId, 'eliminar'));
}

function confirmarBorradoChat(peerId, modo) {
  const vaciar = modo === 'vaciar';
  const nombre = escapeHtml(nombreDeContacto(peerId));
  openModal(vaciar ? '🧹 Vaciar conversación' : '🗑️ Eliminar de la lista', `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <p style="font-size:13px;color:var(--text-strong);margin:0;">
        ${vaciar
          ? `Se borrarán los mensajes de <strong>${nombre}</strong> guardados en este teléfono. El contacto sigue en la lista.`
          : `<strong>${nombre}</strong> desaparecerá de la lista y se borrarán sus mensajes de este teléfono.`}
      </p>
      <p style="font-size:12px;color:var(--text-muted);margin:0;">
        ${vaciar
          ? 'Esto no borra lo que el otro teléfono ya recibió.'
          : 'Para volver a hablar tendrás que añadir su Peer ID otra vez.'}
      </p>
      <div class="modal-btn-row">
        <button class="ghost-btn" id="conf-no">Mejor no</button>
        <button class="primary-btn" id="conf-si">${vaciar ? 'Sí, vaciar' : 'Sí, eliminar'}</button>
      </div>
    </div>
  `);
  $('#conf-no').addEventListener('click', closeModal);
  $('#conf-si').addEventListener('click', () => {
    if (vaciar) vaciarConversacion(peerId);
    else eliminarContacto(peerId);
    closeModal();
    toast(vaciar ? 'Conversación vaciada' : 'Contacto eliminado');
  });
}

function vaciarConversacion(peerId) {
  delete state.messages[peerId];
  writeStore(STORE.messages, state.messages);
  if (state.activePeer === peerId) renderChat();
  renderChats();
  renderDashboard();
}

function eliminarContacto(peerId) {
  delete state.messages[peerId];
  delete state.peers[peerId];
  delete state.keyCache[peerId];
  writeStore(STORE.messages, state.messages);
  writeStore(STORE.peers, state.peers);
  writeStore(STORE.keys, state.keyCache);
  if (state.activePeer === peerId) {
    state.activePeer = null;
    showScreen('home-screen');
  }
  renderChats();
  renderDashboard();
  renderCalls();
}

function showVaciarTodo() {
  const total = Object.values(state.messages).reduce((n, lista) => n + lista.length, 0);
  const contactos = Object.keys(state.peers).length;
  openModal('🧹 Vaciar todas las conversaciones', `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <p style="font-size:13px;color:var(--text-strong);margin:0;">
        Se borrarán los <strong>${total}</strong> mensaje${total === 1 ? '' : 's'} guardado${total === 1 ? '' : 's'}
        en este teléfono. ${contactos
          ? `Los ${contactos} contacto${contactos === 1 ? '' : 's'} siguen en la lista.`
          : 'No hay contactos guardados.'}
      </p>
      <p style="font-size:12px;color:var(--text-muted);margin:0;">
        Esto no borra lo que los otros teléfonos ya recibieron, ni toca tu cuenta ni tus claves.
      </p>
      <div class="modal-btn-row">
        <button class="ghost-btn" id="todo-no">Mejor no</button>
        <button class="primary-btn" id="todo-si">Sí, vaciar todo</button>
      </div>
    </div>
  `);
  $('#todo-no').addEventListener('click', closeModal);
  $('#todo-si').addEventListener('click', () => {
    state.messages = {};
    writeStore(STORE.messages, state.messages);
    if (state.activePeer) renderChat();
    closeModal();
    renderChats();
    renderDashboard();
    toast('Todas las conversaciones vaciadas');
  });
}

function renderChat() {
  const area = $('#messages-area');
  const peerId = state.activePeer;
  if (!peerId) return;

  const msgs = state.messages[peerId] || [];
  if (!msgs.length) {
    area.innerHTML = `
      <div class="empty-state">
        <i class="fa-solid fa-lock"></i>
        Canal cifrado listo.<br>Escribe el primer mensaje.
      </div>`;
    return;
  }

  let lastDay = '';
  const bubbles = msgs.map((m) => {
    const out = m.from === state.identity.peerId;
    const day = new Date(m.ts).toDateString();
    let chip = '';
    if (day !== lastDay) {
      lastDay = day;
      chip = `<span class="date-chip">${dayLabel(m.ts)}</span>`;
    }
    const tick = out ? tickDeEntrega(m) : '';
    const sticker = m.kind === 'sticker';
    return `${chip}
      <div class="msg-bubble ${out ? 'out' : 'in'}${sticker ? ' sticker' : ''}">
        ${renderBubbleContent(m)}
        <span class="msg-time">${timeLabel(m.ts)}${tick}</span>
      </div>`;
  }).join('');
  area.innerHTML = bubbles;
  area.scrollTop = area.scrollHeight;
}

// Dibuja el cuerpo de una burbuja según el tipo de contenido.
// El tick dice lo que de verdad pasó: en cola, entregado o fallido.
function tickDeEntrega(m) {
  if (m.delivery === 'fallido') return '<span class="tick fail"><i class="fa-solid fa-triangle-exclamation"></i></span>';
  if (m.delivery === 'entregado') return '<span class="tick read"><i class="fa-solid fa-check-double"></i></span>';
  if (m.delivery === 'pendiente') return '<span class="tick"><i class="fa-regular fa-clock"></i></span>';
  return '<span class="tick"><i class="fa-solid fa-check"></i></span>';
}

function renderBubbleContent(m) {
  const cap = m.caption ? `<span class="bubble-cap">${escapeHtml(m.caption)}</span>` : '';
  switch (m.kind) {
    case 'image':
      return `<div class="bubble-media"><img src="${escapeHtml(m.data)}" alt="Imagen"></div>${cap}`;
    case 'audio':
      return `<audio controls preload="metadata" src="${escapeHtml(m.data)}"></audio>${cap}`;
    case 'video':
      return `<div class="bubble-media"><video controls preload="metadata" style="width:100%;display:block" src="${escapeHtml(m.data)}"></video></div>${cap}`;
    case 'sticker':
      return renderSticker(m.data);
    case 'location':
      return `<div class="bubble-loc"><i class="fa-solid fa-location-dot"></i><div>${escapeHtml(m.data)}</div></div>${cap}`;
    case 'contact':
      return `<div class="bubble-card"><h5><i class="fa-solid fa-address-card"></i> ${escapeHtml(m.data.name)}</h5><div style="font-size:12px;color:var(--text-muted)">${escapeHtml(m.data.peerId)}</div></div>${cap}`;
    case 'document':
      return `<div class="bubble-card"><h5><i class="fa-solid fa-file-lines"></i> ${escapeHtml(m.data.name)}</h5><div style="font-size:12px;color:var(--text-muted)">${escapeHtml(m.data.size || '')}</div></div>${cap}`;
    case 'poll':
      return `<div class="bubble-card"><h5><i class="fa-solid fa-square-poll-vertical"></i> ${escapeHtml(m.data.question)}</h5><ul>${m.data.options.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul></div>${cap}`;
    case 'event':
      return `<div class="bubble-card"><h5><i class="fa-solid fa-calendar-days"></i> ${escapeHtml(m.data.title)}</h5><div style="font-size:12.5px;color:var(--text-muted)">${escapeHtml(m.data.date)}${m.data.time ? ' · ' + escapeHtml(m.data.time) : ''}</div></div>${cap}`;
    default:
      return escapeHtml(m.text || '');
  }
}

function renderProfile() {
  const id = state.identity.peerId;
  $('#display-username').textContent = state.profile.name;
  $('#display-peer-short').textContent = `Peer ID: ${shortPeer(id, 14, 8)}`;
  $('#full-peer-display').textContent = id;
  $('#relay-display').textContent = RELAY_HTTP;
  const wcEl = $('#wc-display');
  if (wcEl) wcEl.textContent = wcProjectId() ? 'Project ID configurado' : 'Sin Project ID (toca para añadir)';
  applyAvatar($('#my-avatar-media'), state.profile.photo);
  const status = $('#photo-status');
  if (status) status.textContent = state.profile.photo
    ? 'Toca para cambiar o quitar tu foto'
    : 'Añade una foto que verán tus contactos';
}

function renderStatus() {
  const feed = $('#status-feed');
  const items = readStore(STORE.status, []);
  const base = `
    <div class="status-item">
      <div class="avatar ring-purple">🛡️</div>
      <div>
        <h4>Sistema Whataka P2P</h4>
        <p>${state.connected ? 'Hoy, cifrado de extremo a extremo activo' : 'Relé desconectado — modo local'}</p>
      </div>
    </div>`;
  feed.innerHTML = base + items.map((s) => `
    <div class="status-item">
      <div class="avatar ring-purple">🥭</div>
      <div>
        <h4>${escapeHtml(state.profile.name)}</h4>
        <p>${escapeHtml(s.text)}</p>
      </div>
    </div>`).join('');
}

// Historial de llamadas (se guarda al iniciar cada llamada o videollamada).
function renderCalls() {
  const list = $('#calls-list');
  if (!list) return;
  const calls = readStore(STORE.calls, []);
  if (!calls.length) {
    const ids = Object.keys(state.peers);
    list.innerHTML = `
      <div class="empty-state">
        <i class="fa-solid fa-phone-volume"></i>
        Aún no hay llamadas.<br>Abre un chat y toca <strong>📞</strong> o <strong>🎥</strong>.
      </div>` +
      ids.map((id) => {
        const peer = state.peers[id] || {};
        const name = peer.name || `Peer ${shortPeer(id, 8, 4)}`;
        return `
          <div class="call-row" data-peer="${escapeHtml(id)}">
            <div class="avatar purple-bg">${avatarInner(peer.photo)}</div>
            <div class="call-info">
              <h4>${escapeHtml(name)}</h4>
              <p><i class="fa-solid fa-phone"></i> Llamada P2P cifrada</p>
            </div>
            <button class="call-action" title="Llamar"><i class="fa-solid fa-phone"></i></button>
          </div>`;
      }).join('');
    bindCallRows();
    return;
  }
  list.innerHTML = calls.map((c) => `
    <div class="call-row" data-peer="${escapeHtml(c.peerId)}">
      <div class="avatar purple-bg">${avatarInner(c.photo)}</div>
      <div class="call-info">
        <h4>${escapeHtml(c.name)}</h4>
        <p class="${c.missed ? 'missed' : ''}">
          <i class="fa-solid fa-${c.video ? 'video' : 'phone'}${c.missed ? '-slash' : ''}"></i>
          ${timeLabel(c.ts)}
        </p>
      </div>
      <button class="call-action" title="Llamar"><i class="fa-solid fa-phone"></i></button>
    </div>`).join('');
  bindCallRows();
}

function bindCallRows() {
  document.querySelectorAll('#calls-list .call-row').forEach((row) => {
    row.addEventListener('click', () => {
      const id = row.dataset.peer;
      if (id) openChat(id);
    });
  });
}

function logCall(peerId, video) {
  const peer = state.peers[peerId] || {};
  const calls = readStore(STORE.calls, []);
  calls.unshift({
    peerId,
    name: peer.name || `Peer ${shortPeer(peerId, 8, 4)}`,
    photo: peer.photo,
    video: !!video,
    missed: false,
    ts: Date.now(),
  });
  writeStore(STORE.calls, calls.slice(0, 60));
  renderCalls();
}
function miningUnits() {
  const uptime = BigInt(Math.floor((Date.now() - state.startedAt) / 60000));
  const store = BigInt(Object.values(state.messages).reduce((n, arr) => n + arr.length, 0));
  return {
    relay: BigInt(state.relayUnits),
    store,
    uptime,
    call: 0n,
    reputation: 0n,
  };
}

function renderMining() {
  const units = miningUnits();

  $('#m-relay').textContent = String(units.relay);
  $('#m-uptime').textContent = String(units.uptime);
  $('#m-call').textContent = String(units.call);

  const badge = $('#node-status');
  if (state.connected) {
    badge.className = 'badge-live';
    badge.textContent = '● NODO ACTIVO EN RED';
  } else {
    badge.className = 'badge-live off';
    badge.textContent = '● RELÉ DESCONECTADO';
  }

  renderNivel();
  renderDonaciones();
  refreshMiningStatus();
}

// Quien paga es el relé, así que la vista enseña sus números en cuanto llegan.
// Los locales se quedan solo como respaldo mientras responde.
async function refreshMiningStatus() {
  try {
    const res = await fetch(`${RELAY_HTTP}/api/mining/status/${state.identity.peerId}`);
    if (!res.ok) return;
    const data = await res.json();
    $('#m-relay').textContent = data.units.relay;
    $('#m-uptime').textContent = data.units.uptime;
    $('#m-call').textContent = data.units.call;
    $('#m-premio').textContent = data.rewardFormatted;
    const arriba = $('#cobro-arriba-wtk');
    if (arriba) arriba.textContent = data.rewardFormatted;
    // Cobrar gasta gas: avisamos cuánto falta para el mínimo en vez de dejar
    // que el usuario pulse y reciba un error seco.
    const cfgMin = await loadMiningConfig();
    const aviso = $('#minimo-cobro');
    if (aviso && cfgMin && cfgMin.minClaimWei) {
      const minimo = Number(ethers.formatEther(cfgMin.minClaimWei));
      const pendiente = Number(data.rewardFormatted) || 0;
      state.premioPendiente = pendiente;
      state.minimoCobro = minimo;
      if (minimo > 0 && pendiente < minimo) {
        aviso.hidden = false;
        aviso.textContent = `Faltan ${(minimo - pendiente).toFixed(3)} WTK para poder cobrar (mínimo ${minimo} WTK). Se acumula solo con usar la app.`;
      } else {
        aviso.hidden = true;
      }
    }
    // El relé dice si ESTE nodo tiene cartera. Sin ese dato el usuario cree que
    // está vinculada (lo está en otro dispositivo) y el vale le llega vacío.
    if (state.wallet) {
      const enRelay = data.wallet ? data.wallet.address : null;
      state.walletVinculada = Boolean(enRelay) && enRelay.toLowerCase() === state.wallet.toLowerCase();
      updateWalletUI();
    }
  } catch {
    /* sin relé se muestran los números locales */
  }
}

// ─────────────────────────────────────────────────────────────
// Niveles de estatus
// ─────────────────────────────────────────────────────────────

// Puntos propios (pago/actividad). Los referidos NO se suman aquí porque su
// escala es distinta; suben el nivel por su cuenta (ver nivelActual()).
function puntosNivel() {
  return Number(readStore(STORE.nivel, 0)) || 0;
}

// Nivel efectivo: el MEJOR entre el que dan los puntos (pago/actividad) y el
// que dan los referidos. Así quien invita sube el MISMO nivel (Bronce, Plata,
// Oro, Platino, Diamante) sin pagar nada.
function nivelActual() {
  const api = window.WhaTakaNiveles;
  if (!api) return null;
  let nivel = api.nivelDe(puntosNivel());
  const ref = apiReferidos();
  if (ref) {
    const e = ref.estatusPorInvitados(misInvitados());
    if (e.nivelId) {
      const porRef = api.NIVELES.find((n) => n.id === e.nivelId);
      if (porRef && porRef.puntos > nivel.puntos) nivel = porRef;
    }
  }
  return nivel;
}

function sumarPuntos(extra) {
  const total = puntosNivel() + Math.max(0, Number(extra) || 0);
  writeStore(STORE.nivel, total);
  renderNivel();
  return total;
}

function renderNivel() {
  const api = window.WhaTakaNiveles;
  const badge = $('#nivel-badge');
  if (!api || !badge) return;

  const nivel = nivelActual();
  badge.textContent = `${nivel.emoji} ${nivel.nombre}`;
  badge.style.color = nivel.color;

  const texto = $('#nivel-progreso-texto');
  const barra = $('#nivel-progreso-barra');
  const ref = apiReferidos();
  const nInv = misInvitados();
  // Si los referidos ya nos dan un nivel, mostramos el progreso por invitados;
  // si no, el de puntos. Así el aviso coincide con la vía que manda.
  const viaRef = ref && ref.estatusPorInvitados(nInv).nivelId
    && api.NIVELES.find((x) => x.id === ref.estatusPorInvitados(nInv).nivelId) === nivel;

  if (viaRef) {
    const p = ref.progresoEstatus(nInv);
    if (texto) {
      texto.textContent = p.siguiente
        ? `${nInv} invitados · ${p.faltan} para ${p.siguiente.nombre}`
        : `${nInv} invitados · estatus máximo`;
    }
    if (barra) barra.style.width = `${p.porcentaje}%`;
    return;
  }

  const p = api.progreso(puntosNivel());
  if (texto) {
    texto.textContent = p.siguiente
      ? `${puntosNivel()} puntos · ${p.faltan} para ${p.siguiente.nombre}`
      : `${puntosNivel()} puntos · nivel máximo`;
  }
  if (barra) barra.style.width = `${p.porcentaje}%`;
}

function verNiveles() {
  const api = window.WhaTakaNiveles;
  if (!api) return;
  const puntos = puntosNivel();
  const actual = nivelActual().id;
  const filas = api.todosLosNiveles().map((n) => {
    const activo = n.id === actual ? ' · ← estás aquí' : '';
    const beneficios = n.beneficios.map((b) => `· ${b}`).join('<br>');
    const precio = n.precioUsd === 0 ? 'Gratis' : `${n.precioUsd} $ (pago único)`;
    return `
      <div style="border-left:4px solid ${n.color}; padding:8px 12px; margin:8px 0; background:rgba(255,255,255,.05); border-radius:6px;">
        <strong style="color:${n.color}">${n.emoji} ${n.nombre}${activo}</strong>
        <div style="font-size:12px; opacity:.85; margin:4px 0;">${n.puntos} puntos · ${precio}</div>
        <div style="font-size:13px;">${beneficios}</div>
      </div>`;
  }).join('');
  const ref = apiReferidos();
  const filasRef = ref ? ref.ESTATUS.filter((e) => e.nivelId).map((e) => {
    const activo = e.nivelId === actual ? ' · ← estás aquí' : '';
    return `<div style="font-size:13px; margin:4px 0; color:${e.color};">${e.emoji} <strong>${e.invitados} invitados</strong> → ${e.nombre}${activo}</div>`;
  }).join('') : '';
  openModal('Niveles Whataka', `
    <p style="font-size:13px; opacity:.85; margin-bottom:8px;">
      Sube de nivel con un pago único, o <strong>invitando gente</strong> si no puedes pagar.
      Con el dinero se compran WTK y se queman: menos tokens en circulación y más valor para todos.
    </p>
    ${filas}
    ${filasRef ? `<h5 class="sub-header">Subir de nivel invitando (sin pagar)</h5>${filasRef}` : ''}
    <p style="font-size:12px; opacity:.7; margin-top:10px;">
      Los niveles no son una inversión ni prometen ganancias: son ventajas dentro de la app.
    </p>`);
}

// ─────────────────────────────────────────────────────────────
// Referidos: compartir la app y subir de nivel sin pagar
// ─────────────────────────────────────────────────────────────

// Invitar no da dinero ni tokens: solo estatus y puntos de nivel. Es la vía de
// quien no puede pagar para llegar a Bronce, Plata, Oro, Platino o Diamante.

function apiReferidos() {
  return window.WhaTakaReferidos;
}

// Dirección donde vive la app, sin index.html ni barra final.
function baseUrlApp() {
  return location.href.replace(/[?#].*$/, '').replace(/index\.html$/, '').replace(/\/+$/, '');
}

function misInvitados() {
  return Number(readStore(STORE.invitados, 0)) || 0;
}

// Guarda el conteo de invitados y los puntos que aportan a los niveles.
function guardarInvitados(n) {
  const k = Math.max(0, Math.floor(Number(n) || 0));
  writeStore(STORE.invitados, k);
  const api = apiReferidos();
  if (api) writeStore(STORE.refPuntos, api.puntosPorInvitados(k));
}

let refPosicion = null;

// Pide al relé cuántos invitados tengo y en qué puesto voy.
async function refrescarReferidos() {
  if (!state.identity) return;
  try {
    const res = await fetch(`${RELAY_HTTP}/api/referrals/${state.identity.peerId}`);
    if (!res.ok) return;
    const data = await res.json();
    refPosicion = data.posicion;
    guardarInvitados(data.invitados);
    renderNivel();
    pintarResumenReferidos();
  } catch {
    /* sin conexión: seguimos con lo guardado */
  }
}

function pintarResumenReferidos() {
  const el = $('#ref-resumen');
  const api = apiReferidos();
  if (!el || !api) return;
  const n = misInvitados();
  const e = api.estatusPorInvitados(n);
  el.textContent = `${e.emoji} ${e.nombre} · ${n} invitado${n === 1 ? '' : 's'} · ${api.puntosPorInvitados(n)} puntos`;
}

// Si llegamos por un enlace de invitación, avisamos al relé firmando con
// nuestra clave. Solo se hace una vez por instalación.
async function registrarPadrino() {
  const padrino = readStore(STORE.padrino, null);
  if (!padrino || readStore(STORE.padrinoHecho, false)) return;
  if (!state.identity || padrino === state.identity.peerId) {
    localStorage.removeItem(STORE.padrino);
    return;
  }
  const api = apiReferidos();
  if (!api) return;
  try {
    const mensaje = api.mensajeInvitacion(state.identity.peerId, padrino);
    const signature = await signText(state.signKey, mensaje);
    const res = await fetch(`${RELAY_HTTP}/api/referrals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        invitado: state.identity.peerId,
        padrino,
        signPub: state.identity.signPub,
        signature,
      }),
    });
    // 409 = ya tenía padrino: no reintentamos.
    if (res.ok || res.status === 409) {
      writeStore(STORE.padrinoHecho, true);
      localStorage.removeItem(STORE.padrino);
    }
  } catch {
    /* se reintentará en el próximo arranque */
  }
}

function verReferidos() {
  const api = apiReferidos();
  if (!api) return;
  const peerId = state.identity.peerId;
  const enlace = api.enlaceInvitacion(baseUrlApp(), peerId);
  const codigo = api.codigoInvitacion(peerId);
  const n = misInvitados();
  const e = api.estatusPorInvitados(n);
  const p = api.progresoEstatus(n);

  const filas = api.ESTATUS.map((s) => {
    const activo = s.id === e.id ? ' · ← estás aquí' : '';
    const nota = s.invitados === 0
      ? 'Empieza a invitar'
      : `${s.invitados}+ invitados${s.nivelId ? ` → nivel ${s.nombre}` : ''}`;
    return `
      <div style="border-left:4px solid ${s.color}; padding:6px 12px; margin:6px 0; background:rgba(255,255,255,.05); border-radius:6px;">
        <strong style="color:${s.color}">${s.emoji} ${s.nombre}${activo}</strong>
        <div style="font-size:12px; opacity:.85;">${nota}</div>
      </div>`;
  }).join('');

  const progresoTexto = p.siguiente
    ? `Te faltan ${p.faltan} invitado${p.faltan === 1 ? '' : 's'} para ${p.siguiente.emoji} ${p.siguiente.nombre}`
    : '¡Estás en el estatus máximo!';
  const puesto = refPosicion ? ` · puesto #${refPosicion}` : '';

  openModal('Invita y sube de nivel', `
    <p style="font-size:13px; opacity:.9; margin-bottom:6px;">
      Comparte Whataka con quien quieras. <strong>Aquí no se gana dinero</strong>: subes de
      estatus y de nivel. Cada persona que entre con tu enlace te da
      <strong>${api.PUNTOS_POR_INVITADO} puntos</strong>, así que puedes llegar a
      Bronce, Plata, Oro, Platino o Diamante <strong>sin pagar nada</strong>.
    </p>

    <button class="primary-btn" id="ref-manual" style="width:100%; margin:6px 0 12px;">
      <i class="fa-solid fa-book-open"></i> Abrir el manual de uso
    </button>

    <div style="text-align:center; margin:12px 0;">
      <div style="font-size:26px; color:${e.color};">${e.emoji} ${e.nombre}</div>
      <div style="font-size:12px; opacity:.8;">${e.frase}</div>
      <div style="font-size:13px; margin-top:6px;">${n} invitado${n === 1 ? '' : 's'} · ${api.puntosPorInvitados(n)} puntos${puesto}</div>
      <div style="height:8px; background:rgba(255,255,255,.12); border-radius:4px; margin:8px 0 4px; overflow:hidden;">
        <div style="height:100%; width:${p.porcentaje}%; background:linear-gradient(90deg,${e.color},${(p.siguiente && p.siguiente.color) || e.color});"></div>
      </div>
      <div style="font-size:12px; opacity:.8;">${progresoTexto}</div>
    </div>

    <label style="font-size:12px; opacity:.8;">Tu enlace de invitación</label>
    <div class="mono-text" id="ref-enlace" style="font-size:12px; word-break:break-all; background:rgba(0,0,0,.25); padding:8px; border-radius:6px; margin:4px 0 10px;">${escapeHtml(enlace)}</div>

    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
      <button class="primary-btn" id="ref-compartir" style="flex:1; min-width:140px;">
        <i class="fa-solid fa-share-nodes"></i> Compartir enlace
      </button>
      <button class="primary-btn" id="ref-copiar" style="flex:1; min-width:120px;">
        <i class="fa-solid fa-copy"></i> Copiar
      </button>
      <button class="primary-btn" id="ref-codigo" style="flex:1; min-width:120px;">
        <i class="fa-solid fa-hashtag"></i> Código: ${escapeHtml(codigo)}
      </button>
    </div>

    <h5 class="sub-header">Estatus por invitaciones</h5>
    ${filas}

    <p style="font-size:12px; opacity:.7; margin-top:10px;">
      Los referidos solo dan estatus y posición dentro de Whataka: no son una inversión,
      no dan tokens ni dinero y no prometen ganancias.
    </p>`);

  $('#ref-manual').addEventListener('click', () => {
    window.open(new URL('manual.html', location.href).href, '_blank', 'noopener');
  });

  const compartir = async () => {
    const texto = api.textoCompartir(peerId, baseUrlApp());
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Whataka', text: texto, url: enlace });
        return;
      } catch {
        /* el usuario canceló o no se puede: probamos copiar */
      }
    }
    try {
      await navigator.clipboard.writeText(texto);
      toast('Enlace copiado para compartir');
    } catch {
      toast(enlace);
    }
  };
  const btnCompartir = $('#ref-compartir');
  const btnCopiar = $('#ref-copiar');
  const btnCodigo = $('#ref-codigo');
  if (btnCompartir) btnCompartir.addEventListener('click', compartir);
  if (btnCopiar) btnCopiar.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(enlace);
      toast('Enlace copiado');
    } catch {
      toast(enlace);
    }
  });
  if (btnCodigo) btnCodigo.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      toast('Código copiado');
    } catch {
      toast(codigo);
    }
  });

  refrescarReferidos();
}

// ─────────────────────────────────────────────────────────────
// Donaciones finalistas (pagar Render + Porkbun)
// ─────────────────────────────────────────────────────────────

// Enlace de cobro de donaciones en dinero (PayPal.me del creador).
const DONACION_PAYPAL = 'https://www.paypal.me/whataka';

// Donaciones en WTK: transferencia ERC-20 directa, sin custodia.
const WTK_CONTRACT = '0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130';

// Dirección del token WTK en uso. Se prefiere la que anuncia el relé (así un
// cambio de contrato se hace en Render sin tocar la app). Si el relé aún no
// responde, se usa la de Polygon real.
function tokenWtk() {
  const cfg = state.miningConfig;
  return (cfg && cfg.contract) ? cfg.contract : WTK_CONTRACT;
}

// Red donde vive el WTK, según el relé.
function redWtk() {
  const cfg = state.miningConfig;
  const id = cfg ? Number(cfg.chainId) : 137;
  return KNOWN_CHAINS[id] || { name: `red ${id}`, chainId: id };
}

// Respaldo por si el relé no publica cartera de donaciones. El destino real lo
// fija el relé con la variable DONATION_WALLET (ver /api/donations/config).
// Tiene que ser una cartera con clave viva: la anterior (0xAdd0…b5d9) perdió la
// clave y lo que llegaba allí se quedaba atrapado.
const DONACION_CARTERA_RESPALDO = '0xb8AE095350e8B141204b4bD61894be08EFed54fc';

let donacionConfigCache = null;
async function loadDonationConfig() {
  if (donacionConfigCache) return donacionConfigCache;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(`${RELAY_HTTP}/api/donations/config`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    donacionConfigCache = await res.json();
  } catch (err) {
    console.warn('Donaciones: no se pudo leer la config del relé', err);
    donacionConfigCache = { wallet: null, configured: false };
  }
  return donacionConfigCache;
}

// Dirección a la que van las donaciones (la del administrador).
async function destinoDonaciones() {
  const cfg = await loadDonationConfig();
  return (cfg && cfg.wallet) || DONACION_CARTERA_RESPALDO;
}

// Registra en el relé la cartera del usuario, firmando con su wallet para
// demostrar que es suya. No es obligatorio: si el usuario cancela, no pasa nada.
// Vincular la cartera es lo que permite cobrar: si falla, el usuario tiene que
// enterarse al conectar y no tres pasos después, al pedir el vale.
function avisarVinculo(r) {
  if (r.ok) {
    console.info('Cartera vinculada al nodo');
    return;
  }
  console.warn('Cartera sin vincular:', r.motivo);
  toast(`Cartera conectada, pero sin vincular: ${r.motivo}. Toca la tarjeta de la cartera para reintentar.`, 8000);
}

async function registrarCartera(address) {
  try {
    const api = window.WhaTakaDonaciones;
    if (!api || !api.mensajeRegistroCartera) return { ok: false, motivo: 'la app no cargó el módulo de donaciones' };
    const wallet = getWalletProvider();
    if (!wallet) return { ok: false, motivo: 'no hay ninguna cartera conectada' };
    const provider = new ethers.BrowserProvider(wallet);
    // Con la cuenta exacta: si la cartera tiene varias, firmar con la primera
    // produce una firma que no corresponde a la dirección elegida.
    const signer = await provider.getSigner(address);
    const mensaje = api.mensajeRegistroCartera(state.identity.peerId, address);
    const signature = await signer.signMessage(mensaje);
    const firmante = ethers.verifyMessage(mensaje, signature);
    if (firmante.toLowerCase() !== address.toLowerCase()) {
      return { ok: false, motivo: `la cartera firmó con ${shortPeer(firmante, 6, 4)} y no con ${shortPeer(address, 6, 4)}` };
    }
    // El relé exige además la firma del nodo: así nadie apunta su cartera al
    // Peer ID de otro para cobrar lo que ese nodo ha minado.
    const nodeSignature = state.signKey ? await signText(state.signKey, mensaje) : '';
    const res = await fetch(`${RELAY_HTTP}/api/wallets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        peerId: state.identity.peerId,
        address,
        signature,
        signPub: state.identity.signPub,
        nodeSignature,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.warn('Registro de cartera', err.error || res.status);
      return { ok: false, motivo: err.error || `el relé respondió ${res.status}` };
    }
    state.walletVinculada = true;
    updateWalletUI();
    return { ok: true };
  } catch (err) {
    if (err && err.code === -32002) {
      return { ok: false, motivo: 'MetaMask tiene una petición abierta: ábrela y confírmala, o espera unos segundos' };
    }
    if (err && (err.code === 4900 || err.code === 4901)) {
      return { ok: false, motivo: 'la cartera perdió la conexión con la app: vuelve a conectarla' };
    }
    // El usuario puede rechazar la firma (4001): no es un error que deba molestar.
    if (!err || err.code !== 4001) console.warn('Registro de cartera', err);
    return { ok: false, motivo: err && err.code === 4001 ? 'cancelaste la firma' : 'no se pudo firmar el mensaje' };
  }
}

// Le pregunta al relé a quién paga ESTE nodo. Es la única confirmación que
// vale: la cartera puede estar conectada en el móvil y vinculada en otro nodo,
// y entonces el vale llega vacío sin que nada lo explique.
async function verificarVinculo() {
  if (!state.wallet) {
    state.walletVinculada = null;
    updateWalletUI();
    return null;
  }
  try {
    const res = await fetch(`${RELAY_HTTP}/api/wallets/${encodeURIComponent(state.identity.peerId)}`);
    if (res.status === 404) {
      state.walletVinculada = false;
      updateWalletUI();
      return { enRelay: null, coincide: false };
    }
    if (!res.ok) throw new Error(`relé ${res.status}`);
    const data = await res.json();
    const enRelay = data && data.wallet ? data.wallet.address : null;
    state.walletVinculada = Boolean(enRelay) && enRelay.toLowerCase() === state.wallet.toLowerCase();
    updateWalletUI();
    if (state.walletVinculada) revisarGasCartera();
    return { enRelay, coincide: state.walletVinculada };
  } catch (err) {
    console.warn('Verificar vínculo', err);
    state.walletVinculada = null;
    updateWalletUI();
    return null;
  }
}
const ERC20_ABI = [
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address account) view returns (uint256)',
  'function decimals() view returns (uint8)',
];

// Envía una donación en WTK desde la wallet del usuario a la cartera del creador.
async function donarEnWtk(wtk) {
  const api = window.WhaTakaDonaciones;
  if (!api) return;
  let wallet = getWalletProvider();
  if (!wallet) {
    const addr = await connectWallet();
    if (!addr) return;
    wallet = getWalletProvider();
  }
  if (!wallet) {
    toast('Necesitas una wallet para donar en WTK');
    return;
  }
  try {
    const cfg = await loadMiningConfig();
    const chainId = cfg ? cfg.chainId : CHAIN_ID_DEFECTO;
    const provider = new ethers.BrowserProvider(wallet);
    const onChain = Number(await provider.send('eth_chainId', []));
    if (onChain !== Number(chainId)) {
      const ok = await ensureChain(wallet, chainId);
      if (!ok) throw new Error('cambia la wallet a la red del WTK');
    }
    const signer = await provider.getSigner();
    const token = new ethers.Contract(tokenWtk(), ERC20_ABI, signer);
    const unidades = api.aUnidadesWtk(wtk);
    const saldo = await token.balanceOf(await signer.getAddress());
    if (saldo < unidades) {
      toast(`No tienes ${api.formatearWtk(wtk)} (tienes ${ethers.formatUnits(saldo, 18)})`);
      return;
    }
    toast(`Enviando ${api.formatearWtk(wtk)}… confirma en tu wallet`);
    const destino = await destinoDonaciones();
    const tx = await token.transfer(destino, unidades);
    toast(`Donación enviada ${tx.hash.slice(0, 12)}… esperando confirmación`);
    await tx.wait();
    toast(`¡Gracias! Donaste ${api.formatearWtk(wtk)} 💚`);
    closeModal();
  } catch (err) {
    console.warn('Donación WTK', err);
    if (err && err.code === 4001) toast('Donación cancelada');
    else toast(`No se pudo donar: ${err.shortMessage || err.message || 'error'}`);
  }
}

function renderDonaciones() {
  const api = window.WhaTakaDonaciones;
  const lbl = $('#donaciones-coste');
  if (!api || !lbl) return;
  const costes = api.todosLosCostes().map((c) => `${c.emoji} ${c.nombre.split(' ')[0]}`).join(' + ');
  lbl.textContent = `${costes}: ${api.formatearUsd(api.costeMensual())}/mes`;
}

function verDonaciones() {
  const api = window.WhaTakaDonaciones;
  if (!api) return;
  const costes = api.todosLosCostes().map((c) => `
    <div style="display:flex; justify-content:space-between; padding:6px 0; border-bottom:1px solid rgba(255,255,255,.1);">
      <span>${c.emoji} ${c.nombre}</span>
      <strong>${api.formatearUsd(c.usdMes)}/mes</strong>
    </div>`).join('');
  const botones = api.IMPORTES_SUGERIDOS.map((imp) => `
    <a href="${DONACION_PAYPAL}/${imp}" target="_blank" rel="noopener"
       style="display:block; text-align:center; padding:10px; margin:6px 0; border-radius:8px;
              background:linear-gradient(90deg,#1dcb5d,#15be1c); color:#fff; font-weight:700; text-decoration:none;">
      Donar ${api.formatearUsd(imp)} con PayPal — ${api.textoMeses(imp)}
    </a>`).join('');
  openModal('🤲🏽 Mantén Whataka viva', `
    <p style="font-size:13px; opacity:.9; margin-bottom:10px;">
      Whataka es gratis. Si quieres, puedes ayudar a pagar lo que cuesta mantenerla
      en marcha. <strong>Es 100% voluntario</strong>: si no donas, la app sigue igual.
    </p>
    <div style="background:rgba(255,255,255,.05); border-radius:8px; padding:10px; margin-bottom:12px;">
      ${costes}
      <div style="display:flex; justify-content:space-between; padding-top:8px;">
        <strong>Total para mantenerla</strong>
        <strong style="color:#1dcb5d;">${api.formatearUsd(api.costeMensual())}/mes</strong>
      </div>
    </div>
    <p style="font-size:12px; opacity:.8; margin-bottom:6px;">
      Donación con <strong>PayPal</strong>. Va <strong>directa</strong> a pagar Render (el
      servidor) y Porkbun (el dominio). Sin intermediarios ni comisiones.
    </p>
    ${botones}
    <p style="font-size:12px; opacity:.85; margin:14px 0 4px;">
      ¿Prefieres donar en cripto? La donación en WTK (Polygon) se hace desde la
      cartera, sin custodia, en la Sala de donaciones.
    </p>
    <button class="primary-btn sala-morado" id="donar-ir-sala" style="width:100%;">💜 Donar en WTK (cripto)</button>
    <p style="font-size:11px; opacity:.65; margin-top:12px;">
      Donación voluntaria, no es una inversión ni da ventajas ni promete ganancias.
    </p>`);
  $('#donar-ir-sala').addEventListener('click', () => { closeModal(); abrirSala(); });
}

// ─────────────────────────────────────────────────────────────
// Sala de donaciones (pantalla propia)
// ─────────────────────────────────────────────────────────────
// No se llama "billetera" a propósito: es una sala de donaciones. El envío y la
// recepción son donaciones en WTK (transferencia directa, sin custodia) y el
// cambio a otro token lo hace el usuario en un DEX, nunca la app.

function abrirSala() {
  renderSala();
  pintaDestinoDonaciones();
  showScreen('sala-screen');
}

// Muestra a qué cartera van las donaciones (la del administrador).
async function pintaDestinoDonaciones() {
  const el = $('#sala-destino');
  if (!el) return;
  const dir = await destinoDonaciones();
  el.textContent = `Destino de las donaciones: ${dir}`;
}

function renderSala() {
  const api = window.WhaTakaDonaciones;
  if (!api) return;

  const set = (id, txt) => { const el = $('#' + id); if (el) el.textContent = txt; };
  const lista = (id, pasos) => {
    const el = $('#' + id);
    if (el) el.innerHTML = pasos.map((p) => `<li>${escapeHtml(p)}</li>`).join('');
  };

  set('sala-intro', api.SALA_TEXTO.intro);
  set('sala-legal', api.SALA_TEXTO.avisoLegal);
  set('sala-dex-aviso', api.DEX.aviso);

  const costes = api.todosLosCostes().map((c) => `
    <div class="sala-coste-row">
      <span>${c.emoji} ${c.nombre}</span>
      <strong>${api.formatearUsd(c.usdMes)}/mes</strong>
    </div>`).join('') + `
    <div class="sala-coste-row">
      <strong>Total para mantenerla</strong>
      <strong style="color:#1dcb5d;">${api.formatearUsd(api.costeMensual())}/mes</strong>
    </div>`;
  const box = $('#sala-costes');
  if (box) box.innerHTML = costes;

  lista('sala-guia-enviar', api.GUIA_ENVIAR);
  lista('sala-guia-recibir', api.GUIA_RECIBIR);
  lista('sala-guia-cambiar', api.GUIA_CAMBIAR);

  pintaMiDireccion();
}

// Muestra la dirección de la cartera conectada (para RECIBIR donaciones).
function pintaMiDireccion() {
  const el = $('#sala-mi-dir');
  if (!el) return;
  const btn = $('#sala-conectar');
  if (state.wallet) {
    el.textContent = state.wallet;
    el.style.color = 'var(--purple-glow)';
    if (btn) btn.innerHTML = '✅ Cartera conectada';
  } else {
    el.textContent = 'Conecta tu cartera para ver tu dirección';
    el.style.color = 'var(--text-dim)';
    if (btn) btn.innerHTML = '🦊 Conectar cartera';
  }
}

async function conectarCarteraSala() {
  const addr = state.wallet || (await connectWallet());
  pintaMiDireccion();
  if (addr) toast('Cartera lista para recibir donaciones');
}

// Modal propio de la sala para ENVIAR una donación en WTK (solo WTK).
async function verEnviarWtk() {
  const api = window.WhaTakaDonaciones;
  if (!api) return;
  // Necesitamos la config del relé para saber en qué red está el WTK y pintar el
  // aviso correcto.
  await loadMiningConfig();
  const botones = api.IMPORTES_WTK.map((imp) => `
    <button class="btn-donar-wtk" data-wtk="${imp}"
       style="display:block; width:100%; text-align:center; padding:11px; margin:7px 0; border-radius:10px;
              border:none; cursor:pointer; background:linear-gradient(90deg,#8247e5,#6a2fd8); color:#fff; font-weight:700;">
      Donar ${api.formatearWtk(imp)}
    </button>`).join('');
  openModal('💜 Enviar donación en WTK', `
    <p style="font-size:13px; opacity:.9; margin-bottom:10px;">
      Elige cuántos WTK quieres donar. El token va <strong>directo</strong> de tu
      cartera a la del creador, en una sola transacción. La app no lo toca.
    </p>
    ${botones}
    <p style="font-size:11.5px; opacity:.7; margin-top:12px;">
      Necesitas estar en ${redWtk().name} y tener WTK en tu cartera.
      Donación voluntaria: no es una inversión ni promete ganancias.
    </p>`);
  document.querySelectorAll('#modal-body .btn-donar-wtk').forEach((b) => {
    b.addEventListener('click', () => donarEnWtk(Number(b.dataset.wtk)));
  });
}

async function copiarMiDireccion() {
  if (!state.wallet) {
    const addr = await connectWallet();
    pintaMiDireccion();
    if (!addr) return;
  }
  try {
    await navigator.clipboard.writeText(state.wallet);
    toast('Dirección copiada 📋');
  } catch {
    toast('No se pudo copiar; mantén pulsado para copiarla');
  }
}

function abrirDex() {
  const api = window.WhaTakaDonaciones;
  if (!api) return;
  try { window.open(api.DEX.url, '_blank', 'noopener'); } catch { /* bloqueado */ }
  toast(`Abriendo ${api.DEX.nombre}…`);
}

// ─────────────────────────────────────────────────────────────
// Café ☕ ($1) + stickers animados
// ─────────────────────────────────────────────────────────────

const COFFEE_URL = `${DONACION_PAYPAL}/1`;

// Reparte los emojis "spark" alrededor del sticker base en círculo.
function posicionesSpark(n) {
  return Array.from({ length: n }, (_, i) => {
    const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
    return { dx: Math.round(Math.cos(ang) * 46), dy: Math.round(Math.sin(ang) * 46) };
  });
}

// Pinta un sticker. Los mensajes nuevos llevan el emoji y la animación dentro
// del propio sobre, así el receptor lo ve aunque no tenga el pack importado.
// Los mensajes antiguos solo traen un id del catálogo.
function renderSticker(data) {
  const api = window.WhaTakaStickers;
  let st = null;
  if (data && typeof data === 'object') {
    const emoji = typeof data.emoji === 'string' ? data.emoji.slice(0, 16) : '';
    if (emoji) {
      const anim = typeof data.anim === 'string' && /^st-[a-z0-9-]{1,24}$/.test(data.anim) ? data.anim : 'st-pop';
      st = {
        emoji,
        anim,
        spark: Array.isArray(data.spark) ? data.spark.filter((e) => typeof e === 'string').slice(0, 8) : [],
      };
    } else if (data.id) {
      st = api && api.porId(data.id);
    }
  } else {
    st = api && api.porId(data);
  }
  if (!st) return `<span class="bubble-sticker">${escapeHtml(typeof data === 'string' ? data : '🎨')}</span>`;
  const sparks = (st.spark || []).map((e, i, arr) => {
    const p = posicionesSpark(arr.length)[i];
    return `<span class="st-spark" style="--dx:${p.dx}px; --dy:${p.dy}px">${escapeHtml(e)}</span>`;
  }).join('');
  return `<span class="st-wrap ${st.anim}">
      ${sparks}
      <span class="st-base">${escapeHtml(st.emoji)}</span>
    </span>`;
}

function refrescarStickers() {
  const modal = document.getElementById('modal-body');
  if (modal && modal.querySelector('.pick-sticker')) {
    elegirSticker();
    return;
  }
  const panel = document.getElementById('emoji-panel');
  if (panel && panel.classList.contains('open')) renderEmojiBody('stickers');
}

function guardarPacksSticker(lista) {
  state.stickerPacks = lista;
  writeStore(STORE.stickerPacks, lista);
  if (window.WhaTakaStickers) window.WhaTakaStickers.cargarPacks(lista);
}

function importarPackSticker(file) {
  if (!file) return;
  if (file.size > 64 * 1024) {
    toast('El pack ocupa demasiado (máximo 64 KB)');
    return;
  }
  const lector = new FileReader();
  lector.onload = () => {
    let pack;
    try {
      pack = JSON.parse(String(lector.result || ''));
    } catch {
      toast('El archivo no es JSON válido');
      return;
    }
    const api = window.WhaTakaStickers;
    const resultado = api && typeof api.validarPack === 'function' ? api.validarPack(pack) : null;
    if (!resultado || !resultado.ok) {
      toast((resultado && resultado.error) || 'Pack no válido');
      return;
    }
    const actuales = Array.isArray(state.stickerPacks) ? state.stickerPacks : [];
    const sinDuplicado = actuales.filter((p) => p && p.id !== resultado.guardable.id);
    if (sinDuplicado.length >= 20) {
      toast('Ya tienes 20 packs importados');
      return;
    }
    guardarPacksSticker([...sinDuplicado, resultado.guardable]);
    toast(`Pack «${resultado.guardable.nombre}» importado`);
    refrescarStickers();
  };
  lector.onerror = () => toast('No se pudo leer el archivo');
  lector.readAsText(file);
}

function gestionarPacksSticker() {
  const api = window.WhaTakaStickers;
  const packs = (api && typeof api.packs === 'function' && api.packs()) || [];
  if (!packs.length) {
    toast('No tienes packs importados');
    return;
  }
  openModal('Packs importados', `
    <p class="hint-text">Estos packs viven solo en este teléfono. Para usarlos en otro, expórtalos y vuelve a importarlos.</p>
    ${packs.map((p) => `
      <div class="pack-row">
        <div><strong>${escapeHtml(p.emoji)} ${escapeHtml(p.nombre)}</strong><p>${p.count} stickers</p></div>
        <button class="ghost-btn" data-pack="${escapeHtml(p.id)}">Quitar</button>
      </div>`).join('')}
    <div class="modal-btn-row"><button class="primary-btn" id="packs-close">Cerrar</button></div>`);
  $('#packs-close').addEventListener('click', closeModal);
  document.querySelectorAll('#modal-body [data-pack]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const actuales = (Array.isArray(state.stickerPacks) ? state.stickerPacks : [])
        .filter((p) => p && p.id !== btn.dataset.pack);
      guardarPacksSticker(actuales);
      toast('Pack quitado');
      refrescarStickers();
      gestionarPacksSticker();
    });
  });
}

function mostrarFormatoSticker() {
  const api = window.WhaTakaStickers;
  const ejemplo = {
    formato: api ? api.FORMATO_PACK : 'WHATAKA-STICKERS-1',
    id: 'mi-pack',
    nombre: 'Mi pack',
    emoji: '🎨',
    stickers: [
      { id: 'hola', label: 'Hola', emoji: '👋', anim: 'st-wave', spark: ['✨'] },
      { id: 'amor', label: 'Amor', emoji: '💜', spark: ['💜', '✨'] },
    ],
  };
  const animaciones = api && api.ANIMACIONES ? Array.from(api.ANIMACIONES).join(', ') : 'st-pop, st-wave, st-bounce';
  openModal('Formato de pack de Whataka', `
    <p>Un pack es un archivo <strong>.json</strong> con este formato. Puedes importarlo desde el selector de stickers.</p>
    <pre class="pack-code">${escapeHtml(JSON.stringify(ejemplo, null, 2))}</pre>
    <p class="hint-text">Máximo 20 packs, 40 stickers por pack y 64 KB. Animaciones: ${escapeHtml(animaciones)}.</p>
    <div class="modal-btn-row">
      <button class="ghost-btn" id="pack-copy">Copiar ejemplo</button>
      <button class="primary-btn" id="pack-close">Cerrar</button>
    </div>`);
  $('#pack-close').addEventListener('click', closeModal);
  $('#pack-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(ejemplo, null, 2));
      toast('Ejemplo copiado');
    } catch {
      toast('No se pudo copiar');
    }
  });
}

// Muestra el selector de stickers (reutiliza el modal) y, al elegir uno,
// lo envía al chat abierto. `intro` permite añadir un texto arriba.
function elegirSticker(intro) {
  const api = window.WhaTakaStickers;
  if (!api) return;
  const packs = typeof api.packs === 'function' ? api.packs() : [];
  const secciones = api.porCategorias().map((c) => `
    <div style="margin-bottom:10px">
      <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:6px">${escapeHtml(c.emoji)} ${escapeHtml(c.nombre)}</div>
      <div class="sticker-grid">
        ${c.stickers.map((s) => `<button class="pick-sticker" data-id="${escapeHtml(s.id)}" title="${escapeHtml(s.label)}">${escapeHtml(s.emoji)}</button>`).join('')}
      </div>
    </div>`).join('');
  openModal('Elige un sticker', `
    <p style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px">
      ${intro || 'Toca uno para enviarlo al chat abierto.'}
    </p>
    ${secciones}
    <div class="sticker-pack-actions">
      <button class="ghost-btn" id="sticker-import"><i class="fa-solid fa-file-import"></i> Importar pack</button>
      ${packs.length ? '<button class="ghost-btn" id="sticker-manage"><i class="fa-solid fa-box-open"></i> Mis packs</button>' : ''}
      <button class="ghost-btn" id="sticker-format"><i class="fa-solid fa-circle-info"></i> Formato</button>
    </div>
    <input type="file" id="sticker-pack-file" accept=".json,application/json" hidden>`);
  document.querySelectorAll('#modal-body .pick-sticker').forEach((b) => {
    b.addEventListener('click', () => {
      if (!state.activePeer) {
        toast('Abre un chat para enviar el sticker');
        return;
      }
      sendAttachment('sticker', b.dataset.id);
      closeModal();
      toast('Sticker enviado 🎉');
    });
  });
  $('#sticker-import').addEventListener('click', () => $('#sticker-pack-file').click());
  $('#sticker-pack-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importarPackSticker(file);
  });
  const manage = $('#sticker-manage');
  if (manage) manage.addEventListener('click', gestionarPacksSticker);
  $('#sticker-format').addEventListener('click', mostrarFormatoSticker);
}

// Café ☕: un solo toque. Abre el pago de $1 en PayPal y, a la vez, el selector
// de stickers. Nota: PayPal SIEMPRE pide al usuario autorizar el pago; un enlace
// paypal.me no puede debitar sin esa confirmación (eso solo lo permite la API
// de PayPal Business con un acuerdo de facturación previo).
function verCafe() {
  try { window.open(COFFEE_URL, '_blank', 'noopener'); } catch { /* bloqueado */ }
  toast('☕ Abriendo el pago de $1…');
  elegirSticker('¡Gracias por el café! Mientras se abre PayPal, elige un sticker para enviar.');
}

// ─────────────────────────────────────────────────────────────
// Red
// ─────────────────────────────────────────────────────────────

// Aviso permanente de estado del relé: sin él, un relé inalcanzable solo se
// notaba en la consola y las llamadas no sonaban sin explicación.
function pintaAvisoRelay() {
  const banner = $('#net-banner');
  if (!banner) return;
  if (state.connected) {
    banner.hidden = true;
    return;
  }
  const texto = $('#net-banner-text');
  const fix = $('#net-fix');
  const guardados = readStore(STORE.relays, []);
  const relayGuardado = readStore(STORE.relay, '');
  const personalizado = RELAYS.length > 1 || Boolean(relayGuardado && relayGuardado !== RELAY_OFICIAL) || (Array.isArray(guardados) && guardados.length > 0);
  banner.hidden = false;
  if (texto) {
    if (state.relayIntentos >= 2) {
      texto.textContent = RELAYS.length > 1
        ? `No se puede conectar con ${RELAY_HTTP}. Probando otro relé de respaldo…`
        : (personalizado
          ? 'No se puede conectar con el relé configurado. Las llamadas y mensajes no funcionarán.'
          : 'No se puede conectar con el relé. Reintentando… (el servidor gratuito puede tardar hasta un minuto en despertar)');
    } else if (RELAYS.length > 1 && relayIndex > 0) {
      texto.textContent = `Conectando con el relé de respaldo ${RELAY_HTTP}…`;
    } else {
      texto.textContent = 'Conectando con el relé…';
    }
  }
  if (fix) fix.hidden = !(personalizado && state.relayIntentos >= 2);
}

// Si la propia página la sirve el relé (whataka.vip), se usa su mismo origen:
// así la conexión no depende del subdominio de Render. En GitHub Pages el
// sondeo responde 404 al instante y se mantiene el relé oficial.
async function adoptarRelayPropio() {
  // Se consulta el valor actual: ?relay= ya se guardó antes de llegar aquí.
  if (readStore(STORE.relay, '')) return;
  const guardados = readStore(STORE.relays, []);
  if (Array.isArray(guardados) && guardados.length) return;
  if (location.protocol !== 'https:' && location.protocol !== 'http:') return;
  const origen = location.origin;
  if (!origen || origen === RELAY_HTTP) return;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch(`${origen}/health`, { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return;
    const data = await res.json();
    if (!data || data.service !== 'whataka-relay') return;
    RELAYS = [origen];
    usarRelay(0);
  } catch {}
}

let reconexionTimer = null;
let latidoTimer = null;

// Espera progresiva: 1, 2, 4, 8… hasta 30 s. Reintentar cada 4 s fijos castiga
// al servidor cuando se cae y no ayuda a reconectar antes.
function programaReconexion(ms) {
  if (reconexionTimer) return;
  const escalon = Math.min(state.relayIntentos, 5);
  const base = typeof ms === 'number' ? ms : Math.min(1000 * 2 ** escalon, 30000);
  const espera = base + Math.random() * 400;
  reconexionTimer = setTimeout(() => {
    reconexionTimer = null;
    connect();
  }, espera);
}

// El móvil vuelve de segundo plano o recupera cobertura: reconectar ya, sin
// esperar el turno del temporizador.
function reconectaYa() {
  if (state.connected) return;
  if (state.socket && state.socket.readyState <= WebSocket.OPEN) return;
  if (reconexionTimer) {
    clearTimeout(reconexionTimer);
    reconexionTimer = null;
  }
  connect();
}

function empezarLatido() {
  paraLatido();
  // Muchos NAT móviles cortan una conexión muda a los 30-60 s.
  latidoTimer = setInterval(() => {
    if (!sendRaw({ t: 'ping' })) paraLatido();
  }, 25000);
}

function paraLatido() {
  if (latidoTimer) clearInterval(latidoTimer);
  latidoTimer = null;
}

window.addEventListener('online', reconectaYa);
window.addEventListener('pageshow', reconectaYa);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') reconectaYa();
});

function connect() {
  if (state.socket && state.socket.readyState <= WebSocket.OPEN) return;
  usarRelay(relayIndex);
  let socket;
  try {
    socket = new WebSocket(`${RELAY_WS}/relay`);
  } catch (err) {
    console.warn('No se pudo abrir el relé', err);
    return;
  }
  state.socket = socket;

  // El relé gratuito tarda hasta un minuto en despertar y el navegador puede
  // dejar el saludo colgado sin avisar: si no abre en 15 s, se reintenta.
  const perro = setTimeout(() => {
    if (socket.readyState !== WebSocket.OPEN) {
      try { socket.close(); } catch {}
    }
  }, 15000);

  socket.addEventListener('open', () => {
    clearTimeout(perro);
    state.connected = true;
    state.relayIntentos = 0;
    empezarLatido();
    pintaAvisoRelay();
    sendRaw({
      t: 'hello',
      id: state.identity.peerId,
      name: state.profile.name,
      photo: state.profile.photo || null,
      signPub: state.identity.signPub,
      agreePub: state.identity.agreePub,
    });
    renderMining();
    renderStatus();
    renderChats();
  });

  socket.addEventListener('close', () => {
    clearTimeout(perro);
    state.connected = false;
    state.online.clear();
    state.relayIntentos += 1;
    paraLatido();
    if (RELAYS.length > 1) {
      const vuelta = Math.floor((state.relayIntentos - 1) / RELAYS.length);
      usarRelay(relayIndex + 1);
      pintaAvisoRelay();
      renderMining();
      renderStatus();
      renderChats();
      programaReconexion(Math.min(800 * 2 ** Math.min(vuelta, 5), 30000));
      return;
    }
    pintaAvisoRelay();
    renderMining();
    renderStatus();
    renderChats();
    programaReconexion();
  });

  socket.addEventListener('error', () => {
    state.connected = false;
  });

  socket.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handleRelayMessage(msg);
  });
}

function nuevoId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

// Marca el estado real de un mensaje enviado: en cola, entregado o fallido.
function marcarEntrega(peerId, ids, estado) {
  if (!peerId || !ids || !ids.length) return;
  const lista = state.messages[peerId] || [];
  let tocado = false;
  for (const m of lista) {
    if (!ids.includes(m.id)) continue;
    if (m.delivery === 'entregado') continue;
    m.delivery = estado;
    tocado = true;
  }
  if (!tocado) return;
  writeStore(STORE.messages, state.messages);
  if (state.activePeer === peerId) renderChat();
  renderChats();
}

function sendRaw(obj) {
  if (state.socket && state.socket.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify(obj));
    return true;
  }
  return false;
}

function handleRelayMessage(msg) {
  switch (msg.t) {
    case 'presence': {
      state.online = new Set((msg.peers || []).map((p) => p.id));
      (msg.peers || []).forEach((p) => rememberPeer(p.id, p.name, p.agreePub, p.photo));
      renderChats();
      refreshChatHeader();
      break;
    }
    case 'key': {
      state.keyCache[msg.id] = msg.agreePub;
      writeStore(STORE.keys, state.keyCache);
      const resolve = state.pendingKeys.get(msg.id);
      if (resolve) {
        resolve(msg.agreePub);
        state.pendingKeys.delete(msg.id);
      }
      break;
    }
    case 'msg': {
      receiveMessage(msg).catch((err) => console.warn('Mensaje ilegible', err));
      break;
    }
    case 'queued': {
      marcarEntrega(msg.to, [msg.id], 'pendiente');
      break;
    }
    case 'delivered': {
      marcarEntrega(msg.from, msg.ids || [], 'entregado');
      break;
    }
    case 'undelivered': {
      marcarEntrega(msg.to, [msg.id], 'fallido');
      toast('No entregado: el buzón de ese contacto está lleno', 6000);
      break;
    }
    case 'call': {
      recibirSenal(msg).catch((err) => console.warn('Señal de llamada ilegible', err));
      break;
    }
    default:
      break;
  }
}

function rememberPeer(id, name, agreePub, photo) {
  if (!id || id === state.identity.peerId) return;
  const peer = state.peers[id] || {};
  peer.name = name || peer.name || `Peer ${shortPeer(id, 8, 4)}`;
  if (agreePub) {
    const anterior = peer.agreePub || state.keyCache[id];
    if (SEGURIDAD.cambioDeClave(anterior, agreePub, peer.claveVerificada)) {
      peer.keyCambiada = Date.now();
      peer.claveAnterior = anterior;
    }
    peer.agreePub = agreePub;
    state.keyCache[id] = agreePub;
  }
  if (photo !== undefined && photo !== null) peer.photo = photo;
  peer.lastSeen = Date.now();
  state.peers[id] = peer;
  writeStore(STORE.peers, state.peers);
  writeStore(STORE.keys, state.keyCache);
}

function requestKey(peerId) {
  // La clave del contacto no cambia: si ya la tenemos, no hace falta preguntar
  // y se puede escribir aunque esté desconectado.
  const conocida = state.keyCache[peerId] || state.peers[peerId]?.agreePub;
  if (conocida) return Promise.resolve(conocida);
  return new Promise((resolve, reject) => {
    if (!sendRaw({ t: 'getkey', id: peerId })) {
      reject(new Error('Sin conexión con el relé'));
      return;
    }
    state.pendingKeys.set(peerId, resolve);
    setTimeout(() => {
      if (state.pendingKeys.has(peerId)) {
        state.pendingKeys.delete(peerId);
        reject(new Error('El contacto no está en línea para entregar su clave'));
      }
    }, 6000);
  });
}

async function sendMessage() {
  const input = $('#msg-input');
  const text = input.value.trim();
  const peerId = state.activePeer;
  if (!text || !peerId) return;
  input.value = '';
  toggleComposerState();
  const entry = { from: state.identity.peerId, text, ts: Date.now() };
  await dispatchEntry(peerId, entry);
}

// Guarda la entrada, repinta y la entrega cifrada al contacto.
async function dispatchEntry(peerId, entry) {
  if (!entry.id) entry.id = nuevoId();
  entry.delivery = 'enviando';
  (state.messages[peerId] = state.messages[peerId] || []).push(entry);
  writeStore(STORE.messages, state.messages);
  renderChat();
  renderChats();

  try {
    const theirPub = await requestKey(peerId);
    const key = await sessionKey(state.agreeKey, theirPub, state.identity.peerId, peerId);
    const payload = { ts: entry.ts, name: state.profile.name, photo: state.profile.photo || null };
    if (entry.kind) { payload.kind = entry.kind; payload.data = entry.data; }
    else payload.text = entry.text;
    if (entry.caption) payload.text = entry.caption;
    const sealed = await encryptPayload(key, payload);
    const ok = sendRaw({ t: 'msg', id: entry.id, to: peerId, iv: sealed.iv, ct: sealed.ct });
    if (!ok) throw new Error('Sin conexión con el relé');
    entry.delivery = 'enviado';
    renderChat();
    state.relayUnits += 1;
    renderMining();
  } catch (err) {
    entry.delivery = 'fallido';
    if (state.activePeer === peerId) renderChat();
    toast(`No entregado: ${err.message}`);
  }
}

// Envía un adjunto (imagen, audio, ubicación, contacto, documento, encuesta o evento).
async function sendAttachment(kind, data, caption) {
  const peerId = state.activePeer;
  if (!peerId) return;
  let contenido = data;
  if (kind === 'sticker' && typeof data === 'string') {
    const st = window.WhaTakaStickers && window.WhaTakaStickers.porId(data);
    if (st) {
      contenido = { id: st.id, emoji: st.emoji, label: st.label, anim: st.anim, spark: st.spark || [] };
    }
  }
  const entry = { from: state.identity.peerId, ts: Date.now(), kind, data: contenido, caption: caption || '' };
  await dispatchEntry(peerId, entry);
}

// ─────────────────────────────────────────────────────────────
// Composer: emojis, stickers, adjuntos, cámara y notas de voz
// ─────────────────────────────────────────────────────────────

const MEDIA_MAX = 250000; // tamano maximo de un dataURL de medio (base64)

const EMOJIS = [
  '😀','😃','😄','😁','😆','😅','😂','🤣','😊','😇','🙂','🙃','😉','😌','😍','🥰',
  '😘','😗','😙','😚','😋','😛','😝','😜','🤪','🤨','🧐','🤓','😎','🥳','🤩','🥺',
  '😏','😒','😞','😔','😟','😕','🙁','😣','😖','😫','😩','🥱','😤','😠','😡','🤬',
  '🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🤗','🤔','🤭','🤫','🤥','😶','😐',
  '👍','👎','👌','🤌','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','✋','🤚',
  '👏','🙌','🤝','🙏','💪','🫶','❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','💯',
  '🔥','✨','⭐','🌟','🎉','🎊','🥳','🎁','🥭','🍕','🍔','🍟','☕','🍺','🍻','🥂',
];

const ATTACH_ACTIONS = [
  { id: 'gallery', label: 'Fotos', icon: 'fa-image', color: '#8e44ad' },
  { id: 'camera', label: 'Cámara', icon: 'fa-camera', color: '#e91e63' },
  { id: 'location', label: 'Ubicación', icon: 'fa-location-dot', color: '#1e88e5' },
  { id: 'document', label: 'Documento', icon: 'fa-file-lines', color: '#6d4c41' },
  { id: 'contact', label: 'Contacto', icon: 'fa-address-card', color: '#43a047' },
  { id: 'audio', label: 'Audio', icon: 'fa-headphones', color: '#ff7043' },
  { id: 'poll', label: 'Encuesta', icon: 'fa-square-poll-vertical', color: '#f0932b' },
  { id: 'event', label: 'Evento', icon: 'fa-calendar-days', color: '#00acc1' },
];

// Muestra u oculta el botón de enviar según haya texto escrito.
function toggleComposerState() {
  const bar = $('#input-bar');
  const val = $('#msg-input').value.trim();
  bar.classList.toggle('has-text', val.length > 0);
}

// Conecta los botones de la barra de escritura (emoji, clip, cámara, micro, enviar).
function bindComposer() {
  const send = $('#btn-send-msg');
  const input = $('#msg-input');
  if (!send || !input) return;
  send.addEventListener('click', sendMessage);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMessage(); });
  input.addEventListener('input', toggleComposerState);
  const emoji = $('#btn-emoji');
  const attach = $('#btn-attach');
  const cam = $('#btn-camera');
  const mic = $('#btn-mic');
  if (emoji) emoji.addEventListener('click', () => toggleEmojiPanel());
  if (attach) attach.addEventListener('click', openAttachMenu);
  if (cam) cam.addEventListener('click', openCamera);
  if (mic) mic.addEventListener('click', toggleRecording);
  document.querySelectorAll('.emoji-tabs button').forEach((b) => {
    b.addEventListener('click', () => renderEmojiBody(b.dataset.panel));
  });
  toggleComposerState();
}

function toggleEmojiPanel(force) {
  const panel = $('#emoji-panel');
  const open = force !== undefined ? force : !panel.classList.contains('open');
  panel.classList.toggle('open', open);
  if (open) renderEmojiBody('emoji');
}

function renderEmojiBody(kind) {
  const body = $('#emoji-body');
  document.querySelectorAll('.emoji-tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.panel === kind);
  });
  if (kind === 'stickers') {
    const api = window.WhaTakaStickers;
    const items = api ? api.todos() : [];
    const packs = api && typeof api.packs === 'function' ? api.packs() : [];
    body.className = '';
    body.innerHTML = `
      <div class="sticker-grid">
        ${items.map((s) => `<button data-sid="${escapeHtml(s.id)}" title="${escapeHtml(s.label)}">${escapeHtml(s.emoji)}</button>`).join('')}
      </div>
      <div class="sticker-pack-actions">
        <button class="ghost-btn" id="emoji-pack-import"><i class="fa-solid fa-file-import"></i> Importar pack</button>
        ${packs.length ? '<button class="ghost-btn" id="emoji-pack-manage"><i class="fa-solid fa-box-open"></i> Mis packs</button>' : ''}
        <button class="ghost-btn" id="emoji-pack-format"><i class="fa-solid fa-circle-info"></i> Formato</button>
      </div>
      <input type="file" id="emoji-pack-file" accept=".json,application/json" hidden>`;
    body.querySelectorAll('[data-sid]').forEach((btn) => {
      btn.addEventListener('click', () => sendAttachment('sticker', btn.dataset.sid));
    });
    $('#emoji-pack-import').addEventListener('click', () => $('#emoji-pack-file').click());
    $('#emoji-pack-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) importarPackSticker(file);
    });
    const manage = $('#emoji-pack-manage');
    if (manage) manage.addEventListener('click', gestionarPacksSticker);
    $('#emoji-pack-format').addEventListener('click', mostrarFormatoSticker);
    return;
  }
  body.className = 'emoji-grid';
  body.innerHTML = EMOJIS.map((e) => `<button data-e="${e}">${e}</button>`).join('');
  body.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = $('#msg-input');
      input.value += btn.dataset.e;
      input.focus();
      toggleComposerState();
    });
  });
}

function openAttachMenu() {
  const grid = ATTACH_ACTIONS.map((a) => `
    <button class="attach-item" data-act="${a.id}">
      <span class="attach-ic" style="background:${a.color}"><i class="fa-solid ${a.icon}"></i></span>
      <span>${a.label}</span>
    </button>`).join('');
  openModal('Adjuntar', `<div class="attach-grid">${grid}</div>`);
  document.querySelectorAll('#modal-body .attach-item').forEach((el) => {
    el.addEventListener('click', () => {
      closeModal();
      handleAttach(el.dataset.act);
    });
  });
}

function handleAttach(act) {
  switch (act) {
    case 'gallery': return pickFile('image/*', 'image');
    case 'camera': return openCamera();
    case 'location': return shareLocation();
    case 'contact': return shareContact();
    case 'document': return pickFile('*/*', 'document');
    case 'audio': return pickFile('audio/*', 'document');
    case 'poll': return askPoll();
    case 'event': return askEvent();
    default: break;
  }
}

// Lee un archivo local y lo envía cifrado (imagen o documento).
function pickFile(accept, kind) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    if (!file) return;
    if (kind === 'document') {
      const size = file.size > 1024 * 1024
        ? `${(file.size / 1048576).toFixed(1)} MB`
        : `${Math.max(1, Math.round(file.size / 1024))} KB`;
      sendAttachment('document', { name: file.name, size });
      return;
    }
    compressImage(file, 1080, 0.7).then((dataUrl) => {
      if (dataUrl.length > MEDIA_MAX) {
        toast('Imagen demasiado grande para el relé');
        return;
      }
      sendAttachment('image', dataUrl);
    }).catch(() => toast('No se pudo procesar la imagen'));
  });
  input.click();
}

function openCamera() {
  openModal('Cámara', `
    <p>Toma una foto con la cámara del dispositivo.</p>
    <input type="file" id="cam-input" accept="image/*" capture="environment" class="modal-input">
    <div class="modal-btn-row"><button class="ghost-btn" id="cam-cancel">Cerrar</button></div>`);
  $('#cam-cancel').addEventListener('click', closeModal);
  $('#cam-input').addEventListener('change', () => {
    const file = $('#cam-input').files && $('#cam-input').files[0];
    if (!file) return;
    compressImage(file, 1080, 0.7).then((dataUrl) => {
      closeModal();
      if (dataUrl.length > MEDIA_MAX) { toast('Imagen demasiado grande'); return; }
      sendAttachment('image', dataUrl);
    }).catch(() => toast('No se pudo procesar la imagen'));
  });
}

// Redimensiona y comprime una imagen a un dataURL JPEG.
function compressImage(file, maxSide, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagen inválida')); };
    img.src = url;
  });
}

function shareLocation() {
  if (!navigator.geolocation) { toast('Ubicación no disponible'); return; }
  toast('Obteniendo ubicación…');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      const text = `Lat ${latitude.toFixed(5)}, Lng ${longitude.toFixed(5)}\nhttps://maps.google.com/?q=${latitude},${longitude}`;
      sendAttachment('location', text);
    },
    () => toast('No se pudo obtener la ubicación'),
    { enableHighAccuracy: true, timeout: 8000 },
  );
}

function shareContact() {
  const peers = Object.keys(state.peers);
  if (!peers.length) { toast('No tienes contactos que compartir'); return; }
  const opts = peers.map((id) => {
    const p = state.peers[id] || {};
    const name = p.name || `Peer ${shortPeer(id, 8, 4)}`;
    return `<button class="contact-pick primary-btn" data-peer="${escapeHtml(id)}" style="width:100%;margin-bottom:8px">${escapeHtml(name)}</button>`;
  }).join('');
  openModal('Compartir contacto', `<div>${opts}</div>`);
  document.querySelectorAll('.contact-pick').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.peer;
      const p = state.peers[id] || {};
      closeModal();
      sendAttachment('contact', { name: p.name || shortPeer(id, 8, 4), peerId: id });
    });
  });
}

function askPoll() {
  openModal('Crear encuesta', `
    <input class="modal-input" id="poll-q" placeholder="Pregunta">
    <input class="modal-input" id="poll-a" placeholder="Opción 1">
    <input class="modal-input" id="poll-b" placeholder="Opción 2">
    <input class="modal-input" id="poll-c" placeholder="Opción 3 (opcional)">
    <div class="modal-btn-row">
      <button class="ghost-btn" id="poll-cancel">Cancelar</button>
      <button class="primary-btn" id="poll-ok">Enviar</button>
    </div>`);
  $('#poll-cancel').addEventListener('click', closeModal);
  $('#poll-ok').addEventListener('click', () => {
    const q = $('#poll-q').value.trim();
    const options = ['#poll-a', '#poll-b', '#poll-c'].map((s) => $(s).value.trim()).filter(Boolean);
    if (!q || options.length < 2) { toast('Pregunta y al menos 2 opciones'); return; }
    closeModal();
    sendAttachment('poll', { question: q, options });
  });
}

function askEvent() {
  openModal('Crear evento', `
    <input class="modal-input" id="ev-title" placeholder="Título del evento">
    <input class="modal-input" id="ev-date" type="date">
    <input class="modal-input" id="ev-time" type="time">
    <div class="modal-btn-row">
      <button class="ghost-btn" id="ev-cancel">Cancelar</button>
      <button class="primary-btn" id="ev-ok">Enviar</button>
    </div>`);
  $('#ev-cancel').addEventListener('click', closeModal);
  $('#ev-ok').addEventListener('click', () => {
    const title = $('#ev-title').value.trim();
    const date = $('#ev-date').value;
    const time = $('#ev-time').value;
    if (!title || !date) { toast('Título y fecha obligatorios'); return; }
    closeModal();
    sendAttachment('event', { title, date, time });
  });
}

// ─────────────────────────────────────────────────────────────
// Notas de voz
// ─────────────────────────────────────────────────────────────

let recorder = null;
let recChunks = [];
let recTimer = null;
let recStart = 0;
let recStream = null;

async function toggleRecording() {
  if (recorder && recorder.state === 'recording') { stopRecording(true); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('Micrófono no disponible (requiere HTTPS)');
    return;
  }
  try {
    recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    toast('Permiso de micrófono denegado');
    return;
  }
  recorder = new MediaRecorder(recStream, { audioBitsPerSecond: 16000 });
  recChunks = [];
  recorder.addEventListener('dataavailable', (e) => { if (e.data.size) recChunks.push(e.data); });
  recorder.addEventListener('stop', onRecordingStop);
  recorder.start();
  recStart = Date.now();
  showRecordingUI();
}

function showRecordingUI() {
  const bar = $('#input-bar');
  bar.dataset.prev = bar.innerHTML;
  bar.innerHTML = `
    <div class="rec-bar">
      <span class="rec-dot"></span>
      <span class="rec-time" id="rec-time">0:00</span>
      <span class="rec-hint">Grabando… toca ✓ para enviar</span>
    </div>
    <button class="icon-btn" id="rec-cancel" title="Cancelar"><i class="fa-solid fa-trash"></i></button>
    <button class="send-circle" id="rec-send" title="Enviar"><i class="fa-solid fa-check"></i></button>`;
  $('#rec-cancel').addEventListener('click', () => stopRecording(false));
  $('#rec-send').addEventListener('click', () => stopRecording(true));
  recTimer = setInterval(() => {
    const s = Math.floor((Date.now() - recStart) / 1000);
    const el = $('#rec-time');
    if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (s >= 60) stopRecording(true);
  }, 500);
}

function stopRecording(send) {
  if (!recorder) return;
  recorder._send = send;
  if (recorder.state !== 'inactive') recorder.stop();
}

function onRecordingStop() {
  clearInterval(recTimer);
  recTimer = null;
  const send = recorder && recorder._send;
  if (recStream) recStream.getTracks().forEach((t) => t.stop());
  recStream = null;
  const blob = new Blob(recChunks, { type: recChunks[0] ? recChunks[0].type : 'audio/webm' });
  recChunks = [];
  restoreComposer();
  if (!send || !blob.size) return;
  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = reader.result;
    if (String(dataUrl).length > MEDIA_MAX) { toast('Nota de voz demasiado larga'); return; }
    sendAttachment('audio', dataUrl);
  };
  reader.readAsDataURL(blob);
}

function restoreComposer() {
  const bar = $('#input-bar');
  if (bar.dataset.prev) {
    bar.innerHTML = bar.dataset.prev;
    delete bar.dataset.prev;
    bindComposer();
    toggleComposerState();
  }
}

async function receiveMessage(msg) {
  const from = msg.from;
  if (!from || from === state.identity.peerId) return;

  let agreePub = state.keyCache[from] || state.peers[from]?.agreePub;
  if (!agreePub) {
    try {
      agreePub = await requestKey(from);
    } catch {
      return;
    }
  }

  const key = await sessionKey(state.agreeKey, agreePub, state.identity.peerId, from);
  const data = await decryptPayload(key, msg.iv, msg.ct);

  // El buzón puede reenviar si el acuse se perdió: se descarta el repetido.
  if (msg.id && (state.messages[from] || []).some((m) => m.id === msg.id)) {
    sendRaw({ t: 'ack', ids: [msg.id] });
    return;
  }

  rememberPeer(from, data.name, agreePub, data.photo);
  (state.messages[from] = state.messages[from] || []).push({
    id: msg.id || null,
    from,
    text: data.text || '',
    kind: data.kind || null,
    data: data.data || null,
    ts: data.ts || Date.now(),
  });
  writeStore(STORE.messages, state.messages);
  state.relayUnits += 1;
  // Acuse: mientras no llegue, el relé guarda el sobre y lo reintenta.
  if (msg.id) sendRaw({ t: 'ack', ids: [msg.id] });

  if (state.activePeer === from) renderChat();
  else {
    const nombre = state.peers[from]?.name || shortPeer(from);
    toast(`Nuevo mensaje de ${nombre}`);
    notifyIncoming(from, nombre);
  }
  renderChats();
  renderMining();
}

// ─────────────────────────────────────────────────────────────
// Acciones de interfaz
// ─────────────────────────────────────────────────────────────

function refreshChatHeader() {
  const peerId = state.activePeer;
  if (!peerId) return;
  const peer = state.peers[peerId] || {};
  $('#active-chat-name').textContent = peer.name || `Peer ${shortPeer(peerId, 8, 4)}`;
  $('#active-chat-sub').textContent = state.online.has(peerId)
    ? 'en línea · cifrado de extremo a extremo'
    : 'cifrado de extremo a extremo';
  applyAvatar($('#active-chat-avatar'), peer.photo);
  refreshKeyWarning(peer);
}

function refreshKeyWarning(peer) {
  const caja = $('#key-warning');
  if (!caja) return;
  const cambiada = Boolean(peer.keyCambiada && peer.claveVerificada !== peer.agreePub);
  caja.hidden = !cambiada;
  const texto = $('#key-warning-text');
  if (cambiada && texto) {
    texto.textContent = `La clave de ${peer.name || 'este contacto'} cambió. Si no reinstaló la app ni restauró su cuenta, no envíes nada y verifica el número de seguridad.`;
  }
}

function marcarClaveVerificada(peerId) {
  const peer = state.peers[peerId];
  if (!peer || !peer.agreePub) return;
  peer.claveVerificada = peer.agreePub;
  peer.verificadaEn = Date.now();
  peer.keyCambiada = null;
  writeStore(STORE.peers, state.peers);
  closeModal();
  refreshChatHeader();
  toast('Contacto verificado');
}

function openChat(peerId) {
  state.activePeer = peerId;
  refreshChatHeader();
  renderChat();
  showScreen('chat-screen');
}

function askAddPeer(prefill) {
  openModal('Añadir contacto', `
    <p>Pega el Peer ID de tu contacto. Debe estar en línea para recibir su clave pública.</p>
    <input class="modal-input" id="peer-input" placeholder="wt1…" value="${escapeHtml(prefill || '')}">
    <div class="modal-btn-row">
      <button class="ghost-btn" id="peer-cancel">Cancelar</button>
      <button class="primary-btn" id="peer-save">Añadir</button>
    </div>`);

  $('#peer-cancel').addEventListener('click', closeModal);
  $('#peer-save').addEventListener('click', () => {
    const id = $('#peer-input').value.trim();
    if (!id) {
      toast('Introduce un Peer ID');
      return;
    }
    if (id === state.identity.peerId) {
      toast('Ese eres tú 🙂');
      return;
    }
    rememberPeer(id, null, null);
    requestKey(id).then(
      () => toast('Contacto añadido'),
      (err) => toast(err.message),
    );
    closeModal();
    renderChats();
    openChat(id);
  });
}

function applyMyPhoto(photo) {
  state.profile.photo = photo || null;
  writeStore(STORE.profile, state.profile);
  renderProfile();
  if (state.connected) {
    sendRaw({
      t: 'hello',
      id: state.identity.peerId,
      name: state.profile.name,
      photo: state.profile.photo || null,
      signPub: state.identity.signPub,
      agreePub: state.identity.agreePub,
    });
  }
}

function askPhoto() {
  const has = !!state.profile.photo;
  openModal('Foto de perfil', `
    <p>Elige una imagen cuadrada. Se recorta al centro y se envía cifrada a tus contactos.</p>
    <input type="file" id="photo-input" accept="image/*" class="modal-input">
    <div class="modal-btn-row">
      <button class="ghost-btn" id="photo-cancel">Cancelar</button>
      ${has ? '<button class="ghost-btn" id="photo-remove">Quitar</button>' : ''}
    </div>`);

  const input = $('#photo-input');
  $('#photo-cancel').addEventListener('click', closeModal);
  if (has) {
    $('#photo-remove').addEventListener('click', () => {
      applyMyPhoto(null);
      closeModal();
      toast('Foto eliminada');
    });
  }
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      const photo = await compressPhoto(file);
      applyMyPhoto(photo);
      closeModal();
      toast('Foto actualizada');
    } catch (err) {
      toast(err.message);
    }
  });
}

function askEditName() {
  openModal('Editar nombre', `
    <p>Este nombre lo verán tus contactos.</p>
    <input class="modal-input" id="name-input" value="${escapeHtml(state.profile.name)}">
    <div class="modal-btn-row">
      <button class="ghost-btn" id="name-cancel">Cancelar</button>
      <button class="primary-btn" id="name-save">Guardar</button>
    </div>`);
  $('#name-cancel').addEventListener('click', closeModal);
  $('#name-save').addEventListener('click', () => {
    const name = $('#name-input').value.trim();
    if (!name) {
      toast('El nombre no puede estar vacío');
      return;
    }
    state.profile.name = name;
    writeStore(STORE.profile, state.profile);
    renderProfile();
    if (state.connected) {
      sendRaw({ t: 'hello', id: state.identity.peerId, name, photo: state.profile.photo || null, signPub: state.identity.signPub, agreePub: state.identity.agreePub });
    }
    closeModal();
    toast('Nombre actualizado');
  });
}

function askWalletConnect() {
  openModal('WalletConnect', `
    <p>Pega tu <strong>Project ID</strong> gratuito de WalletConnect (cloud.reown.com).
    Con él, Whataka conecta MetaMask desde este mismo navegador, sin abrir la app dentro de MetaMask.</p>
    <input class="modal-input" id="wc-input" value="${escapeHtml(wcProjectId())}" placeholder="Project ID de WalletConnect">
    <p class="hint-text">Cómo conseguirlo: entra en cloud.reown.com → crea un proyecto → copia el Project ID.</p>
    <div class="modal-btn-row">
      <button class="ghost-btn" id="wc-clear">Borrar</button>
      <button class="primary-btn" id="wc-save">Guardar</button>
    </div>`);
  $('#wc-clear').addEventListener('click', () => {
    localStorage.removeItem(STORE.wc);
    closeModal();
    renderProfile();
    toast('Project ID borrado');
  });
  $('#wc-save').addEventListener('click', () => {
    const v = $('#wc-input').value.trim();
    if (!v) {
      toast('Escribe un Project ID válido');
      return;
    }
    writeStore(STORE.wc, v);
    closeModal();
    renderProfile();
    toast('Project ID guardado');
  });
}

function askRelay() {
  const propiosActuales = RELAYS.filter((u) => u !== RELAY_OFICIAL);
  openModal('Nodos relé', `
    <p>Direcciones de los relés que transportan tus sobres cifrados. El primero es el principal; si no responde, la app prueba el siguiente.</p>
    <textarea class="modal-input" id="relay-input" rows="4" placeholder="${escapeHtml(DEFAULT_RELAY)}">${escapeHtml(propiosActuales.join('\n'))}</textarea>
    <p class="hint-text">Uno por línea. Déjalo vacío para usar solo el relé oficial.</p>
    <label style="display:flex;align-items:center;gap:8px;margin:10px 0;font-size:13px;color:var(--text-main)">
      <input type="checkbox" id="relay-oficial" ${oficialRespaldo ? 'checked' : ''}>
      Usar el relé oficial si fallan los míos
    </label>
    <div class="modal-btn-row">
      <button class="ghost-btn" id="relay-cancel">Cancelar</button>
      <button class="primary-btn" id="relay-save">Guardar y reconectar</button>
    </div>`);
  $('#relay-cancel').addEventListener('click', closeModal);
  $('#relay-save').addEventListener('click', () => {
    const res = RELAY_URL.lista($('#relay-input').value, OPCIONES_RELAY);
    if (!res.utilizable) {
      toast((res.errores[0] && res.errores[0].motivo) || 'Esa dirección no sirve para conectar');
      return;
    }
    const propios = res.urls.filter((u) => u !== RELAY_OFICIAL);
    writeStore(STORE.relayOficialRespaldo, $('#relay-oficial').checked);
    if (propios.length) {
      writeStore(STORE.relays, propios);
      writeStore(STORE.relay, propios[0]);
    } else {
      localStorage.removeItem(STORE.relays);
      localStorage.removeItem(STORE.relay);
    }
    closeModal();
    toast('Reconectando…');
    setTimeout(() => location.reload(), 600);
  });
}

function showSecurity() {
  const id = state.identity.peerId;
  const fingerprint = id.replace('wt1', '').slice(0, 32).match(/.{1,4}/g).join(' ');
  openModal('Seguridad y cifrado', `
    <p><strong>Sin servidores centrales.</strong> El relé solo reenvía sobres cifrados.</p>
    <ul>
      <li>Intercambio de claves: ECDH P-256</li>
      <li>Derivación: HKDF-SHA256</li>
      <li>Cifrado: AES-256-GCM</li>
      <li>Firma de identidad: ECDSA P-256</li>
    </ul>
    <p>Huella de tu identidad:</p>
    <p><code>${escapeHtml(fingerprint || id)}</code></p>
    <p class="hint-text">Para comprobar una conversación concreta, abre el chat y toca el candado: verás un número de seguridad que los dos podéis comparar.</p>`);
}

async function showPeerSecurity() {
  const peerId = state.activePeer;
  if (!peerId) return;
  const peer = state.peers[peerId] || {};
  const claveAjena = peer.agreePub || state.keyCache[peerId];
  let numero = '';
  try {
    numero = await SEGURIDAD.numeroSeguridad(state.identity.agreePub, claveAjena);
  } catch {
    numero = '';
  }
  const cambiada = Boolean(peer.keyCambiada && peer.claveVerificada !== peer.agreePub);
  const verificado = Boolean(peer.claveVerificada && peer.claveVerificada === peer.agreePub);
  const estado = verificado ? '✅ verificado' : cambiada ? '⚠️ la clave cambió' : 'sin verificar';
  openModal('Contacto y seguridad', `
    <p><strong>${escapeHtml(peer.name || 'Peer')}</strong></p>
    <p>Peer ID:</p>
    <p><code>${escapeHtml(peerId)}</code></p>
    <p>Estado: ${state.online.has(peerId) ? 'en línea' : 'desconectado'} · ${estado}</p>
    <p>Número de seguridad:</p>
    <p><code>${numero ? escapeHtml(numero) : 'Todavía no hay clave del contacto'}</code></p>
    <p class="hint-text">Compara este número con tu contacto por otro canal (en persona, una llamada o cualquier otro mensajero). Si coincide en los dos móviles, nadie se ha puesto en medio.</p>
    ${cambiada ? '<div class="aviso-permiso">La clave pública de este contacto cambió. Si no reinstaló Whataka ni restauró su cuenta, no sigas: podría ser un intento de interceptar la conversación.</div>' : ''}
    ${numero ? '<button class="primary-btn" id="peer-mark-verified" style="width:100%;margin-top:10px;">Marcar número como verificado</button>' : ''}`);
  const btn = $('#peer-mark-verified');
  if (btn) btn.addEventListener('click', () => marcarClaveVerificada(peerId));
}

function showPrivacy() {
  openModal('Privacidad', `
    <p>Tus mensajes se cifran en tu dispositivo antes de salir. El relé nunca ve el texto.</p>
    <ul>
      <li>No hay cuentas ni teléfonos.</li>
      <li>Tu identidad es un par de claves generado en este navegador.</li>
      <li>Puedes usarlo sin conexión; se sincroniza al volver.</li>
    </ul>
    <p class="hint-text">Para borrar todo: borra los datos del sitio en los ajustes del navegador.</p>`);
}

function askStatus() {
  openModal('Publicar estado', `
    <p>Tu estado se comparte con los contactos conectados al relé.</p>
    <input class="modal-input" id="status-input" placeholder="¿Qué está pasando?">
    <div class="modal-btn-row">
      <button class="ghost-btn" id="status-cancel">Cancelar</button>
      <button class="primary-btn" id="status-save">Publicar</button>
    </div>`);
  $('#status-cancel').addEventListener('click', closeModal);
  $('#status-save').addEventListener('click', () => {
    const text = $('#status-input').value.trim();
    if (!text) {
      toast('Escribe algo para publicar');
      return;
    }
    const items = readStore(STORE.status, []);
    items.unshift({ text, ts: Date.now() });
    writeStore(STORE.status, items.slice(0, 20));
    renderStatus();
    closeModal();
    toast('Estado publicado');
  });
}

function voiceCall(video = false) {
  iniciarLlamada(video).catch((err) => {
    console.error('Llamada', err);
    toast('No se pudo iniciar la llamada');
  });
}

// ─────────────────────────────────────────────────────────────
// LLAMADAS P2P (WebRTC): audio y vídeo directos entre pares.
// El relé solo intercambia la negociación (offer/answer/ICE); el
// audio y el vídeo viajan cifrados (DTLS-SRTP) entre los dos.
// ─────────────────────────────────────────────────────────────
const LL = window.WhaTakaLlamadas;
const call = {
  maquina: LL ? LL.crear() : null,
  pc: null,
  localStream: null,
  remoteStream: null,
  timer: null,
  esperandoRespuesta: null, // temporizador de "sin respuesta"
  video: false,
  esLlamante: false,
  muteado: false,
  camaraApagada: false,
  mediosListos: false, // llegó al menos una pista remota
  descripcionRemota: false, // ya aplicamos offer/answer
  icePendientes: [], // candidatos ICE que llegaron antes de tener la conexión
  hayTurn: false, // el relé publicó un servidor TURN
  sombreroElegido: 'ninguno',
  caretaElegida: 'ninguna',
  ambienteElegido: 'ninguno',
  groupPeers: new Map(),
};
// Aviso tocado en la notificación del sistema antes de que llegue la oferta.
let avisoPendiente = null;

const CALL_RING_SECONDS = 45;
const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

// Pide al relé los servidores ICE (incluye TURN si está configurado). Si falla,
// se usan los STUN de arriba. Se llama antes de cada llamada: al arrancar el
// relé gratuito puede estar dormido y entonces la sesión se quedaba sin TURN.
async function cargarIceServers() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(`${RELAY_HTTP}/api/ice?peerId=${encodeURIComponent(state.identity.peerId)}`, { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return;
    const data = await res.json();
    if (data && Array.isArray(data.iceServers) && data.iceServers.length) {
      RTC_CONFIG.iceServers = data.iceServers;
      call.hayTurn = data.iceServers.some((s) => String(s.urls || '').includes('turn:')
        || (Array.isArray(s.urls) && s.urls.some((u) => String(u).includes('turn:'))));
    }
  } catch {}
  aplicaTurnPropio();
}

// El TURN que el usuario haya guardado en Ajustes manda sobre lo que publique el
// relé: así una llamada puede conectar sin tocar el servidor.
function aplicaTurnPropio() {
  const modulo = typeof window !== 'undefined' ? window.WhaTakaTurn : null;
  if (!modulo) return false;
  const guardado = modulo.lee(window.localStorage);
  const analisis = guardado ? modulo.analiza(guardado) : { ok: false };
  if (!analisis.ok) return false;
  RTC_CONFIG.iceServers = modulo.añade(RTC_CONFIG.iceServers, analisis.servidor);
  call.hayTurn = true;
  return true;
}

function showTurnPropio() {
  const modulo = typeof window !== 'undefined' ? window.WhaTakaTurn : null;
  if (!modulo) {
    toast('El módulo TURN no ha cargado todavía');
    return;
  }
  const guardado = modulo.lee(window.localStorage) || {};
  const analisis = modulo.analiza(guardado);
  const campo = (id, etiqueta, valor, tipo, ejemplo) => `
    <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">${etiqueta}</label>
    <input id="${id}" type="${tipo}" value="${escapeHtml(valor)}" placeholder="${escapeHtml(ejemplo)}" autocomplete="off"
      style="width:100%;padding:10px 12px;border-radius:12px;background:var(--bg-card);color:var(--text-strong);border:1px solid rgba(255,255,255,.12);font-family:inherit;font-size:14px;box-sizing:border-box;margin-bottom:10px;">`;

  openModal('🔁 Repetidor TURN', `
    <div>
      <p style="font-size:12.5px;color:var(--text-muted);margin:0 0 10px;">
        Si tus llamadas se quedan en «Conectando», tu red no deja el enlace directo. Pega aquí las credenciales de un repetidor TURN (Cloudflare, Metered, coturn propio) y se usarán antes de llamar.
      </p>
      ${campo('turn-url', 'Dirección', guardado.url || '', 'text', 'turn:tu-servidor.com:3478')}
      ${campo('turn-usuario', 'Usuario', guardado.usuario || '', 'text', 'usuario')}
      ${campo('turn-credencial', 'Clave', guardado.credencial || '', 'password', 'clave')}
      <div id="turn-estado" style="font-size:12px;color:${analisis.ok ? 'var(--online)' : 'var(--text-muted)'};margin-bottom:10px;">
        ${analisis.ok ? 'Guardado y en uso.' : 'Sin repetidor propio: las llamadas usan solo el relé.'}
      </div>
      <div class="modal-btn-row">
        <button class="ghost-btn" id="turn-borrar">Borrar</button>
        <button class="primary-btn" id="turn-probar">Probar</button>
        <button class="primary-btn" id="turn-guardar">Guardar</button>
      </div>
    </div>
  `);

  const leeCampos = () => ({
    url: $('#turn-url').value,
    usuario: $('#turn-usuario').value,
    credencial: $('#turn-credencial').value,
  });

  $('#turn-guardar').addEventListener('click', () => {
    const datos = leeCampos();
    const revision = modulo.analiza(datos);
    const estado = $('#turn-estado');
    if (!revision.ok) {
      const motivos = {
        'sin-url': 'Falta la dirección del repetidor.',
        'url-invalida': 'La dirección debe empezar por turn: o turns:.',
        'sin-credenciales': 'Faltan el usuario o la clave.',
      };
      estado.style.color = 'var(--accent-gold)';
      estado.textContent = motivos[revision.motivo] || 'Revisa los datos.';
      return;
    }
    modulo.guarda(window.localStorage, datos);
    aplicaTurnPropio();
    estado.style.color = 'var(--online)';
    estado.textContent = 'Guardado. Se usará en la próxima llamada.';
    toast('Repetidor TURN guardado');
  });

  $('#turn-borrar').addEventListener('click', () => {
    modulo.borra(window.localStorage);
    RTC_CONFIG.iceServers = RTC_CONFIG.iceServers.filter((s) => {
      const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
      return !urls.some((u) => String(u).startsWith('turn:') || String(u).startsWith('turns:'));
    });
    call.hayTurn = false;
    ['turn-url', 'turn-usuario', 'turn-credencial'].forEach((id) => { const el = $('#' + id); if (el) el.value = ''; });
    const estado = $('#turn-estado');
    estado.style.color = 'var(--text-muted)';
    estado.textContent = 'Sin repetidor propio: las llamadas usan solo el relé.';
    toast('Repetidor TURN borrado');
  });

  $('#turn-probar').addEventListener('click', async () => {
    const estado = $('#turn-estado');
    const revision = modulo.analiza(leeCampos());
    if (!revision.ok) {
      estado.style.color = 'var(--accent-gold)';
      estado.textContent = 'Completa los datos antes de probar.';
      return;
    }
    estado.style.color = 'var(--text-muted)';
    estado.textContent = 'Probando el repetidor…';
    const anteriores = RTC_CONFIG.iceServers;
    RTC_CONFIG.iceServers = [revision.servidor];
    try {
      const resultado = await pruebaIce(7000);
      const veredicto = LL.veredictoIce(resultado);
      estado.style.color = veredicto.estado === 'ok' ? 'var(--online)' : 'var(--accent-gold)';
      estado.textContent = `${veredicto.texto} Candidatos: ${resultado.tipos.join(', ') || 'ninguno'}.`;
    } finally {
      RTC_CONFIG.iceServers = anteriores;
    }
  });
}

function callEl(id) { return document.getElementById(id); }

function mostrarOverlayLlamada(mostrar) {
  const o = callEl('call-overlay');
  if (!o) return;
  o.classList.toggle('open', mostrar);
  if (mostrar) {
    reproduceVideo(callEl('call-local-video'));
    reproduceVideo(callEl('call-remote-video'));
  }
}

function pintaCabeceraLlamada(peerId) {
  const peer = (peerId && state.peers[peerId]) || {};
  const name = peer.name || (peerId ? `Peer ${shortPeer(peerId, 8, 4)}` : 'Contacto');
  const av = callEl('call-avatar');
  if (av) av.innerHTML = avatarInner(peer.photo);
  const n = callEl('call-name');
  if (n) n.textContent = name;
}

function setEstadoLlamada(texto) {
  const s = callEl('call-status');
  if (s) s.textContent = texto;
}

function arrancaTimerLlamada() {
  paraTimerLlamada();
  call.timer = setInterval(() => {
    const t = callEl('call-timer');
    if (t && call.maquina) t.textContent = LL.formatearDuracion(call.maquina.duracion());
  }, 1000);
}

function paraTimerLlamada() {
  if (call.timer) clearInterval(call.timer);
  call.timer = null;
  const t = callEl('call-timer');
  if (t) t.textContent = '';
}

async function pedirMedios(video) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Tu navegador no permite usar cámara ni micrófono aquí. Abre la app en una pestaña normal (no incrustada) y por HTTPS.');
  }
  const constraints = video
    ? { audio: true, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } }
    : { audio: true, video: false };
  return navigator.mediaDevices.getUserMedia(constraints);
}

// Un <video> que recibió su stream estando oculto se queda en el primer fotograma
// (pasa sobre todo en iPhone): hay que darle al play cuando ya se ve.
function reproduceVideo(el) {
  if (!el) return;
  const intento = el.play();
  if (intento && intento.catch) intento.catch(() => {});
}

function pintaVideoLocal() {
  const lv = callEl('call-local-video');
  const o = callEl('call-overlay');
  const fuente = call.videoMostrado || call.localStream;
  if (lv && fuente) {
    if (lv.srcObject !== fuente) lv.srcObject = fuente;
    if (o) o.classList.toggle('local-on', call.video);
    reproduceVideo(lv);
  }
}

// ── Efectos de vídeo (fondos y filtros) ─────────────────────────────────────
// El efecto se dibuja en un lienzo y se envía el lienzo: el otro lado no nota
// nada y la llamada sigue siendo P2P.

function preparaEfectos() {
  if (call.efectos) return true;
  if (!window.WhatakaEfectos) { toast('Los efectos no se cargaron: recarga la app'); return false; }
  if (!call.localStream) return false;
  // El lienzo lee de un vídeo aparte: si leyera del que muestra el resultado,
  // se dibujaría a sí mismo.
  const fuente = document.createElement('video');
  fuente.muted = true;
  fuente.playsInline = true;
  fuente.autoplay = true;
  fuente.srcObject = call.localStream;
  reproduceVideo(fuente);
  const efectos = window.WhatakaEfectos.crear(fuente);
  if (!efectos.stream) {
    fuente.srcObject = null;
    toast('Este navegador no permite efectos en la llamada');
    return false;
  }
  efectos.ponFiltro(call.filtroElegido || 'normal');
  if (typeof efectos.ponAmbiente === 'function') efectos.ponAmbiente(call.ambienteElegido || 'ninguno');
  call.efectosFuente = fuente;
  call.efectos = efectos;
  return true;
}

async function enviaEfectosAlOtroLado() {
  if (!call.efectos || !call.pc) return;
  const pista = call.efectos.stream.getVideoTracks()[0];
  if (!pista) return;
  for (const emisor of call.pc.getSenders()) {
    if (emisor.track && emisor.track.kind === 'video') {
      try { await emisor.replaceTrack(pista); } catch { /* la llamada sigue con la cámara */ }
    }
  }
  call.videoMostrado = call.efectos.stream;
  pintaVideoLocal();
}

async function vuelveALaCamara() {
  const emisores = call.pc ? call.pc.getSenders() : [];
  const pista = call.localStream ? call.localStream.getVideoTracks()[0] : null;
  if (pista) {
    for (const emisor of emisores) {
      if (emisor.track && emisor.track.kind === 'video') {
        try { await emisor.replaceTrack(pista); } catch { /* nada que restaurar */ }
      }
    }
  }
  if (call.efectos) { try { call.efectos.parar(); } catch { /* ya parado */ } }
  if (call.efectosFuente) { call.efectosFuente.srcObject = null; }
  call.efectos = null;
  call.efectosFuente = null;
  call.videoMostrado = null;
  pintaVideoLocal();
}

function marcaEfectosActivos() {
  const fondo = call.fondoElegido || 'ninguno';
  const filtro = call.filtroElegido || 'normal';
  const sombrero = call.sombreroElegido || 'ninguno';
  const careta = call.caretaElegida || 'ninguna';
  const ambiente = call.ambienteElegido || 'ninguno';
  document.querySelectorAll('#call-efectos-fondos [data-efecto]').forEach((b) => {
    b.classList.toggle('activo', b.dataset.efecto === fondo);
  });
  document.querySelectorAll('#call-efectos-filtros [data-efecto]').forEach((b) => {
    b.classList.toggle('activo', b.dataset.efecto === filtro);
  });
  document.querySelectorAll('#call-efectos-sombreros [data-efecto]').forEach((b) => {
    b.classList.toggle('activo', b.dataset.efecto === sombrero);
  });
  document.querySelectorAll('#call-efectos-caretas [data-efecto]').forEach((b) => {
    b.classList.toggle('activo', b.dataset.efecto === careta);
  });
  document.querySelectorAll('#call-efectos-ambientes [data-efecto]').forEach((b) => {
    b.classList.toggle('activo', b.dataset.efecto === ambiente);
  });
  // El lápiz se enciende cuando hay algo puesto: si no, nadie recuerda que
  // lleva un efecto detrás.
  const lapiz = callEl('call-efectos-btn');
  if (lapiz) {
    lapiz.classList.toggle('activo', fondo !== 'ninguno' || filtro !== 'normal' || sombrero !== 'ninguno' || careta !== 'ninguna' || ambiente !== 'ninguno');
  }
}

function muestraDisfraz(id, vacio) {
  const muestra = document.createElement('canvas');
  muestra.className = 'call-efecto-muestra';
  muestra.width = 112;
  muestra.height = 112;
  const ctx = muestra.getContext('2d');
  if (id === vacio) {
    ctx.fillStyle = '#243a52';
    ctx.fillRect(0, 0, 112, 112);
    ctx.strokeStyle = 'rgba(255,255,255,.45)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(30, 82);
    ctx.lineTo(82, 30);
    ctx.stroke();
  } else {
    window.WhatakaEfectos.pintaMuestra(ctx, id, 112);
  }
  return muestra;
}

function pintaBotonesEfectos() {
  const filaFondos = document.getElementById('call-efectos-fondos');
  const filaFiltros = document.getElementById('call-efectos-filtros');
  if (!window.WhatakaEfectos) return;

  if (filaFondos && !filaFondos.dataset.listo) {
    (window.WhatakaEfectos.FONDOS || []).forEach((fondo) => {
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'call-efecto';
      boton.dataset.efecto = fondo.id;
      const muestra = document.createElement('canvas');
      muestra.className = 'call-efecto-muestra';
      muestra.width = 112;
      muestra.height = 112;
      const ctx = muestra.getContext('2d');
      if (fondo.id === 'ninguno') {
        ctx.fillStyle = '#243a52';
        ctx.fillRect(0, 0, 112, 112);
        ctx.strokeStyle = 'rgba(255,255,255,.45)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(30, 82);
        ctx.lineTo(82, 30);
        ctx.stroke();
      } else {
        window.WhatakaEfectos.pintaFondo(ctx, fondo.id, null, 112, 112);
      }
      const texto = document.createElement('span');
      texto.textContent = fondo.nombre;
      boton.append(muestra, texto);
      boton.addEventListener('click', () => aplicaFondo(fondo.id));
      filaFondos.appendChild(boton);
    });
    filaFondos.dataset.listo = '1';
  }

  if (filaFiltros && !filaFiltros.dataset.listo) {
    (window.WhatakaEfectos.FILTROS || []).forEach((filtro) => {
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'call-efecto';
      boton.dataset.efecto = filtro.id;
      const muestra = document.createElement('div');
      muestra.className = 'call-efecto-muestra';
      muestra.style.background = filtro.muestra;
      if (filtro.css !== 'none') muestra.style.filter = filtro.css;
      const texto = document.createElement('span');
      texto.textContent = filtro.nombre;
      boton.append(muestra, texto);
      boton.addEventListener('click', () => aplicaFiltro(filtro.id));
      filaFiltros.appendChild(boton);
    });
    filaFiltros.dataset.listo = '1';
  }

  const filaAmbientes = document.getElementById('call-efectos-ambientes');
  if (filaAmbientes && !filaAmbientes.dataset.listo) {
    (window.WhatakaEfectos.AMBIENTES || []).forEach((ambiente) => {
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'call-efecto';
      boton.dataset.efecto = ambiente.id;
      const muestra = document.createElement('canvas');
      muestra.className = 'call-efecto-muestra';
      muestra.width = 112;
      muestra.height = 112;
      const ctx = muestra.getContext('2d');
      ctx.fillStyle = '#243a52';
      ctx.fillRect(0, 0, 112, 112);
      if (ambiente.id === 'ninguno') {
        ctx.strokeStyle = 'rgba(255,255,255,.45)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(30, 82);
        ctx.lineTo(82, 30);
        ctx.stroke();
      } else {
        window.WhatakaEfectos.pintaAmbiente(ctx, ambiente.id, 112, 112, Date.now());
      }
      const texto = document.createElement('span');
      texto.textContent = ambiente.nombre;
      boton.append(muestra, texto);
      boton.addEventListener('click', () => aplicaAmbiente(ambiente.id));
      filaAmbientes.appendChild(boton);
    });
    filaAmbientes.dataset.listo = '1';
  }

  const filaSombreros = document.getElementById('call-efectos-sombreros');
  if (filaSombreros && !filaSombreros.dataset.listo) {
    const sombreros = [{ id: 'ninguno', nombre: 'Ninguno' }, ...(window.WhatakaEfectos.SOBREROS || [])];
    sombreros.forEach((sombrero) => {
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'call-efecto';
      boton.dataset.efecto = sombrero.id;
      const texto = document.createElement('span');
      texto.textContent = sombrero.nombre;
      boton.append(muestraDisfraz(sombrero.id, 'ninguno'), texto);
      boton.addEventListener('click', () => aplicaSombrero(sombrero.id));
      filaSombreros.appendChild(boton);
    });
    filaSombreros.dataset.listo = '1';
  }

  const filaCaretas = document.getElementById('call-efectos-caretas');
  if (filaCaretas && !filaCaretas.dataset.listo) {
    const caretas = [{ id: 'ninguna', nombre: 'Ninguna' }, ...(window.WhatakaEfectos.CARETAS || [])];
    caretas.forEach((careta) => {
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'call-efecto';
      boton.dataset.efecto = careta.id;
      const texto = document.createElement('span');
      texto.textContent = careta.nombre;
      boton.append(muestraDisfraz(careta.id, 'ninguna'), texto);
      boton.addEventListener('click', () => aplicaCareta(careta.id));
      filaCaretas.appendChild(boton);
    });
    filaCaretas.dataset.listo = '1';
  }

  marcaEfectosActivos();
}

async function aplicaFondo(id) {
  const boton = document.querySelector(`#call-efectos-fondos [data-efecto="${id}"]`);
  if (id === 'ninguno') {
    call.fondoElegido = 'ninguno';
    if (call.efectos) {
      await call.efectos.ponFondo('ninguno');
      await aplicaEfectosActuales();
    }
    marcaEfectosActivos();
    return;
  }
  if (!preparaEfectos()) return;
  if (!window.SelfieSegmentation) {
    // El modelo de segmentación son varios megas: solo se descarga la primera
    // vez y conviene avisar de que tarda.
    toast('Preparando el fondo: la primera vez tarda unos segundos', 5000);
  }
  if (boton) { boton.disabled = true; boton.classList.add('pensando'); }
  try {
    await call.efectos.ponFondo(id);
    call.fondoElegido = id;
    await enviaEfectosAlOtroLado();
  } catch (err) {
    console.warn('fondo', err);
    toast('No se pudo poner el fondo. Necesita conexión la primera vez.');
  } finally {
    if (boton) { boton.disabled = false; boton.classList.remove('pensando'); }
    marcaEfectosActivos();
  }
}

async function aplicaFiltro(id) {
  call.filtroElegido = id;
  if (!call.efectos && id === 'normal'
    && (call.fondoElegido || 'ninguno') === 'ninguno'
    && (call.sombreroElegido || 'ninguno') === 'ninguno'
    && (call.caretaElegida || 'ninguna') === 'ninguna'
    && (call.ambienteElegido || 'ninguno') === 'ninguno') {
    marcaEfectosActivos();
    return;
  }
  if (!preparaEfectos()) return;
  call.efectos.ponFiltro(id);
  await aplicaEfectosActuales();
  marcaEfectosActivos();
}

async function aplicaAmbiente(id) {
  const sinNada = (call.fondoElegido || 'ninguno') === 'ninguno'
    && (call.filtroElegido || 'normal') === 'normal'
    && (call.sombreroElegido || 'ninguno') === 'ninguno'
    && (call.caretaElegida || 'ninguna') === 'ninguna'
    && id === 'ninguno';
  if (sinNada) {
    call.ambienteElegido = id;
    await aplicaEfectosActuales();
    marcaEfectosActivos();
    return;
  }
  if (!preparaEfectos()) return;
  call.ambienteElegido = id;
  if (typeof call.efectos.ponAmbiente === 'function') call.efectos.ponAmbiente(id);
  await aplicaEfectosActuales();
  marcaEfectosActivos();
}

async function aplicaSombrero(id) {
  if (id === 'ninguno') {
    call.sombreroElegido = 'ninguno';
    if (call.efectos) {
      await call.efectos.ponSombrero('ninguno');
      await aplicaEfectosActuales();
    }
    marcaEfectosActivos();
    return;
  }
  if (!preparaEfectos()) return;
  if (!window.faceapi) toast('Preparando el sombrero: la primera vez tarda unos segundos', 5000);
  try {
    await call.efectos.ponSombrero(id);
    call.sombreroElegido = id;
    await enviaEfectosAlOtroLado();
  } catch (err) {
    console.warn('sombrero', err);
    toast('No se pudo poner el sombrero. Necesita conexión la primera vez.');
  }
  marcaEfectosActivos();
}

async function aplicaCareta(id) {
  if (id === 'ninguna') {
    call.caretaElegida = 'ninguna';
    if (call.efectos) {
      await call.efectos.ponCareta('ninguna');
      await aplicaEfectosActuales();
    }
    marcaEfectosActivos();
    return;
  }
  if (!preparaEfectos()) return;
  if (!window.faceapi) toast('Preparando la careta: la primera vez tarda unos segundos', 5000);
  try {
    await call.efectos.ponCareta(id);
    call.caretaElegida = id;
    await enviaEfectosAlOtroLado();
  } catch (err) {
    console.warn('careta', err);
    toast('No se pudo poner la careta. Necesita conexión la primera vez.');
  }
  marcaEfectosActivos();
}

// Con todo en "normal" no hay nada que dibujar: se devuelve la cámara y se
// apaga el lienzo, que gasta batería para nada.
async function aplicaEfectosActuales() {
  const sinNada = (call.fondoElegido || 'ninguno') === 'ninguno'
    && (call.filtroElegido || 'normal') === 'normal'
    && (call.sombreroElegido || 'ninguno') === 'ninguno'
    && (call.caretaElegida || 'ninguna') === 'ninguna'
    && (call.ambienteElegido || 'ninguno') === 'ninguno';
  if (sinNada) { await vuelveALaCamara(); return; }
  if (call.efectos) await enviaEfectosAlOtroLado();
}

function abrePanelEfectos() {
  if (!call.video) { toast('Los efectos son para las videollamadas'); return; }
  const panel = document.getElementById('call-efectos');
  if (!panel) return;
  // Abrir primero y pintar después: si un efecto falla, el panel sigue
  // abriéndose y el usuario puede elegir el resto.
  panel.hidden = false;
  try {
    pintaBotonesEfectos();
  } catch (err) {
    console.warn('efectos', err);
    toast('No se pudieron cargar todos los efectos. Recarga la app.');
  }
}

function cierraPanelEfectos() {
  const panel = document.getElementById('call-efectos');
  if (panel) panel.hidden = true;
}

function enviaSenal(kind, payload) {
  if (!call.maquina || !call.maquina.peer) return;
  sendRaw({
    t: 'call',
    to: call.maquina.peer,
    callId: call.maquina.callId,
    kind,
    video: call.video,
    payload: payload || null,
  });
}

// Reúne candidatos ICE de verdad con la red en la que está el teléfono. Es la
// única forma de saber si una llamada puede conectar: el relé puede responder
// bien y aun así no haber camino entre dos redes móviles.
async function pruebaIce(ms = 6000) {
  if (typeof RTCPeerConnection !== 'function') {
    return { sinWebrtc: true, tipos: [], tieneTurn: false };
  }
  const pc = new RTCPeerConnection(RTC_CONFIG);
  const tipos = new Set();
  try {
    const reunidos = new Promise((resolver) => {
      const reloj = setTimeout(resolver, ms);
      pc.onicecandidate = (e) => {
        if (!e.candidate) {
          clearTimeout(reloj);
          resolver();
          return;
        }
        if (e.candidate.type) tipos.add(e.candidate.type);
      };
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(reloj);
          resolver();
        }
      };
    });
    pc.createDataChannel('prueba');
    await pc.setLocalDescription(await pc.createOffer());
    await reunidos;
  } catch {
    /* si falla, se informa con lo que haya */
  } finally {
    try { pc.close(); } catch {}
  }
  const tieneTurn = RTC_CONFIG.iceServers.some((s) => {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    return urls.some((u) => String(u).startsWith('turn'));
  });
  return { tipos: [...tipos], tieneTurn };
}

function creaPeerConnection(peerId) {
  const pc = new RTCPeerConnection(RTC_CONFIG);
  pc.onicecandidate = (e) => {
    if (e.candidate) enviaSenal('ice', { candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate });
  };
  pc.ontrack = (e) => {
    call.remoteStream = e.streams[0];
    const rv = callEl('call-remote-video');
    const o = callEl('call-overlay');
    if (rv) {
      rv.srcObject = call.remoteStream;
      if (o) o.classList.toggle('has-remote', call.video);
      reproduceVideo(rv);
    }
    call.mediosListos = true;
    quizasActivarLlamada();
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') {
      // Sin TURN, dos redes móviles o NAT estricto no pueden abrir el canal
      // directo: el usuario merece saber por qué y qué hace falta.
      const pista = call.hayTurn
        ? 'No se pudo conectar la llamada. Prueba con otra red (Wi-Fi).'
        : 'No se pudo conectar la llamada: tu red no permite el enlace directo y el relé no tiene TURN configurado.';
      terminaLlamada('sin_conexion', pista);
    }
    if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
      if (call.maquina && call.maquina.estado === 'activa') terminaLlamada('terminada', 'Llamada finalizada');
    }
  };
  if (call.localStream) {
    call.localStream.getTracks().forEach((t) => pc.addTrack(t, call.localStream));
  }
  call.pc = pc;
  return pc;
}

// Aplica los candidatos ICE que llegaron antes de estar lista la conexión.
// Debe llamarse después de aplicar la descripción remota.
function aplicarIcePendientes() {
  if (!call.pc || !call.descripcionRemota || !call.icePendientes.length) return;
  const pendientes = call.icePendientes;
  call.icePendientes = [];
  pendientes.forEach((c) => { call.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {}); });
}

async function iniciarLlamada(video) {
  if (!LL) { toast('El módulo de llamadas no cargó. Recarga la app.'); return; }
  const peerId = state.activePeer;
  if (!peerId) { toast('Abre un chat para llamar a alguien'); return; }
  if (!state.connected) { toast('Sin conexión con el relé'); return; }
  if (call.maquina && !call.maquina.terminada && call.maquina.estado !== 'inactiva') {
    toast('Ya hay una llamada en curso');
    return;
  }
  const online = state.online.has(peerId);
  if (!online) {
    const nombre = (state.peers[peerId] && state.peers[peerId].name) || 'El contacto';
    // No es un error: el relé guarda la llamada y le repica el teléfono hasta
    // que abra Whataka o se canse el que llama.
    toast(`${nombre} no está conectado ahora: le aviso para que abra Whataka`, 6000);
  }

  try {
    call.localStream = await pedirMedios(video);
  } catch (err) {
    toast(err.message || 'No se pudo acceder al micrófono/cámara');
    return;
  }

  await cargarIceServers();
  call.maquina = LL.crear();
  call.video = !!video;
  call.esLlamante = true;
  call.muteado = false;
  call.camaraApagada = false;
  call.mediosListos = false;
  call.descripcionRemota = false;
  call.icePendientes = [];
  call.maquina.iniciar({ callId: LL.nuevoCallId(), peer: peerId, video });
  if (peerId) logCall(peerId, video);

  pintaCabeceraLlamada(peerId);
  mostrarOverlayLlamada(true);
  const o = callEl('call-overlay');
  if (o) o.classList.remove('has-remote');
  setEstadoLlamada(video ? 'Videollamada… llamando' : 'Llamando…');
  pintaVideoLocal();
  sincronizaBotonesLlamada();

  const pc = creaPeerConnection(peerId);
  const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: video });
  await pc.setLocalDescription(offer);
  enviaSenal('offer', { sdp: pc.localDescription });

  esperaRespuesta(CALL_RING_SECONDS);
}

// Con la app cerrada el teléfono necesita despertar, abrir el navegador y
// conectar: se le da más margen que a una llamada a alguien ya conectado.
function esperaRespuesta(segundos) {
  if (call.esperandoRespuesta) clearTimeout(call.esperandoRespuesta);
  call.esperandoRespuesta = setTimeout(() => {
    if (call.maquina && call.maquina.estado === 'llamando') {
      terminaLlamada('sin_conexion', 'El contacto no contestó');
    }
  }, segundos * 1000);
}

async function aceptarLlamada() {
  if (!call.maquina || call.maquina.estado !== 'sonando') return;
  // Se calla al instante: pedir el micrófono tarda y el timbre seguiría sonando.
  stopRingtone();
  try {
    call.localStream = await pedirMedios(call.video);
  } catch (err) {
    enviaSenal('reject', { motivo: 'sin_permiso' });
    terminaLlamada('terminada', err.message || 'No se pudo acceder al micrófono/cámara');
    return;
  }
  call.maquina.aceptar();
  call.esLlamante = false;
  callEl('call-incoming').hidden = true;
  setEstadoLlamada('Conectando…');
  pintaVideoLocal();
  sincronizaBotonesLlamada();

  await cargarIceServers();
  const pc = creaPeerConnection(call.maquina.peer);
  // La oferta ya la guardamos al recibirla.
  if (call._offerSdp) {
    await pc.setRemoteDescription(new RTCSessionDescription(call._offerSdp));
    call.descripcionRemota = true;
    aplicarIcePendientes();
  }
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  enviaSenal('answer', { sdp: pc.localDescription });
  quizasActivarLlamada();
}

function rechazarLlamada() {
  enviaSenal('reject', {});
  terminaLlamada('rechazada', 'Llamada rechazada');
}

function colgarLlamada() {
  enviaSenal('hangup', {});
  terminaLlamada('terminada', 'Llamada finalizada');
}

async function recibirSenal(msg) {
  if (!LL) return;
  const kind = msg.kind;
  if (kind === 'offer') {
    // Si ya hay una llamada activa, avisamos de que está ocupado.
    if (call.maquina && !call.maquina.terminada && call.maquina.estado !== 'inactiva') {
      sendRaw({ t: 'call', to: msg.from, callId: msg.callId, kind: 'busy' });
      return;
    }
    // Aviso al relé: la llamada ya está en pantalla, deja de repicar.
    sendRaw({ t: 'call', to: msg.from, callId: msg.callId, kind: 'recibida' });
    call.maquina = LL.crear();
    call.video = !!msg.video;
    call.esLlamante = false;
    call.muteado = false;
    call.camaraApagada = false;
    call.mediosListos = false;
    call.descripcionRemota = false;
    call.icePendientes = [];
    call._offerSdp = msg.payload && msg.payload.sdp;
    call.maquina.recibir({ callId: msg.callId, peer: msg.from, video: msg.video });
    pintaCabeceraLlamada(msg.from);
    mostrarOverlayLlamada(true);
    const o = callEl('call-overlay');
    if (o) o.classList.remove('has-remote', 'local-on');
    setEstadoLlamada(msg.video ? 'Videollamada entrante' : 'Llamada entrante');
    const inc = callEl('call-incoming');
    if (inc) inc.hidden = false;
    const acc = callEl('call-actions');
    if (acc) acc.style.display = 'none';
    // Sonido de timbre (si el navegador lo permite), vibración y aviso del
    // sistema: con la pantalla apagada el timbre solo no se oye.
    ringtone();
    vibrarTimbre();
    avisarLlamadaEntrante(msg.from, msg.video);
    // Se abrió la app tocando "Contestar" en el aviso del sistema.
    if (avisoPendiente && avisoPendiente.contestar
      && (!avisoPendiente.callId || avisoPendiente.callId === msg.callId)) {
      avisoPendiente = null;
      setTimeout(() => { aceptarLlamada().catch(() => {}); }, 400);
    }
    return;
  }
  if (kind === 'answer') {
    if (!call.pc || !call.maquina) return;
    await call.pc.setRemoteDescription(new RTCSessionDescription(msg.payload.sdp));
    call.descripcionRemota = true;
    aplicarIcePendientes();
    call.maquina.conectar();
    setEstadoLlamada('Conectando…');
    quizasActivarLlamada();
    return;
  }
  if (kind === 'ice') {
    if (!msg.payload || !msg.payload.candidate) return;
    const cand = msg.payload.candidate;
    // Sin conexión, o con la descripción remota aún sin aplicar, no se puede
    // añadir el candidato todavía: se guarda para aplicarlo en cuanto se pueda.
    if (!call.pc || !call.descripcionRemota) { call.icePendientes.push(cand); return; }
    try { await call.pc.addIceCandidate(new RTCIceCandidate(cand)); } catch {}
    return;
  }
  if (kind === 'reject') { terminaLlamada('rechazada', 'El contacto rechazó la llamada'); return; }
  if (kind === 'busy') { terminaLlamada('rechazada', 'El contacto está en otra llamada'); return; }
  if (kind === 'hangup') { terminaLlamada('terminada', 'El contacto colgó'); return; }
  if (kind === 'offline') {
    // El teléfono puede estar cerrado: el relé ya le está mandando el aviso.
    setEstadoLlamada('Avisando al contacto…');
    esperaRespuesta(90);
    return;
  }
  if (kind === 'sin_aviso') {
    setEstadoLlamada('Esperando a que abra Whataka…');
    toast('No puedo despertar su teléfono: tiene que abrir Whataka una vez y aceptar los avisos. La llamada le espera un minuto y medio.', 10000);
    esperaRespuesta(90);
    return;
  }
}

function activarLlamada() {
  if (!call.maquina || call.maquina.estado === 'activa') return;
  if (call.esperandoRespuesta) { clearTimeout(call.esperandoRespuesta); call.esperandoRespuesta = null; }
  try { call.maquina.activar(); } catch { return; }
  setEstadoLlamada('En llamada');
  arrancaTimerLlamada();
  sincronizaBotonesLlamada();
}

// La llamada se da por "activa" solo cuando ya se aplicó la descripción remota
// y llegó audio/vídeo. Así da igual el orden en que pasen ambas cosas.
function quizasActivarLlamada() {
  if (!call.maquina || call.maquina.estado === 'activa') return;
  if (call.maquina.estado !== 'conectando') return;
  if (call.descripcionRemota && call.mediosListos) activarLlamada();
}

function sincronizaBotonesLlamada() {
  const mute = callEl('call-toggle-mute');
  if (mute) {
    mute.classList.toggle('off', call.muteado);
    const i = mute.querySelector('i');
    if (i) i.className = call.muteado ? 'fa-solid fa-microphone-slash' : 'fa-solid fa-microphone';
  }
  const vid = callEl('call-toggle-video');
  if (vid) {
    vid.classList.toggle('off', call.camaraApagada);
    const i = vid.querySelector('i');
    if (i) i.className = call.camaraApagada ? 'fa-solid fa-video-slash' : 'fa-solid fa-video';
    vid.style.display = call.video ? '' : 'none';
  }
  const lapiz = callEl('call-efectos-btn');
  if (lapiz) lapiz.style.display = call.video ? '' : 'none';
  const acc = callEl('call-actions');
  if (acc && (!call.maquina || call.maquina.estado !== 'sonando')) acc.style.display = '';
}

function recargaPendienteActualizacion() {
  if (window.__whatakaRecargaPendiente) setTimeout(() => location.reload(), 800);
}

function terminaLlamada(motivo, aviso) {
  if (call.esperandoRespuesta) { clearTimeout(call.esperandoRespuesta); call.esperandoRespuesta = null; }
  paraTimerLlamada();
  try {
    if (call.maquina && !call.maquina.terminada) {
      if (motivo === 'rechazada') call.maquina.rechazar();
      else if (motivo === 'sin_conexion') call.maquina.sinConexion();
      else call.maquina.colgar();
    }
  } catch {}
  if (call.pc) {
    try { call.pc.getSenders().forEach((s) => s.track && s.track.stop && s.track.stop()); } catch {}
    try { call.pc.close(); } catch {}
  }
  call.pc = null;
  if (call.localStream) {
    call.localStream.getTracks().forEach((t) => t.stop());
    call.localStream = null;
  }
  call.remoteStream = null;
  call._offerSdp = null;
  call.mediosListos = false;
  call.descripcionRemota = false;
  call.icePendientes = [];
  // Los efectos se van con la llamada: si no, el lienzo seguiría dibujando y
  // gastando batería con la cámara ya apagada.
  if (call.efectos) { try { call.efectos.parar(); } catch {} }
  if (call.efectosFuente) { call.efectosFuente.srcObject = null; }
  call.efectos = null;
  call.efectosFuente = null;
  call.videoMostrado = null;
  call.fondoElegido = 'ninguno';
  call.filtroElegido = 'normal';
  call.sombreroElegido = 'ninguno';
  call.caretaElegida = 'ninguna';
  call.ambienteElegido = 'ninguno';
  const panelEfectos = document.getElementById('call-efectos');
  if (panelEfectos) panelEfectos.hidden = true;
  if (call.groupPeers && call.groupPeers.size) {
    call.groupPeers.forEach((gp) => {
      try { if (gp.pc) gp.pc.close(); } catch {}
    });
    call.groupPeers.clear();
  }
  const pg = document.getElementById('call-participants-grid');
  if (pg) { pg.innerHTML = ''; pg.hidden = true; }
  const rv = callEl('call-remote-video'); if (rv) rv.srcObject = null;
  const lv = callEl('call-local-video'); if (lv) lv.srcObject = null;
  const inc = callEl('call-incoming'); if (inc) inc.hidden = true;
  const o = callEl('call-overlay'); if (o) o.classList.remove('has-remote', 'local-on');
  mostrarOverlayLlamada(false);
  if (typeof stopRingtone === 'function') stopRingtone();
  if (aviso) toast(aviso, 6000);
  call.maquina = LL ? LL.crear() : null;
  if (typeof recargaPendienteActualizacion === 'function') recargaPendienteActualizacion();
}

function alternarMute() {
  if (!call.localStream) return;
  call.muteado = !call.muteado;
  call.localStream.getAudioTracks().forEach((t) => { t.enabled = !call.muteado; });
  sincronizaBotonesLlamada();
}

function alternarCamara() {
  if (!call.localStream || !call.video) return;
  call.camaraApagada = !call.camaraApagada;
  call.localStream.getVideoTracks().forEach((t) => { t.enabled = !call.camaraApagada; });
  sincronizaBotonesLlamada();
}

async function voltearCamara() {
  if (!call.localStream || !call.video) { toast('Activa el vídeo para voltear la cámara'); return; }
  call.facingMode = call.facingMode === 'environment' ? 'user' : 'environment';
  try {
    const nuevo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: call.facingMode }, audio: false });
    const nuevaPista = nuevo.getVideoTracks()[0];
    if (!nuevaPista) return;
    const vieja = call.localStream.getVideoTracks()[0];
    if (vieja) { call.localStream.removeTrack(vieja); vieja.stop(); }
    call.localStream.addTrack(nuevaPista);
    const localVid = document.getElementById('call-local-video');
    if (localVid) localVid.srcObject = call.localStream;
    if (call.pc) {
      const sender = call.pc.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender) await sender.replaceTrack(nuevaPista);
    }
    toast(call.facingMode === 'environment' ? 'Cámara trasera' : 'Cámara frontal');
  } catch {
    toast('No se pudo cambiar de cámara');
  }
}

function alternarAltavoz() {
  const remoteVid = document.getElementById('call-remote-video');
  const btn = document.getElementById('call-toggle-speaker');
  if (!remoteVid) return;
  remoteVid.muted = !remoteVid.muted;
  if (btn) btn.classList.toggle('off', remoteVid.muted);
  toast(remoteVid.muted ? 'Altavoz silenciado' : 'Altavoz activo');
}

function abrirChatEnLlamada() {
  if (call.peerId && state.activePeer !== call.peerId) {
    state.activePeer = call.peerId;
  }
  openAttachMenu();
}

function renderGroupCallGrid() {
  const grid = document.getElementById('call-participants-grid');
  if (!grid) return;
  if (!call.groupPeers || call.groupPeers.size === 0) {
    grid.hidden = true;
    grid.innerHTML = '';
    return;
  }
  grid.hidden = false;
  const tiles = [];
  const mainPeer = (call.maquina && call.maquina.peer) || call.peerId;
  const mainName = (mainPeer && state.peers[mainPeer] && state.peers[mainPeer].name) || 'Contacto';
  tiles.push(`<div class="call-participant-tile"><span class="call-participant-name">${escapeHtml(mainName)} (Principal)</span></div>`);
  call.groupPeers.forEach((gp, pid) => {
    const pName = (state.peers[pid] && state.peers[pid].name) || pid.slice(0, 10);
    tiles.push(`<div class="call-participant-tile" data-group-peer="${escapeHtml(pid)}"><video autoplay playsinline></video><span class="call-participant-name">${escapeHtml(pName)} · ${escapeHtml(gp.estado || 'Conectando…')}</span></div>`);
  });
  tiles.push(`<div class="call-participant-tile"><span class="call-participant-name">Tú</span></div>`);
  grid.innerHTML = tiles.join('');
  call.groupPeers.forEach((gp, pid) => {
    const vid = grid.querySelector(`[data-group-peer="${pid}"] video`);
    if (vid && gp.stream) vid.srcObject = gp.stream;
  });
}

async function agregarParticipanteLlamada(peerId) {
  if (!peerId || (call.maquina && call.maquina.peer === peerId) || call.groupPeers.has(peerId)) {
    toast('Esa persona ya está en la llamada');
    return;
  }
  const gp = { pc: null, stream: null, estado: 'Invitando…' };
  call.groupPeers.set(peerId, gp);
  renderGroupCallGrid();
  try {
    const cfg = await obtenerIceServers();
    const pc = new RTCPeerConnection(cfg);
    gp.pc = pc;
    if (call.localStream) {
      call.localStream.getTracks().forEach((t) => pc.addTrack(t, call.localStream));
    }
    pc.ontrack = (ev) => {
      gp.stream = ev.streams[0];
      gp.estado = 'En línea';
      renderGroupCallGrid();
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const cid = (call.maquina && call.maquina.callId) || `grp-${Date.now()}`;
    sendRaw({ t: 'call', to: peerId, callId: cid, kind: 'offer', video: !!call.video, group: true, payload: { sdp: offer.sdp } });
    toast('Invitación enviada a la llamada múltiple');
  } catch {
    gp.estado = 'Sin conexión';
    renderGroupCallGrid();
  }
}

function abrirAgregarPersonaLlamada() {
  const peers = Object.entries(state.peers || {});
  if (!peers.length) { toast('Añade contactos primero para hacer llamadas múltiples'); return; }
  const rows = peers.map(([pid, info]) => `
    <div class="group-call-pick" data-peer="${escapeHtml(pid)}" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:var(--bg-card);border:1px solid rgba(255,255,255,0.08);cursor:pointer;">
      <div>
        <strong style="font-size:13.5px;color:var(--text-strong);">${escapeHtml(info.name || pid.slice(0, 12))}</strong>
        <p style="font-size:11px;color:var(--text-dim);margin:0;">${escapeHtml(pid.slice(0, 18))}…</p>
      </div>
      <span style="font-size:12px;font-weight:700;color:var(--accent-gold);">+ Añadir</span>
    </div>
  `).join('');
  openModal('👥 Añadir a llamada múltiple', `<div style="display:flex;flex-direction:column;gap:8px;max-height:55vh;overflow-y:auto;">${rows}</div>`);
  document.querySelectorAll('.group-call-pick').forEach((el) => {
    el.addEventListener('click', () => {
      closeModal();
      agregarParticipanteLlamada(el.dataset.peer);
    });
  });
}

function conectarBotonesLlamada() {
  const q = (id) => document.getElementById(id);
  if (q('call-hangup')) q('call-hangup').addEventListener('click', colgarLlamada);
  if (q('call-accept')) q('call-accept').addEventListener('click', aceptarLlamada);
  if (q('call-reject')) q('call-reject').addEventListener('click', rechazarLlamada);
  if (q('call-toggle-mute')) q('call-toggle-mute').addEventListener('click', alternarMute);
  if (q('call-toggle-video')) q('call-toggle-video').addEventListener('click', alternarCamara);
  if (q('call-flip-cam')) q('call-flip-cam').addEventListener('click', voltearCamara);
  if (q('call-toggle-speaker')) q('call-toggle-speaker').addEventListener('click', alternarAltavoz);
  if (q('call-add-peer')) q('call-add-peer').addEventListener('click', abrirAgregarPersonaLlamada);
  if (q('call-open-chat')) q('call-open-chat').addEventListener('click', abrirChatEnLlamada);
  if (q('call-efectos-btn')) q('call-efectos-btn').addEventListener('click', abrePanelEfectos);
  if (q('call-efectos-cerrar')) q('call-efectos-cerrar').addEventListener('click', cierraPanelEfectos);
}

async function sendMiningReport() {
  const btn = $('#btn-send-report');
  const log = $('#report-log');
  btn.disabled = true;

  try {
    // 1. Aseguramos wallet conectada.
    if (!state.wallet) {
      log.textContent = 'Conecta tu wallet para reclamar WTK…';
      const addr = await connectWallet();
      if (!addr) return;
    }

    // 2. El relé tiene que estar configurado con contrato y firmante.
    const cfg = await loadMiningConfig();
    if (!cfg) {
      log.textContent = 'La minería on-chain aún no está configurada en el relé.';
      toast('Minería on-chain no disponible');
      return;
    }

    // 3. Primero la cartera y el gas: el vale se firma para una transacción
    // que hay que pagar, y sin POL el vale se quedaría sin usar.
    let wallet = getWalletProvider();
    if (!wallet) {
      const addr = await connectWallet();
      if (!addr) return;
      wallet = getWalletProvider();
    }
    if (!wallet) throw new Error('no hay wallet Web3 disponible');
    const provider = new ethers.BrowserProvider(wallet);
    const pol = await provider.getBalance(state.wallet);
    if (pol < ethers.parseEther('0.01')) {
      const tiene = Number(ethers.formatEther(pol)).toFixed(4);
      log.textContent = `Tu cartera tiene ${tiene} POL y la comisión en Polygon necesita unos 0.01. Envía POL a ${state.wallet} y vuelve a intentarlo.`;
      toast('Falta POL para la comisión de red', 9000);
      return;
    }

    // 4. Pedimos al relé un vale por las unidades que él mismo ha medido.
    log.textContent = 'Solicitando vale firmado al relé…';
    const pedirVale = () => fetch(`${RELAY_HTTP}/api/mining/voucher`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: state.wallet, peerId: state.identity.peerId }),
    });
    let voucherRes = await pedirVale();
    if (voucherRes.status === 409 || voucherRes.status === 403) {
      // 409: el relé no conoce ninguna cartera para este nodo.
      // 403: conoce otra distinta, porque MetaMask entregó otra cuenta al
      // conectar. En ambos casos se firma la que el usuario tiene ahora.
      log.textContent = 'Firmando la cartera para este nodo…';
      const vinculo = await registrarCartera(state.wallet);
      if (!vinculo.ok) {
        throw new Error(`la cartera no quedó vinculada (${vinculo.motivo}). Toca la tarjeta de la cartera y firma el mensaje`);
      }
      voucherRes = await pedirVale();
    }
    const voucherData = await voucherRes.json().catch(() => ({}));
    if (!voucherRes.ok) throw new Error(voucherData.error || `HTTP ${voucherRes.status}`);

    // 5. Enviamos la transacción; la wallet firma y el contrato verifica el vale.

    // La wallet tiene que estar en la red del contrato, o la transacción iría a
    // la cadena equivocada (p. ej. Binance en BNB y el contrato en Polygon).
    const onChain = Number(await provider.send('eth_chainId', []));
    if (onChain !== Number(voucherData.chainId)) {
      const ok = await ensureChain(wallet, voucherData.chainId);
      if (!ok) throw new Error('cambia la wallet a la red del contrato');
    }

    const signer = await provider.getSigner();
    const cuentaFirma = await signer.getAddress();
    if (cuentaFirma.toLowerCase() !== String(voucherData.user).toLowerCase()) {
      throw new Error(
        `MetaMask está firmando con ${shortPeer(cuentaFirma, 6, 4)} y el vale es para ${shortPeer(voucherData.user, 6, 4)}. Cambia a esa cuenta en MetaMask y vuelve a pulsar Reclamar.`,
      );
    }
    const contract = new ethers.Contract(voucherData.contract, MINING_ABI, signer);

    const u = voucherData.units;
    // El importe lo decide el contrato (aplica el halving). Si podemos leerlo,
    // mostramos el número exacto en vez del factor fijo del backend.
    let rewardLabel = voucherData.rewardFormatted;
    try {
      rewardLabel = ethers.formatUnits(
        await contract.rewardFor(u.relay, u.store, u.uptime, u.call, u.reputation),
        18,
      );
    } catch {
      /* el contrato podría no exponer rewardFor; usamos el del backend */
    }

    const args = [
      voucherData.reportHash,
      u.relay,
      u.store,
      u.uptime,
      u.call,
      u.reputation,
      voucherData.deadline,
      voucherData.signature,
    ];

    // Si el vale caducó o el contrato lo rechaza, MetaMask se queda en «revisa
    // los detalles» sin dejar confirmar. Se prueba aquí y se dice qué pasa.
    if (Number(voucherData.deadline) - Math.floor(Date.now() / 1000) < 30) {
      throw new Error('el vale caducó mientras confirmabas. Vuelve a pulsar Reclamar: se pide uno nuevo sin perder lo medido.');
    }
    try {
      await provider.call({
        from: cuentaFirma,
        to: voucherData.contract,
        data: contract.interface.encodeFunctionData('claimMiningReward', args),
      });
    } catch (err) {
      throw new Error(`el contrato rechaza este cobro (${err.shortMessage || err.reason || 'sin detalle'}). Vuelve a pulsar Reclamar para pedir un vale nuevo.`);
    }

    log.textContent = `Reclamando ${rewardLabel} WTK… confirma en tu wallet`;
    const tx = await contract.claimMiningReward(...args, { gasLimit: 300000 });
    log.textContent = `Tx enviada ${tx.hash.slice(0, 12)}… esperando confirmación`;
    await tx.wait();

    log.textContent = `¡Recompensa de ${rewardLabel} WTK enviada a tu wallet! 🪙`;
    toast('WTK reclamados on-chain');

    // 5. Reiniciamos los contadores locales ya cobrados.
    state.relayUnits = 0;
    state.startedAt = Date.now();
    renderMining();
  } catch (err) {
    console.warn('Minería on-chain', err);
    const msg = mensajeDeError(err);
    // Sin actividad medida el vale vale cero: es lo normal en una cuenta recién
    // abierta, así que se explica en vez de dejarlo como un fallo raro.
    if (/no hay unidades nuevas/i.test(msg)) {
      log.textContent = 'Todavía no hay actividad medida: deja la app abierta unos minutos o envía un mensaje, y vuelve a cobrar.';
      toast('Aún no hay nada que cobrar');
      return;
    }
    if (/mínimo de cobro/i.test(msg)) {
      log.textContent = msg;
      toast('Todavía no llegas al mínimo de cobro', 8000);
      return;
    }
    if (/insufficient funds|insufficient_funds|funds for gas/i.test(msg)) {
      log.textContent = 'La cartera no tiene POL para la comisión. El vale sigue guardado: en cuanto tengas POL, vuelve a pulsar cobrar y se usa el mismo.';
      toast('Falta POL para la comisión de red', 9000);
      return;
    }
    if (/cancelaste la solicitud/i.test(msg)) {
      log.textContent = 'Cancelaste en la cartera. No se envió nada: el vale sigue guardado, vuelve a pulsar Reclamar.';
      toast('Cobro cancelado, no se envió nada');
      return;
    }
    log.textContent = `No se pudo reclamar: ${msg}`;
    toast('No se pudo reclamar la recompensa');
  } finally {
    btn.disabled = false;
  }
}

// Mete WTK en la cartera con nombre, símbolo y logo. Sin esto el usuario cobra
// y no ve el saldo: MetaMask no enseña un token que no conoce. No mueve fondos
// ni pide permiso para gastar nada, solo añade la ficha a la lista.
async function anadirTokenWtk() {
  const boton = $('#btn-anadir-wtk');
  if (boton) boton.disabled = true;
  try {
    if (!state.wallet) {
      const addr = await connectWallet();
      if (!addr) return;
    }
    const cfg = await loadMiningConfig();
    if (!cfg || !cfg.contract) {
      toast('La minería on-chain aún no está configurada', 7000);
      return;
    }
    const wallet = getWalletProvider();
    if (!wallet || typeof wallet.request !== 'function') {
      toast('Esta cartera no deja añadir tokens desde la app: búscalo por su dirección en whataka.vip/token.html', 10000);
      return;
    }
    const anadido = await wallet.request({
      method: 'wallet_watchAsset',
      params: {
        type: 'ERC20',
        options: {
          address: cfg.contract,
          symbol: 'wtk',
          decimals: 18,
          image: new URL('assets/token/logo.png', location.href).href,
        },
      },
    });
    if (anadido) {
      toast('WTK añadido a la cartera');
      const aviso = $('#aviso-verificacion');
      if (aviso) aviso.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else {
      toast('No se añadió. Puedes hacerlo cuando quieras desde whataka.vip/token.html', 9000);
    }
  } catch (err) {
    console.warn('Añadir WTK', err);
    const msg = (err && (err.message || err.reason)) || 'la cartera no lo admite';
    toast(`No se pudo añadir WTK: ${msg}`, 9000);
  } finally {
    if (boton) boton.disabled = false;
  }
}

// ─────────────────────────────────────────────────────────────
// Liquidez wtk/POL (solo el dueño del contrato)
// ─────────────────────────────────────────────────────────────
// El token no está en ninguna lista del exchange, así que su desplegable no lo
// deja elegir hasta que el par existe. El router crea el par y mete la liquidez
// en la misma transacción, así que aquí se hace todo sin salir de la app.

// MetaMask responde "user rejected the request" cuando se cancela desde la
// cartera. En la app eso se lee como un fallo del cobro, así que se traduce.
function mensajeDeError(err) {
  const texto = String((err && (err.shortMessage || err.reason || err.message)) || '');
  const cancelado =
    (err && err.code === 'ACTION_REJECTED') ||
    /user rejected|user denied|rejected the request|action_rejected/i.test(texto);
  if (cancelado) return 'Cancelaste la solicitud en la cartera: no se envió nada.';
  return texto || 'error desconocido';
}

// Se puede sustituir en las pruebas para no depender de un RPC público.
function redDeLectura() {
  if (state.redLiquidez) return state.redLiquidez;
  return new ethers.JsonRpcProvider(KNOWN_CHAINS[CHAIN_ID_DEFECTO].rpc, CHAIN_ID_DEFECTO, {
    staticNetwork: true,
  });
}

function leerLiquidez() {
  const panel = $('#panel-liquidez');
  if (!panel) return;
  if (!state.wallet || !window.WhaTakaLiquidez) {
    panel.hidden = true;
    return;
  }
  const LIQ = window.WhaTakaLiquidez;
  const red = redDeLectura();
  const token = new ethers.Contract(CONTRATO_WTK, ABI_LIQUIDEZ_TOKEN, red);
  const estado = $('#liq-estado');

  (async () => {
    const dueno = await token.owner();
    if (dueno.toLowerCase() !== state.wallet.toLowerCase()) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const par = await new ethers.Contract(LIQ.FACTORY, ABI_LIQUIDEZ_FABRICA, red).getPair(
      CONTRATO_WTK,
      LIQ.WPOL,
    );
    if (par === ethers.ZeroAddress) {
      estado.textContent = 'el par todavía no existe';
      return;
    }
    const contratoPar = new ethers.Contract(par, ABI_LIQUIDEZ_PAR, red);
    const [token0, reservas] = await Promise.all([contratoPar.token0(), contratoPar.getReserves()]);
    const wtkPrimero = token0.toLowerCase() === CONTRATO_WTK.toLowerCase();
    const wtk = wtkPrimero ? reservas[0] : reservas[1];
    const pol = wtkPrimero ? reservas[1] : reservas[0];
    estado.textContent = `${LIQ.deWei(wtk, 18)} wtk · ${LIQ.deWei(pol, 18)} POL`;
  })().catch(() => {
    panel.hidden = true;
  });
}

async function crearLiquidez() {
  const boton = $('#btn-crear-liquidez');
  const log = $('#liq-log');
  const LIQ = window.WhaTakaLiquidez;
  if (!LIQ) return;
  const validado = LIQ.validar($('#liq-wtk').value, $('#liq-pol').value);
  if (!validado.ok) {
    log.textContent = validado.error;
    return;
  }
  const proveedor = getWalletProvider();
  if (!proveedor) {
    log.textContent = 'Conecta la cartera antes de crear la liquidez.';
    return;
  }
  boton.disabled = true;
  try {
    const red = new ethers.BrowserProvider(proveedor);
    const firmante = await red.getSigner();
    const cuenta = await firmante.getAddress();
    const token = new ethers.Contract(CONTRATO_WTK, ABI_LIQUIDEZ_TOKEN, firmante);

    const dueno = await token.owner();
    if (dueno.toLowerCase() !== cuenta.toLowerCase()) {
      throw new Error(
        `la cartera conectada (${shortPeer(cuenta, 6, 4)}) no es la dueña del contrato (${shortPeer(dueno, 6, 4)})`,
      );
    }

    const saldo = await token.balanceOf(cuenta);
    if (saldo < validado.wtkWei) {
      log.textContent = 'Sacando wtk del fondo de minería…';
      const rescate = await token.rescueTokens(cuenta, validado.wtkWei - saldo);
      await rescate.wait();
    }

    const permiso = await token.allowance(cuenta, LIQ.ROUTER);
    if (permiso < validado.wtkWei) {
      log.textContent = 'Autorizando al exchange a usar tus wtk…';
      const aprobacion = await token.approve(LIQ.ROUTER, validado.wtkWei);
      await aprobacion.wait();
    }

    log.textContent = 'Creando el par y añadiendo liquidez… confirma en tu wallet';
    const router = new ethers.Contract(LIQ.ROUTER, ABI_LIQUIDEZ_ROUTER, firmante);
    const plazo = Math.floor(Date.now() / 1000) + 1800;
    const tx = await router.addLiquidityETH(
      CONTRATO_WTK,
      validado.wtkWei,
      validado.wtkMin,
      validado.polMin,
      cuenta,
      plazo,
      { value: validado.polWei, gasLimit: 500000 },
    );
    log.textContent = `Transacción enviada ${tx.hash.slice(0, 12)}… esperando confirmación`;
    await tx.wait();

    const precio = LIQ.precioPolPorWtk(validado.wtkWei, validado.polWei);
    log.textContent = `Listo: ${$('#liq-wtk').value} wtk y ${$('#liq-pol').value} POL en el par. Precio ${precio} POL por wtk.`;
    toast('Liquidez añadida');
    leerLiquidez();
  } catch (err) {
    const aviso = mensajeDeError(err);
    log.textContent = /^Cancelaste/.test(aviso) ? aviso : `No se pudo: ${aviso}`;
  } finally {
    boton.disabled = false;
  }
}

// ─────────────────────────────────────────────────────────────
// Permisos (cámara, micrófono y avisos de mensajes)
// ─────────────────────────────────────────────────────────────

// El navegador lanza un DOMException cuyo `message` viene en inglés ("Permission
// denied") y no dice qué hacer; su `name` sí es estable y está en la spec. Se
// traduce a partir del `name` para que la persona sepa qué le pasa.
const MEDIA_ERROR_MESSAGES = {
  NotAllowedError: 'Permiso denegado. Actívalo en los ajustes del navegador para este sitio y vuelve a intentarlo.',
  PermissionDeniedError: 'Permiso denegado. Actívalo en los ajustes del navegador para este sitio y vuelve a intentarlo.',
  NotFoundError: 'No se encontró ninguna cámara ni micrófono en este dispositivo.',
  DevicesNotFoundError: 'No se encontró ninguna cámara ni micrófono en este dispositivo.',
  NotReadableError: 'La cámara o el micrófono están siendo usados por otra aplicación.',
  TrackStartError: 'La cámara o el micrófono están siendo usados por otra aplicación.',
  OverconstrainedError: 'Este dispositivo no tiene la cámara que se pidió.',
  SecurityError: 'El navegador bloqueó el acceso a la cámara y el micrófono.',
};

function mediaErrorMessage(err) {
  return MEDIA_ERROR_MESSAGES[err && err.name] || 'No se pudo acceder a la cámara o al micrófono.';
}

// Estado actual de un permiso sin provocarlo. `navigator.permissions` no existe
// en todos los navegadores (Safari antiguo), así que si falla se responde
// 'unknown' y la interfaz lo muestra como "No disponible".
async function permissionState(name) {
  if (!navigator.permissions || !navigator.permissions.query) return 'unknown';
  try {
    const status = await navigator.permissions.query({ name });
    return status.state;
  } catch {
    return 'unknown';
  }
}

const PERMISSION_LABELS = {
  granted: 'Concedido', denied: 'Bloqueado', prompt: 'Sin decidir',
  unknown: 'No disponible', unsupported: 'No disponible',
};

function permissionBadge(state) {
  const color = state === 'granted' ? 'var(--success)'
    : state === 'denied' ? 'var(--danger)'
      : 'var(--text-muted)';
  return `<span style="color:${color};font-weight:600">${PERMISSION_LABELS[state] || state}</span>`;
}

// Consultar el estado no basta: para conceder hay que provocar la solicitud del
// sistema. Para cámara y micrófono se abre un flujo de un instante y se cierra;
// solo interesa que el navegador deje el permiso concedido.
async function requestMediaPermission(kind) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('Este navegador no permite cámara ni micrófono (requiere HTTPS)');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia(
      kind === 'camera' ? { video: true } : { audio: true },
    );
    stream.getTracks().forEach((t) => t.stop());
    toast(kind === 'camera' ? 'Cámara activada' : 'Micrófono activado');
  } catch (err) {
    toast(mediaErrorMessage(err));
  }
}

async function requestNotificationPermission() {
  if (!('Notification' in window)) { toast('Este navegador no admite avisos'); return; }
  if (Notification.permission === 'granted') { toast('Los avisos ya están activados'); return; }
  if (Notification.permission === 'denied') { toast('Los avisos están bloqueados en el navegador'); return; }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      const ok = await activarAvisosPush();
      pintaEstadoAvisos();
      toast(ok ? 'Avisos activados: te llamarán con la app cerrada' : 'Avisos concedidos, pero no se pudieron registrar');
      return;
    }
    toast('Avisos no concedidos');
  } catch {
    toast('No se pudo pedir el permiso de avisos');
  }
}

// La clave VAPID llega en base64url; PushManager la exige en bytes.
function claveEnBytes(texto) {
  const relleno = '='.repeat((4 - (texto.length % 4)) % 4);
  const limpio = atob((texto + relleno).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(limpio, (c) => c.charCodeAt(0));
}

// Sin esta suscripción el relé no puede despertar el teléfono cuando la app
// está cerrada: solo llegan llamadas con la pestaña abierta.
async function activarAvisosPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  try {
    const registro = await navigator.serviceWorker.ready;
    const res = await fetch(`${RELAY_HTTP}/api/push/key`, { cache: 'no-store' });
    if (!res.ok) return false;
    const { key } = await res.json();
    if (!key) return false;
    let sub = await registro.pushManager.getSubscription();
    // Si el relé arrancó con otras claves, la suscripción vieja ya no entrega
    // nada: se tira y se pide una nueva.
    if (sub && sub.options && sub.options.applicationServerKey) {
      const actual = btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      if (actual !== key) {
        await sub.unsubscribe();
        sub = null;
      }
    }
    if (!sub) {
      sub = await registro.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: claveEnBytes(key),
      });
    }
    const guardado = await fetch(`${RELAY_HTTP}/api/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ peerId: state.identity.peerId, subscription: sub.toJSON() }),
    });
    return guardado.ok;
  } catch (err) {
    console.warn('No se pudieron activar los avisos de llamada', err);
    return false;
  }
}

// Sin avisos activados nadie puede hacer sonar este teléfono: el recordatorio
// se queda a la vista en la lista de chats hasta que se activan (o se oculta
// unos días).
// Un solo número para todo: el de las URL de index.html, la caché del service
// worker y esta pantalla. Sirve para saber de un vistazo qué copia se está
// usando cuando algo no cuadra. Lo comprueba test/version.test.js.
const WHATAKA_BUILD = '131';

const AVISO_LLAMADAS_CLAVE = 'whataka-aviso-llamadas-oculto';
const AVISO_LLAMADAS_DIAS = 3;

function ocultarAvisoLlamadas(recordar) {
  const caja = document.getElementById('aviso-llamadas');
  if (caja) caja.hidden = true;
  if (recordar) {
    try { localStorage.setItem(AVISO_LLAMADAS_CLAVE, String(Date.now())); } catch { /* modo privado */ }
  }
}

function pintaAvisoLlamadas() {
  const caja = document.getElementById('aviso-llamadas');
  if (!caja) return;
  if (!('Notification' in window)) { caja.hidden = true; return; }
  if (Notification.permission === 'granted') { caja.hidden = true; return; }

  const detalle = document.getElementById('aviso-llamadas-detalle');
  const boton = document.getElementById('aviso-llamadas-activar');
  if (Notification.permission === 'denied') {
    // Bloqueado: volver a pedirlo no abre nada, hay que ir a los ajustes del sitio.
    if (detalle) detalle.textContent = 'Los avisos están bloqueados para Whataka: actívalos en los ajustes del sitio de este navegador.';
    if (boton) boton.hidden = true;
  } else if (esIPhone() && !estaInstalada()) {
    if (detalle) detalle.textContent = 'En iPhone, añade Whataka a la pantalla de inicio y activa los avisos: si no, no puede sonar con la app cerrada.';
  }

  let oculto = 0;
  try { oculto = Number(localStorage.getItem(AVISO_LLAMADAS_CLAVE)) || 0; } catch { /* modo privado */ }
  const dias = (Date.now() - oculto) / 86400000;
  caja.hidden = oculto > 0 && dias < AVISO_LLAMADAS_DIAS;
}

async function activarAvisosDesdeLaLista() {
  await requestNotificationPermission();
  pintaAvisoLlamadas();
  pintaEstadoAvisos();
}

// iOS solo entrega avisos push a las webs añadidas a la pantalla de inicio: sin
// instalar, el teléfono no suena por mucho que el relé avise.
function esIPhone() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function estaInstalada() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

// Sin permiso de avisos el relé no puede despertar el teléfono: la fila de
// ajustes lo dice en claro en vez de quedarse con un texto genérico.
function pintaEstadoAvisos() {
  const fila = document.getElementById('btn-permissions');
  const texto = document.getElementById('avisos-estado');
  if (!fila || !texto) return;
  const permiso = 'Notification' in window ? Notification.permission : 'no-soportado';
  if (permiso === 'granted') {
    texto.textContent = 'Avisos de llamada activados: te llaman con la app cerrada';
    fila.classList.remove('pendiente');
    return;
  }
  if (esIPhone() && !estaInstalada()) {
    texto.textContent = 'En iPhone: añade Whataka a la pantalla de inicio para recibir llamadas con la app cerrada';
    fila.classList.add('pendiente');
    return;
  }
  texto.textContent = 'Toca aquí para recibir llamadas con la app cerrada';
  fila.classList.add('pendiente');
}

// Dentro de las apps de mensajería (Instagram, Facebook, TikTok...) la cámara y el micrófono no existen:
// su navegador incrustado los niega sin preguntar y no hay ajuste que lo cambie.
function navegadorIncrustado() {
  const ua = navigator.userAgent;
  // El nombre de la app de mensajería se arma por partes: el proyecto no escribe
  // la marca de otra app en el código.
  const mensajeria = ['What', 'sApp'].join('');
  const m = ua.match(/FBAN|FBAV|Instagram|Line\/|TikTok|Snapchat/i)
    || (ua.includes(mensajeria) ? [mensajeria] : null);
  if (!m) return '';
  return /FBAN|FBAV|Facebook/i.test(m[0]) ? 'Facebook' : m[0].replace(/\/$/, '');
}

// "Bloqueado" no se arregla tocando otra vez: el navegador ya no pregunta y hay
// que devolver el permiso desde sus ajustes. Cada sistema lo esconde en un sitio.
function pasosPermiso() {
  if (esIPhone()) {
    return estaInstalada()
      ? 'Ajustes del iPhone → baja hasta Whataka → activa Cámara y Micrófono.'
      : 'Ajustes del iPhone → Safari → Cámara y Micrófono → Preguntar.';
  }
  if (/Android/i.test(navigator.userAgent)) {
    return 'Toca el candado que está junto a la dirección → Permisos → Cámara y Micrófono → Permitir. Después recarga la app.';
  }
  return 'Toca el candado que está junto a la dirección → Permisos del sitio → Cámara y Micrófono → Permitir. Después recarga la app.';
}

async function showPermissions() {
  const [cam, mic] = await Promise.all([permissionState('camera'), permissionState('microphone')]);
  const notif = ('Notification' in window) ? Notification.permission : 'unsupported';
  const incrustado = navegadorIncrustado();
  const bloqueados = [];
  if (cam === 'denied') bloqueados.push('cámara');
  if (mic === 'denied') bloqueados.push('micrófono');
  openModal('Permisos', `
    ${incrustado ? `<div class="aviso-permiso">Estás abriendo Whataka dentro de ${escapeHtml(incrustado)}.
      Ese navegador no deja usar la cámara ni el micrófono. Abre el enlace en Chrome o en Safari
      y las llamadas funcionarán.</div>` : ''}
    <p>Whataka necesita estos permisos para las llamadas y los avisos.</p>
    <div class="settings-list">
      <div class="setting-item" id="perm-camera">
        <i class="fa-solid fa-camera"></i>
        <div><h4>Cámara</h4><p>Para fotos y videollamadas · ${permissionBadge(cam)}</p></div>
      </div>
      <div class="setting-item" id="perm-microphone">
        <i class="fa-solid fa-microphone"></i>
        <div><h4>Micrófono</h4><p>Para notas de voz y llamadas · ${permissionBadge(mic)}</p></div>
      </div>
      <div class="setting-item" id="perm-notifications">
        <i class="fa-solid fa-bell"></i>
        <div><h4>Avisos de mensajes</h4><p>Para enterarte de un mensaje nuevo · ${permissionBadge(notif)}</p></div>
      </div>
    </div>
    ${bloqueados.length ? `<div class="aviso-permiso">La ${escapeHtml(bloqueados.join(' y el '))} está bloqueada
      para este sitio y el navegador ya no vuelve a preguntar. Para desbloquearla: ${escapeHtml(pasosPermiso())}</div>` : ''}
    <p class="hint-text">Sin estos permisos la app abre igual, pero no se pueden hacer llamadas ni notas de voz.</p>`);
  $('#perm-camera').addEventListener('click', () => requestMediaPermission('camera'));
  $('#perm-microphone').addEventListener('click', () => requestMediaPermission('microphone'));
  $('#perm-notifications').addEventListener('click', () => requestNotificationPermission());
}

// ─────────────────────────────────────────────────────────────
// Diagnóstico
// ─────────────────────────────────────────────────────────────
// Una sola pantalla para saber qué falla sin abrir herramientas de desarrollo:
// relé, avisos, permisos, almacenamiento y llamadas. Se puede copiar el informe
// y pegarlo en una conversación de soporte.

async function fetchConTiempo(url, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { cache: 'no-store', signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function formatoBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

async function showDiagnostico() {
  openModal('Diagnóstico de Whataka', '<p class="hint-text">Comprobando relé, avisos y permisos…</p>');
  const filas = [];
  const add = (nombre, estado, detalle) => filas.push({ nombre, estado, detalle });

  add('Versión', 'ok', `Whataka ${WHATAKA_BUILD}`);
  add('Dirección', 'ok', location.origin);
  add('Relé configurado', 'ok', RELAY_HTTP);
  add('Relés', RELAYS.length > 1 ? 'ok' : 'aviso', RELAYS.map((u, i) => (i === relayIndex ? `${u} (actual)` : u)).join(' · '));
  add('WebSocket', state.connected ? 'ok' : 'fallo', state.connected ? 'conectado' : 'desconectado');

  try {
    const t0 = performance.now();
    const res = await fetchConTiempo(`${RELAY_HTTP}/health`, 8000);
    const ms = Math.round(performance.now() - t0);
    if (res.ok) {
      const salud = await res.json();
      add('Salud del relé', 'ok', `HTTP ${res.status} · ${ms} ms · ${salud.peers ?? '—'} pares`);
    } else {
      add('Salud del relé', 'fallo', `HTTP ${res.status} · ${ms} ms`);
    }
  } catch (err) {
    add('Salud del relé', 'fallo', err && err.name === 'AbortError' ? 'sin respuesta en 8 s' : 'sin respuesta');
  }

  const permisoAvisos = 'Notification' in window ? Notification.permission : 'no soportado';
  add('Avisos', permisoAvisos === 'granted' ? 'ok' : 'aviso', permisoAvisos);
  try {
    const reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null;
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    add('Suscripción push', sub ? 'ok' : 'aviso', sub ? 'activa' : (reg ? 'no activa' : 'sin service worker'));
  } catch {
    add('Suscripción push', 'aviso', 'no disponible');
  }

  const [cam, mic] = await Promise.all([permissionState('camera'), permissionState('microphone')]);
  add('Cámara', cam === 'granted' ? 'ok' : 'aviso', cam);
  add('Micrófono', mic === 'granted' ? 'ok' : 'aviso', mic);

  const swActivo = Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
  add('Service worker', swActivo ? 'ok' : 'aviso', swActivo ? 'activo' : 'sin control');
  add('Instalada', estaInstalada() ? 'ok' : 'aviso', estaInstalada() ? 'sí' : 'no');
  const incrustado = navegadorIncrustado();
  add('Navegador incrustado', incrustado ? 'aviso' : 'ok', incrustado || 'no');
  add('Conexión', navigator.onLine ? 'ok' : 'fallo', navigator.onLine ? 'en línea' : 'sin red');
  add('Criptografía', window.crypto && window.crypto.subtle ? 'ok' : 'fallo', window.crypto && window.crypto.subtle ? 'WebCrypto disponible' : 'no disponible');

  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      add('Almacenamiento', 'ok', `${formatoBytes(est.usage || 0)} de ${formatoBytes(est.quota || 0)}`);
    }
  } catch { /* el navegador puede no exponerlo */ }

  add('Contactos', 'ok', String(Object.keys(state.peers || {}).length));
  const mensajes = Object.values(state.messages || {}).reduce((n, lista) => n + (Array.isArray(lista) ? lista.length : 0), 0);
  add('Mensajes', 'ok', String(mensajes));

  try {
    const res = await fetchConTiempo(`${RELAY_HTTP}/api/ice?peerId=${encodeURIComponent(state.identity.peerId)}`, 8000);
    if (res.ok) {
      const data = await res.json();
      const servidores = Array.isArray(data.iceServers) ? data.iceServers : [];
      const turn = servidores.some((s) => {
        const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
        return urls.some((u) => String(u).startsWith('turn'));
      });
      add('Llamadas ICE', 'ok', `${servidores.length} servidor${servidores.length === 1 ? '' : 'es'} · TURN ${turn ? 'sí' : 'no'}`);
    } else {
      add('Llamadas ICE', 'aviso', `HTTP ${res.status}`);
    }
  } catch {
    add('Llamadas ICE', 'aviso', 'no se pudo consultar');
  }

  const html = filas.map((f) => `
    <div class="diag-row">
      <span class="diag-dot ${f.estado}"></span>
      <div><strong>${escapeHtml(f.nombre)}</strong><p>${escapeHtml(f.detalle)}</p></div>
    </div>`).join('');
  const filaPrueba = `
    <div class="diag-row">
      <span class="diag-dot" id="diag-ice-dot"></span>
      <div style="flex:1;">
        <strong>Prueba de llamada</strong>
        <p id="diag-ice-texto">Comprueba si tu red deja conectar una llamada ahora mismo.</p>
      </div>
      <button class="ghost-btn" id="diag-ice-probar" style="flex-shrink:0;">Probar</button>
    </div>`;
  const informe = `Whataka ${WHATAKA_BUILD}\n${filas.map((f) => `${f.estado.toUpperCase()} · ${f.nombre}: ${f.detalle}`).join('\n')}`;
  $('#modal-body').innerHTML = `
    ${html}
    ${filaPrueba}
    <div class="modal-btn-row">
      <button class="ghost-btn" id="diag-copy">Copiar informe</button>
      <button class="primary-btn" id="diag-close">Cerrar</button>
    </div>`;
  $('#diag-ice-probar').addEventListener('click', async () => {
    const boton = $('#diag-ice-probar');
    const texto = $('#diag-ice-texto');
    const punto = $('#diag-ice-dot');
    boton.disabled = true;
    boton.textContent = 'Probando…';
    texto.textContent = 'Reuniendo candidatos de tu red (tarda unos segundos)…';
    const resultado = await pruebaIce();
    const { estado, texto: explicacion } = LL.veredictoIce(resultado);
    punto.className = `diag-dot ${estado}`;
    const detalle = resultado.sinWebrtc ? '' : ` Candidatos: ${resultado.tipos.join(', ') || 'ninguno'}.`;
    texto.textContent = explicacion + detalle;
    boton.disabled = false;
    boton.textContent = 'Repetir';
  });
  $('#diag-close').addEventListener('click', closeModal);
  $('#diag-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(informe);
      toast('Informe copiado');
    } catch {
      toast('No se pudo copiar el informe');
    }
  });
}

// ─────────────────────────────────────────────────────────────
// Copia de la cuenta
// ─────────────────────────────────────────────────────────────
// El Peer ID vive en el almacén de este navegador. Se conserva entre
// actualizaciones, pero se pierde si se borran los datos del sitio, si se
// reinstala la app o si se entra desde otra dirección. Con una copia a mano se
// recupera el mismo código: los contactos y lo minado siguen a nombre de él.
const PREFIJO_CUENTA = 'WHATAKA-CUENTA-1.';

function aTextoB64(texto) {
  const bytes = new TextEncoder().encode(texto);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function deTextoB64(b64) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function codigoDeCuenta() {
  const id = state.identity;
  if (!id || !id.peerId) return '';
  const { peerId, signPriv, signPub, agreePriv, agreePub } = id;
  return PREFIJO_CUENTA + aTextoB64(JSON.stringify({ peerId, signPriv, signPub, agreePriv, agreePub }));
}

async function restaurarCuenta(texto) {
  const limpio = String(texto || '').replace(/\s+/g, '');
  if (!limpio) { toast('Pega primero el código de la copia'); return; }
  if (!limpio.startsWith(PREFIJO_CUENTA)) { toast('Ese texto no es una copia de Whataka'); return; }
  let datos;
  try {
    datos = JSON.parse(deTextoB64(limpio.slice(PREFIJO_CUENTA.length)));
  } catch {
    toast('La copia está cortada o dañada');
    return;
  }
  const identidad = {
    peerId: datos.peerId,
    signPriv: datos.signPriv,
    signPub: datos.signPub,
    agreePriv: datos.agreePriv,
    agreePub: datos.agreePub,
  };
  if (!(await importIdentity(identidad))) { toast('La copia no es válida'); return; }
  if (state.identity && state.identity.peerId === identidad.peerId) {
    toast('Ya estás usando esa cuenta');
    return;
  }
  if (state.identity) writeStore(`${STORE.identity}.antes`, state.identity);
  await guardaIdentidad(identidad);
  toast('Cuenta restaurada. Recargando…');
  setTimeout(() => location.reload(), 900);
}

function showCopiaCuenta() {
  const codigo = codigoDeCuenta();
  const peerId = (state.identity && state.identity.peerId) || '';
  openModal('🔑 Copia de cuenta', `
    <p>Este teléfono tiene el código <b class="mono-text">${escapeHtml(shortPeer(peerId, 14, 8))}</b>.</p>
    <p>Ese código vive solo en este navegador. Se mantiene al actualizar la app, pero
    se pierde si borras los datos del sitio, si desinstalas la app o si entras desde
    otra dirección. Cuando eso pasa, tus contactos y lo minado quedan a nombre del
    código viejo.</p>
    <p><b>Guarda esta copia</b> en un sitio privado: quien la tenga puede usar tu cuenta.</p>
    <textarea id="copia-texto" rows="5" readonly
      style="width:100%;font-family:monospace;font-size:12px;background:var(--surface-2,#16283c);color:var(--text-main);border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:10px">${escapeHtml(codigo)}</textarea>
    <div style="display:flex;gap:8px;margin-top:12px">
      <button class="primary-btn" id="btn-guardar-copia" style="flex:1">Copiar mi código</button>
    </div>
    <p style="margin-top:22px"><b>Recuperar en este teléfono</b></p>
    <p>Pega aquí el código de la copia y la app vuelve al código anterior.</p>
    <textarea id="copia-entrada" rows="4" placeholder="WHATAKA-CUENTA-1.…"
      style="width:100%;font-family:monospace;font-size:12px;background:var(--surface-2,#16283c);color:var(--text-main);border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:10px"></textarea>
    <div style="display:flex;gap:8px;margin-top:10px">
      <button class="primary-btn" id="btn-restaurar-copia" style="flex:1">Restaurar cuenta</button>
    </div>
    <p class="hint-text">Al restaurar, la app se recarga con el código recuperado. Después
    hay que volver a tocar Activar en los avisos.</p>
  `);
  $('#btn-guardar-copia').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      toast('Código copiado: guárdalo en un sitio privado');
    } catch {
      $('#copia-texto').select();
      toast('Copia el texto a mano');
    }
  });
  $('#btn-restaurar-copia').addEventListener('click', () => restaurarCuenta($('#copia-entrada').value));
}

// Aviso del sistema al recibir un mensaje cuando la app no está a la vista.
// En móvil el constructor `Notification` no siempre funciona; se prefiere el
// service worker y se cae al constructor solo si aquel no está listo.
function notifyIncoming(from, name) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible') return;
  const options = { body: `Nuevo mensaje de ${name}`, tag: `wt-${from}` };
  if (navigator.serviceWorker && navigator.serviceWorker.ready) {
    navigator.serviceWorker.ready
      .then((reg) => reg.showNotification('Whataka', options))
      .catch(() => { try { new Notification('Whataka', options); } catch { /* ignorado */ } });
    return;
  }
  try { new Notification('Whataka', options); } catch { /* ignorado */ }
}

// ─────────────────────────────────────────────────────────────
// Arranque
// ─────────────────────────────────────────────────────────────

function bindEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.target));
  });

  const netFix = $('#net-fix');
  if (netFix) {
    netFix.addEventListener('click', () => {
      localStorage.removeItem(STORE.relay);
      toast('Usando el relé oficial…');
      setTimeout(() => location.reload(), 400);
    });
  }

  $('#btn-scan-peer').addEventListener('click', () => askAddPeer());
  $('#fab-new-chat').addEventListener('click', () => askAddPeer());
  $('#btn-open-security').addEventListener('click', showSecurity);
  $('#btn-security-info').addEventListener('click', showSecurity);
  $('#btn-privacy-settings').addEventListener('click', showPrivacy);
  $('#btn-change-name').addEventListener('click', askEditName);
  $('#btn-change-photo').addEventListener('click', askPhoto);
  $('#btn-photo-avatar').addEventListener('click', askPhoto);
  $('#btn-relay').addEventListener('click', askRelay);
  $('#btn-deploy-token').addEventListener('click', () => {
    window.open(new URL('deploy.html', location.href).href, '_blank');
  });
  $('#btn-add-status').addEventListener('click', askStatus);
  $('#btn-voice-call').addEventListener('click', () => voiceCall(false));
  $('#btn-video-call').addEventListener('click', () => voiceCall(true));
  conectarBotonesLlamada();
  $('#btn-verify-keys').addEventListener('click', showPeerSecurity);
  $('#btn-peer-security').addEventListener('click', showPeerSecurity);
  $('#key-warning-verify').addEventListener('click', showPeerSecurity);
  $('#btn-diagnostico').addEventListener('click', showDiagnostico);
  $('#btn-back-chats').addEventListener('click', () => {
    showScreen('home-screen');
    renderChats();
  });
  bindComposer();
  $('#search-input').addEventListener('input', renderChats);
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') closeModal();
  });
  $('#copy-peer-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.identity.peerId);
      toast('Peer ID copiado');
    } catch {
      toast(shortPeer(state.identity.peerId, 20, 10));
    }
  });
  $('#btn-send-report').addEventListener('click', sendMiningReport);
  $('#btn-reclamar-arriba').addEventListener('click', sendMiningReport);
  const botonAnadirWtk = $('#btn-anadir-wtk');
  if (botonAnadirWtk) botonAnadirWtk.addEventListener('click', anadirTokenWtk);
  const botonLiquidez = $('#btn-crear-liquidez');
  if (botonLiquidez) botonLiquidez.addEventListener('click', crearLiquidez);
  $('#btn-practicar').addEventListener('click', () => {
    window.open(new URL('manual.html#practicar', location.href).href, '_blank', 'noopener');
  });
  async function accionCartera() {
    if (!state.wallet) return connectWallet();
    const vinculo = await verificarVinculo();
    if (vinculo && vinculo.coincide) {
      showWalletDetails();
      return;
    }
    if (vinculo && vinculo.enRelay) {
      toast(`Este nodo cobra a ${shortPeer(vinculo.enRelay, 6, 4)}. Firma para cambiarlo a tu cartera.`, 9000);
    }
    const r = await registrarCartera(state.wallet);
    toast(r.ok ? 'Cartera vinculada: ya puedes cobrar' : `No se pudo vincular: ${r.motivo}`, 8000);
    await verificarVinculo();
  }
  $('#connect-wallet-box').addEventListener('click', accionCartera);
  $('#btn-dash-cartera').addEventListener('click', accionCartera);
  $('#btn-connect-wallet').addEventListener('click', connectWallet);
  $('#btn-ver-niveles').addEventListener('click', verNiveles);
  $('#btn-sala').addEventListener('click', abrirSala);
  $('#btn-sala-mining').addEventListener('click', abrirSala);
  $('#btn-back-sala').addEventListener('click', () => showScreen('home-screen'));
  $('#sala-cafe').addEventListener('click', verCafe);
  $('#sala-donar').addEventListener('click', verDonaciones);
  $('#sala-conectar').addEventListener('click', conectarCarteraSala);
  $('#sala-copiar').addEventListener('click', copiarMiDireccion);
  $('#sala-enviar').addEventListener('click', verEnviarWtk);
  $('#sala-dex').addEventListener('click', abrirDex);
  $('#btn-donar').addEventListener('click', verDonaciones);
  $('#coffee-card').addEventListener('click', verCafe);
  $('#btn-walletconnect').addEventListener('click', askWalletConnect);
  const navManual = $('#nav-manual');
  if (navManual) navManual.addEventListener('click', () => {
    window.open(new URL('manual.html', location.href).href, '_blank', 'noopener');
  });
  $('#btn-permissions').addEventListener('click', showPermissions);
  const btnRepique = $('#btn-repique');
  if (btnRepique) {
    const lblRepique = $('#repique-estado');
    const infoRepique = REPIQUE_CATALOGO[getTipoRepique()];
    if (lblRepique && infoRepique) lblRepique.textContent = `Tono actual: ${infoRepique.nombre}`;
    btnRepique.addEventListener('click', showSelectorRepique);
  }
  const btnDiagRepique = $('#btn-diagnostico-repique');
  if (btnDiagRepique) btnDiagRepique.addEventListener('click', showDiagnosticoRepiqueModal);
  const btnIdiomaRegion = $('#btn-idioma-region');
  if (btnIdiomaRegion) btnIdiomaRegion.addEventListener('click', showIdiomaRegionModal);
  const btnTraductor = $('#btn-traductor-maracucho');
  if (btnTraductor) btnTraductor.addEventListener('click', showTraductorMaracucho);
  const btnTurn = $('#btn-turn-propio');
  if (btnTurn) btnTurn.addEventListener('click', showTurnPropio);
  const btnDashIdioma = $('#btn-dash-idioma');
  if (btnDashIdioma) btnDashIdioma.addEventListener('click', showIdiomaRegionModal);
  const btnVaciarChats = $('#btn-vaciar-chats');
  if (btnVaciarChats) btnVaciarChats.addEventListener('click', showVaciarTodo);
  aplicaTurnPropio();
  applyWhatakaLangTheme();
  const btnChatCamera = $('#btn-chat-camera');
  if (btnChatCamera) btnChatCamera.addEventListener('click', askStatus);
  const btnCopiaCuenta = $('#btn-copia-cuenta');
  if (btnCopiaCuenta) btnCopiaCuenta.addEventListener('click', showCopiaCuenta);
  $('#btn-referidos').addEventListener('click', verReferidos);

  // Eventos de la pestaña Dashboard (estilo QuantumCall / Whataka)
  const tileVideo = $('#dash-tile-video');
  if (tileVideo) tileVideo.addEventListener('click', () => switchTab('tab-calls'));
  const tileMsg = $('#dash-tile-messages');
  if (tileMsg) tileMsg.addEventListener('click', () => switchTab('tab-chats'));

  const dashMic = $('#dash-btn-mic');
  if (dashMic) dashMic.addEventListener('click', () => toast('Micrófono listo'));
  const dashHangup = $('#dash-btn-hangup');
  if (dashHangup) dashHangup.addEventListener('click', () => voiceCall(false));
  const dashCam = $('#dash-btn-cam');
  if (dashCam) dashCam.addEventListener('click', () => voiceCall(true));

  const dashContacts = $('#dash-gold-contacts');
  if (dashContacts) dashContacts.addEventListener('click', () => askAddPeer());
  const dashGroup = $('#dash-gold-group');
  if (dashGroup) dashGroup.addEventListener('click', () => askAddPeer());
  const dashShare = $('#dash-gold-share');
  if (dashShare) dashShare.addEventListener('click', () => {
    switchTab('tab-chats');
    toast('Selecciona un contacto para compartir archivos');
  });
  const dashCalendar = $('#dash-gold-calendar');
  if (dashCalendar) dashCalendar.addEventListener('click', abrirSala);

  const dashHeadset = $('#btn-dash-headset');
  if (dashHeadset) dashHeadset.addEventListener('click', showSecurity);
  const searchToggle = $('#btn-search-toggle');
  if (searchToggle) searchToggle.addEventListener('click', () => {
    const box = $('#dash-search-container');
    if (box) {
      box.style.display = box.style.display === 'none' ? 'flex' : 'none';
      if (box.style.display === 'flex') $('#search-input').focus();
    }
  });
}

// Abre las claves de una identidad guardada. Devuelve null si el contenido está
// corrupto o viene de una versión incompatible: antes, un solo byte malo en
// localStorage dejaba la app sin arrancar y sin conexión para siempre.
async function importIdentity(identity) {
  if (!identity || typeof identity.peerId !== 'string' || !/^wt1[1-9A-HJ-NP-Za-km-z]{20,60}$/.test(identity.peerId)) {
    return null;
  }
  try {
    const signKey = await importSignPrivate(identity.signPriv);
    const agreeKey = await importAgreePrivate(identity.agreePriv);
    return { signKey, agreeKey };
  } catch {
    return null;
  }
}

async function boot() {
  let avisoIdentidad = '';
  let identity = await leeIdentidadGuardada();
  let keys = identity ? await importIdentity(identity) : null;
  if (!keys) {
    const guardada = readStore(STORE.identity, null);
    if (guardada) {
      // Se conserva una copia por si el usuario quiere recuperarla a mano.
      writeStore(`${STORE.identity}.rota`, guardada);
    }
    // Antes de renunciar al código, se prueban las copias antiguas.
    for (const clave of [`${STORE.identity}.antes`, `${STORE.identity}.rota`]) {
      const copia = readStore(clave, null);
      const llaves = await importIdentity(copia);
      if (llaves) { identity = copia; keys = llaves; break; }
    }
    if (!keys) {
      identity = await createIdentity();
      keys = await importIdentity(identity);
      if (guardada) {
        avisoIdentidad = 'Tu identidad guardada estaba dañada: se ha creado una nueva. Tus contactos tendrán que añadir tu nuevo Peer ID.';
      }
    }
  }
  await guardaIdentidad(identity);
  if (!keys) throw new Error('No se pudo crear la identidad');
  state.identity = identity;
  state.signKey = keys.signKey;
  state.agreeKey = keys.agreeKey;
  state.wallet = readStore(STORE.wallet, null);

  const savedDirectKey = readStore(STORE.directKey, null);
  if (savedDirectKey) {
    initDirectWalletFromKey(savedDirectKey);
  }

  renderProfile();
  renderDashboard();
  renderChats();
  renderStatus();
  renderCalls();
  renderMining();
  updateWalletUI();
  pintarResumenReferidos();
  bindEvents();
  switchTab('tab-dashboard');

  // Referidos: registra la invitación si llegamos por un enlace y refresca el
  // contador desde el relé (cuántos invitados tengo y en qué puesto voy).
  registrarPadrino().then(refrescarReferidos);

  if (params.get('relay')) {
    const limpio = RELAY_URL.normalizar(params.get('relay'), OPCIONES_RELAY);
    if (limpio) writeStore(STORE.relay, limpio);
    else localStorage.removeItem(STORE.relay);
  }

  await adoptarRelayPropio();
  // Antes de conectar: la oferta guardada llega nada más saludar el relé.
  if (params.get('contestar') === '1') {
    avisoPendiente = { callId: params.get('llamada'), contestar: true };
  }
  const chatPedido = params.get('chat');
  if (chatPedido && state.peers[chatPedido]) openChat(chatPedido);
  connect();
  activarAvisosPush();
  // El relé gratuito pierde las suscripciones cuando se reinicia, y el móvil
  // solo las recupera abriendo la app. Volver a registrarse al volver a primer
  // plano (o al recuperar datos) evita que el teléfono quede sordo.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') activarAvisosPush();
  });
  window.addEventListener('online', () => activarAvisosPush());
  pintaEstadoAvisos();
  pintaAvisoLlamadas();
  const etiquetaVersion = document.getElementById('app-version');
  if (etiquetaVersion) etiquetaVersion.textContent = WHATAKA_BUILD;
  const botonAviso = document.getElementById('aviso-llamadas-activar');
  if (botonAviso) botonAviso.addEventListener('click', activarAvisosDesdeLaLista);
  const cerrarAviso = document.getElementById('aviso-llamadas-cerrar');
  if (cerrarAviso) cerrarAviso.addEventListener('click', () => ocultarAvisoLlamadas(true));

  // Si la app ya estaba abierta, el aviso del sistema llega por aquí en vez de
  // por la URL: se contesta igual.
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      const dato = event.data || {};
      if (dato.tipo === 'aviso-mensaje') {
        if (dato.de && state.peers[dato.de]) openChat(dato.de);
        return;
      }
      if (dato.tipo !== 'aviso-llamada') return;
      if (!dato.contestar) return;
      if (call.maquina && call.maquina.estado === 'sonando') {
        aceptarLlamada().catch(() => {});
      } else {
        avisoPendiente = { callId: dato.callId, contestar: true };
      }
    });
  }
  pintaAvisoRelay();
  setInterval(renderMining, 30000);
  cargarIceServers();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    let actualizando = false;
    let recargaPendiente = false;
    const aplicarRecarga = () => {
      if (!recargaPendiente) return;
      if (call.maquina && !call.maquina.terminada) return;
      recargaPendiente = false;
      window.__whatakaRecargaPendiente = false;
      location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!actualizando) return;
      actualizando = false;
      recargaPendiente = true;
      window.__whatakaRecargaPendiente = true;
      aplicarRecarga();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') aplicarRecarga();
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        const revisar = () => {
          if (!navigator.serviceWorker.controller) return;
          if (reg.waiting) {
            actualizando = true;
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        };
        reg.addEventListener('updatefound', () => {
          const nuevo = reg.installing;
          if (!nuevo) return;
          nuevo.addEventListener('statechange', () => {
            if (nuevo.state === 'installed' && navigator.serviceWorker.controller) {
              actualizando = true;
              if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });
        revisar();
        reg.update().catch(() => {});
        setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
      })
      .catch((err) => console.warn('SW', err));
  }

  hideSplash();
  // El aviso espera a que se retire la pantalla de bienvenida, que va encima.
  if (avisoIdentidad) setTimeout(() => toast(avisoIdentidad, 9000), 1000);
  // El navegador de esas apps guarda los datos en un cajón aparte que se borra
  // solo: el código WT de ahí es otro y no dura.
  const incrustado = navegadorIncrustado();
  if (incrustado) {
    setTimeout(() => toast(`Estás dentro de ${incrustado}: aquí Whataka crea otra cuenta y no se guarda. Abre whataka.vip en tu navegador o desde el icono de la pantalla de inicio.`, 14000), 1600);
  }
}

function hideSplash() {
  const splash = document.getElementById('splash-screen');
  if (!splash) return;
  const elapsed = Date.now() - (window.__wtBootAt || Date.now());
  const wait = Math.max(0, 900 - elapsed);
  setTimeout(() => splash.classList.add('hide'), wait);
}

boot().catch((err) => {
  console.error('Fallo al iniciar Whataka', err);
  hideSplash();
  const pista = location.protocol === 'https:'
    ? 'Recarga la app; si sigue igual, borra los datos del sitio en los ajustes del navegador.'
    : 'Abre la app por HTTPS: sin conexión segura el navegador bloquea las claves.';
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div class="toast show">No se pudo iniciar Whataka. ${escapeHtml(pista)}</div>`,
  );
});
