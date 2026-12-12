'use strict';

/* Relé de Whataka.
 *
 * El relé es deliberadamente "tonto": mantiene la presencia de los nodos y
 * reenvía sobres cifrados de un Peer ID a otro. Nunca ve el texto en claro,
 * porque el cifrado AES-256-GCM se hace en el navegador.
 */

const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { ethers } = require('ethers');
const { WebSocketServer } = require('ws');
const voucher = require('./lib/voucher');
const valePendiente = require('./lib/vale-pendiente');
const donaciones = require('./lib/donaciones');
const referidos = require('./lib/referidos');
const push = require('./lib/push');
const buzon = require('./lib/buzon');
const persistencia = require('./lib/persistencia');
const metricas = require('./lib/metricas');

const PORT = Number(process.env.PORT) || 10000;
const MAX_FRAME = 512 * 1024;
// Un Peer ID es el hash de la clave de identidad. Si esta comprobación está
// activa, nadie puede presentarse con el código de otra persona. Se puede
// desactivar solo para pruebas antiguas con REQUIRE_IDENTITY=0.
const REQUIRE_IDENTITY = process.env.REQUIRE_IDENTITY !== '0';

// Configuración de minería on-chain. Si falta la clave del firmante o la
// dirección del contrato, el relé sigue funcionando (chat y presencia), pero
// el endpoint de vales responde 503.
const CHAIN_ID = Number(process.env.CHAIN_ID) || 137; // Polygon real por defecto
const MINING_CONTRACT = (process.env.MINING_CONTRACT || '').trim();
const REPORT_SIGNER_KEY = (process.env.REPORT_SIGNER_KEY || '').trim();
// `Number(x) || defecto` convierte un 0 explícito en el valor por defecto, y
// con estas dos variables el 0 es una elección válida (sin enfriamiento).
function numeroDeEntorno(nombre, porDefecto) {
  const bruto = process.env[nombre];
  if (bruto === undefined || bruto === '') return porDefecto;
  const valor = Number(bruto);
  return Number.isFinite(valor) ? valor : porDefecto;
}

const VOUCHER_TTL_SECONDS = numeroDeEntorno('VOUCHER_TTL_SECONDS', 1800);
// Las unidades las mide el relé, pero aun así se acota cuánto puede pagar un
// solo vale y cada cuánto se puede pedir otro.
const MAX_REWARD_PER_CLAIM_WEI = BigInt(process.env.MAX_REWARD_PER_CLAIM_WEI || 5n * 10n ** 18n);
const CLAIM_COOLDOWN_SECONDS = numeroDeEntorno('CLAIM_COOLDOWN_SECONDS', 600);
// Mínimo que debe haber pendiente para firmar un vale. Con 1 WTK el cobro
// paga de sobra su comisión; por debajo, se acumula y no se gasta gas.
const MIN_CLAIM_WEI = BigInt(process.env.MIN_CLAIM_WEI || 10n ** 18n);

// Cartera de donaciones (la del administrador). Se configura por variable de
// entorno para NO incrustarla en el código: al pasar a Polygon real solo hay
// que cambiar este valor en Render y volver a desplegar.
const DONATION_WALLET = (process.env.DONATION_WALLET || '').trim();

// Un solo dominio para la app. La identidad vive en localStorage, que es por
// origen: si la misma app responde en whataka.vip y en el subdominio de Render,
// cada dirección crea un Peer ID distinto y los contactos "desaparecen" al
// cambiar de enlace. Solo se redirigen las páginas; /relay y /api siguen
// atendiendo a la app de GitHub Pages, que habla con este host.
const CANONICAL_HOST = (process.env.CANONICAL_HOST || 'whataka.vip').trim().toLowerCase();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (!/text\/html/i.test(req.headers.accept || '')) return next();
  if (req.path === '/relay' || req.path.startsWith('/api/')) return next();
  // Rescate de cuentas creadas cuando la app se abría desde este subdominio: el
  // código vive en el almacén de este origen y hay que poder leerlo antes de
  // mandar al dominio oficial.
  if (req.path === '/recuperar.html') return next();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
  const esSubdominioRender = host.endsWith('.onrender.com');
  if (!esSubdominioRender || host === CANONICAL_HOST) return next();
  return res.redirect(301, `https://${CANONICAL_HOST}${req.originalUrl}`);
});

// El frontend puede vivir en otro origen (GitHub Pages) o dentro del propio relé.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  // Permisos que la app necesita (cámara, micrófono, ubicación y avisos del
  // sistema). Sin esta cabecera, los navegadores embebidos de las wallets
  // bloquean cámara y micrófono aunque la persona los conceda.
  res.setHeader(
    'Permissions-Policy',
    'camera=(self), microphone=(self), geolocation=(self), notifications=(self)',
  );
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
});

// ── Estado en memoria ────────────────────────────────────────────────────────
const peers = new Map();          // peerId -> { name, signPub, agreePub, sockets:Set, connectedAt }
const ledger = new Map();         // peerId -> { score, reports, lastReportAt }
const wallets = new Map();        // peerId -> { address, peerId, registeredAt }
const mining = new Map();         // peerId -> unidades medidas por el relé
const referrals = new Map();      // invitado(peerId) -> { padrino, at }
const esperasRepique = new Map(); // callId -> temporizador que espera la confirmación del móvil

// Si la llamada se contesta, se cuelga o el móvil confirma, el temporizador que
// iba a empezar a repicar tiene que morir con ella: si no, un repique tardío
// despertaría el teléfono por una llamada que ya terminó.
function cancelarEspera(callId) {
  const espera = esperasRepique.get(callId);
  if (!espera) return;
  clearTimeout(espera);
  esperasRepique.delete(callId);
}
const directorio = new Map();     // peerId -> { name, agreePub, signPub, at } (sobrevive a la desconexión)
const startedAt = Date.now();

// ── Unidades de minería medidas por el relé ─────────────────────────────────
// El navegador no decide las unidades: solo suman los sobres que este proceso
// reenvía de verdad, la señalización de llamadas y los minutos conectado. Un
// vale nunca paga por actividad que el relé no haya visto pasar.

function miningEntry(peerId) {
  let entry = mining.get(peerId);
  if (!entry) {
    entry = {
      relay: 0n,
      call: 0n,
      uptimeMs: 0,
      sessionStart: 0,
      claimed: { relay: 0n, uptime: 0n, call: 0n },
      claimCount: 0,
      lastClaimAt: 0,
      vale: null,
    };
    mining.set(peerId, entry);
  }
  return entry;
}

function openMiningSession(peerId) {
  const entry = miningEntry(peerId);
  if (!entry.sessionStart) entry.sessionStart = Date.now();
}

function closeMiningSession(peerId) {
  const entry = mining.get(peerId);
  if (!entry || !entry.sessionStart) return;
  entry.uptimeMs += Date.now() - entry.sessionStart;
  entry.sessionStart = 0;
}

function uptimeMinutesOf(entry) {
  const live = entry.sessionStart ? Date.now() - entry.sessionStart : 0;
  return BigInt(Math.floor((entry.uptimeMs + live) / 60000));
}

function measuredUnits(peerId) {
  const entry = mining.get(peerId);
  if (!entry) return { relay: 0n, store: 0n, uptime: 0n, call: 0n, reputation: 0n };
  // `store` y `reputation` dependen del historial local del navegador, así que
  // el relé no puede comprobarlos y no los paga.
  return {
    relay: entry.relay,
    store: 0n,
    uptime: uptimeMinutesOf(entry),
    call: entry.call,
    reputation: 0n,
  };
}

function claimableUnits(peerId) {
  const entry = mining.get(peerId);
  const total = measuredUnits(peerId);
  if (!entry) return total;
  // Lo retenido por un vale caducado ya no está gastado: si no se descuenta,
  // la app dice "nada que reclamar" con unidades que sí están pendientes.
  const libre = valePendiente.unidadesLiberables(entry, Math.floor(Date.now() / 1000));
  const rest = (measured, claimed, devolver) => {
    const gastado = claimed > devolver ? claimed - devolver : 0n;
    return measured > gastado ? measured - gastado : 0n;
  };
  return {
    relay: rest(total.relay, entry.claimed.relay, libre.relay),
    store: 0n,
    uptime: rest(total.uptime, entry.claimed.uptime, libre.uptime),
    call: rest(total.call, entry.claimed.call, libre.call),
    reputation: 0n,
  };
}

function unitsToJson(units) {
  return {
    relay: units.relay.toString(),
    store: units.store.toString(),
    uptime: units.uptime.toString(),
    call: units.call.toString(),
    reputation: units.reputation.toString(),
  };
}

// Invitados de cada padrino, para contar rápido. Se deriva de `referrals`.
function invitadosDe(padrino) {
  const out = [];
  for (const [invitado, r] of referrals) if (r.padrino === padrino) out.push(invitado);
  return out;
}

function tablaInvitadores() {
  const counts = new Map();
  for (const r of referrals.values()) counts.set(r.padrino, (counts.get(r.padrino) || 0) + 1);
  return [...counts.entries()].map(([peerId, count]) => ({ peerId, count }));
}

function peerList() {
  return [...peers.values()].map((p) => ({
    id: p.id,
    name: p.name,
    agreePub: p.agreePub,
    photo: p.photo,
    connections: p.sockets.size,
  }));
}

// Solo aceptamos una miniatura JPEG en base64 y con un tope de tamaño; así la
// foto nunca desborda la presencia ni puede colarse otro tipo de dato.
const PHOTO_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]{40,24000}$/;

function sanitizePhoto(photo) {
  return typeof photo === 'string' && PHOTO_RE.test(photo) ? photo : undefined;
}

function validatePeerId(id) {
  return typeof id === 'string' && /^wt1[1-9A-HJ-NP-Za-km-z]{20,60}$/.test(id);
}

// La clave ECDH que llega en `hello` tiene que ser un punto P-256 sin comprimir
// (65 bytes, empieza por 0x04). Así el relé no reenvía claves basura que luego
// rompen el cifrado en el otro móvil.
function rechazarIdentidad(socket, motivo) {
  metricas.inc('identity_rejected_total');
  socket.close(1008, motivo);
}

function validateAgreePub(pub) {
  if (typeof pub !== 'string') return false;
  let raw;
  try {
    raw = Buffer.from(pub, 'base64');
  } catch {
    return false;
  }
  if (raw.length !== 65 || raw[0] !== 0x04) return false;
  try {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPublicKey(raw);
    return true;
  } catch {
    return false;
  }
}

// ── Persistencia ────────────────────────────────────────────────────────────
// El estado sobrevive a un reinicio si DATA_DIR apunta a un volumen que no se
// borre. En Render free el disco es efímero; en un relé propio, el volumen de
// Docker o el disco persistente de Render sí lo conservan.
function serializarMining(entry) {
  const claimed = entry.claimed || {};
  return {
    relay: entry.relay.toString(),
    call: entry.call.toString(),
    uptimeMs: Number(entry.uptimeMs) || 0,
    claimed: {
      relay: (claimed.relay || 0n).toString(),
      uptime: (claimed.uptime || 0n).toString(),
      call: (claimed.call || 0n).toString(),
    },
    claimCount: Number(entry.claimCount) || 0,
    lastClaimAt: Number(entry.lastClaimAt) || 0,
    vale: entry.vale || null,
  };
}

function estadoParaGuardar() {
  return {
    directorio: Object.fromEntries(directorio),
    ledger: Object.fromEntries(ledger),
    wallets: Object.fromEntries(wallets),
    referrals: Object.fromEntries(referrals),
    mining: Object.fromEntries([...mining].map(([id, e]) => [id, serializarMining(e)])),
    push: push.exportar(),
  };
}

async function cargarEstadoPersistido() {
  const estado = await persistencia.cargarInicial();
  if (!estado) return;
  const big = (valor) => {
    try {
      return BigInt(valor);
    } catch {
      return 0n;
    }
  };
  for (const [id, p] of Object.entries(estado.directorio || {})) {
    if (!validatePeerId(id) || !p || typeof p !== 'object') continue;
    directorio.set(id, {
      name: typeof p.name === 'string' ? p.name.slice(0, 40) : '',
      agreePub: typeof p.agreePub === 'string' ? p.agreePub : null,
      signPub: typeof p.signPub === 'string' ? p.signPub : null,
      at: Number(p.at) || Date.now(),
    });
  }
  for (const [id, e] of Object.entries(estado.ledger || {})) {
    if (validatePeerId(id) && e && typeof e === 'object') ledger.set(id, e);
  }
  for (const [id, e] of Object.entries(estado.wallets || {})) {
    if (validatePeerId(id) && e && typeof e === 'object') wallets.set(id, e);
  }
  for (const [id, e] of Object.entries(estado.referrals || {})) {
    if (validatePeerId(id) && e && typeof e === 'object') referrals.set(id, e);
  }
  for (const [id, e] of Object.entries(estado.mining || {})) {
    if (!validatePeerId(id) || !e || typeof e !== 'object') continue;
    const claimed = e.claimed || {};
    mining.set(id, {
      relay: big(e.relay),
      call: big(e.call),
      uptimeMs: Number(e.uptimeMs) || 0,
      sessionStart: 0,
      claimed: {
        relay: big(claimed.relay),
        uptime: big(claimed.uptime),
        call: big(claimed.call),
      },
      claimCount: Number(e.claimCount) || 0,
      lastClaimAt: Number(e.lastClaimAt) || 0,
      vale: e.vale && typeof e.vale === 'object' ? e.vale : null,
    });
  }
  if (estado.push) push.importar(estado.push);
  console.log(`Estado persistido cargado: ${directorio.size} contactos, ${ledger.size} reportes, ${mining.size} mineros`);
}


function extraMetricas() {
  const guardado = persistencia.info();
  return {
    peers: peers.size,
    directorio: directorio.size,
    buzonMensajes: buzon.total(),
    pushSuscripciones: push.total(),
    persistencia: guardado.existe || guardado.remota,
    persistenciaRemota: guardado.remota,
    persistenciaTipo: guardado.tipoRemota,
    persistenciaError: guardado.ultimoErrorRemoto,
    persistenciaConfig: guardado.config,
  };
}

// ── Rutas HTTP ───────────────────────────────────────────────────────────────
app.get('/metrics', (req, res) => {
  const token = (process.env.METRICS_TOKEN || '').trim();
  if (token) {
    const auth = String(req.headers.authorization || '');
    const provided = auth.startsWith('Bearer ') ? auth.slice(7) : String(req.query.token || '');
    if (provided !== token) return res.status(401).json({ error: 'no autorizado' });
  }
  res.type('text/plain; version=0.0.4; charset=utf-8').send(metricas.render(extraMetricas()));
});

app.get('/api/status', (req, res) => {
  res.json({
    ok: true,
    service: 'whataka-relay',
    ...extraMetricas(),
    ledger: ledger.size,
    wallets: wallets.size,
    referrals: referrals.size,
    mining: mining.size,
    metricas: metricas.snapshot(),
  });
});

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'whataka-relay',
    peers: peers.size,
    repiques: push.repiquesActivos(),
    persistencia: persistencia.info().existe || persistencia.info().remota,
    persistenciaRemota: persistencia.info().remota,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    time: new Date().toISOString(),
  });
});

app.get('/api/peers', (req, res) => {
  res.json({ count: peers.size, peers: peerList().map(({ id, name, connections }) => ({ id, name, connections })) });
});

// Credenciales TURN que caducan. Si hay un servicio que las emite, el relé las
// pide y las guarda en caché: la clave larga vive solo en el servidor y quien
// abra /api/ice se lleva unas credenciales que pronto dejan de valer.
let turnFresco = { valor: null, expira: 0, ultimoBueno: null };

function urlCredencialesTurn() {
  const base = (process.env.ICE_TURN_API_URL || '').trim();
  if (!base) return null;
  const clave = (process.env.ICE_TURN_API_KEY || '').trim();
  if (base.includes('{key}')) return base.replace('{key}', encodeURIComponent(clave));
  return base;
}

function soloServidoresTurn(datos) {
  const lista = Array.isArray(datos)
    ? datos
    : (datos && Array.isArray(datos.iceServers) ? datos.iceServers : [datos]);
  const salida = [];
  for (const servidor of lista) {
    if (!servidor || !servidor.urls) continue;
    const urls = (Array.isArray(servidor.urls) ? servidor.urls : [servidor.urls])
      .filter((u) => typeof u === 'string' && /^turns?:/.test(u.trim()));
    if (!urls.length) continue;
    salida.push({ urls, username: servidor.username, credential: servidor.credential });
  }
  return salida;
}

async function servidoresTurnFrescos() {
  const url = urlCredencialesTurn();
  if (!url) return null;
  const ahora = Date.now();
  if (turnFresco.valor && ahora < turnFresco.expira) return turnFresco.valor;
  const ttl = Number(process.env.ICE_TURN_API_TTL || 1800) * 1000;
  const clave = (process.env.ICE_TURN_API_KEY || '').trim();
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: control.signal,
      headers: clave && !url.includes(encodeURIComponent(clave))
        ? { Authorization: `Bearer ${clave}` }
        : {},
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const servidores = soloServidoresTurn(await res.json());
    if (!servidores.length) throw new Error('sin servidores TURN');
    turnFresco = { valor: servidores, expira: ahora + ttl, ultimoBueno: servidores };
    return servidores;
  } catch {
    // Si el servicio falla se sigue usando lo último bueno hasta que se pueda
    // renovar: una caída del proveedor no debe dejar sin llamadas.
    return turnFresco.ultimoBueno;
  } finally {
    clearTimeout(reloj);
  }
}

// Servidores ICE para las llamadas. STUN basta en la mayoría de redes; con
// TURN (redes móviles o NAT estricto) se configura por variables de entorno,
// sin tocar el código. El navegador pide esta lista al iniciar una llamada.
app.get('/api/ice', async (req, res) => {
  const stun = (process.env.ICE_STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const iceServers = [{ urls: stun }];
  // El TURN solo se entrega a un teléfono identificado: abrir la dirección a
  // mano devuelve STUN y nada más, así que las credenciales no quedan a la vista.
  if (!validatePeerId(String(req.query.peerId || ''))) return res.json({ iceServers });
  const frescos = await servidoresTurnFrescos();
  if (frescos && frescos.length) {
    iceServers.push(...frescos);
  } else {
    const turnUrl = (process.env.ICE_TURN_URL || '').trim();
    if (turnUrl) {
      iceServers.push({
        urls: turnUrl.split(',').map((s) => s.trim()).filter(Boolean),
        username: process.env.ICE_TURN_USERNAME || undefined,
        credential: process.env.ICE_TURN_CREDENTIAL || undefined,
      });
    }
  }
  res.json({ iceServers });
});

app.post('/api/mining/report', (req, res) => {
  const body = req.body || {};
  const { peerId, signPub, signature, nonce } = body;

  if (!validatePeerId(peerId)) {
    return res.status(400).json({ error: 'peerId inválido' });
  }
  if (typeof signPub !== 'string' || typeof signature !== 'string' || !signature) {
    return res.status(400).json({ error: 'signPub y signature son obligatorios' });
  }
  if (typeof nonce !== 'string' || nonce.length < 8) {
    return res.status(400).json({ error: 'nonce inválido' });
  }

  const relayUnits = Math.max(0, Math.min(1e9, Number(body.relayUnits) || 0));
  const storeUnits = Math.max(0, Math.min(1e9, Number(body.storeUnits) || 0));
  const uptimeMinutes = Math.max(0, Math.min(1e6, Number(body.uptimeMinutes) || 0));

  const unsigned = {
    peerId,
    signPub,
    relayUnits,
    storeUnits,
    uptimeMinutes,
    issuedAt: body.issuedAt,
    nonce,
  };

  let signatureOk = false;
  try {
    const key = crypto.createPublicKey({
      key: Buffer.from(signPub, 'base64'),
      format: 'der',
      type: 'spki',
    });
    signatureOk = crypto.verify(
      'sha256',
      Buffer.from(JSON.stringify(unsigned)),
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64'),
    );
  } catch (err) {
    signatureOk = false;
  }

  if (!signatureOk) {
    return res.status(400).json({ error: 'firma ECDSA inválida' });
  }

  const score = Number((relayUnits * 0.5 + storeUnits * 0.3 + uptimeMinutes * 0.2).toFixed(4));
  const reward = Number((score / 100).toFixed(6));

  const entry = ledger.get(peerId) || { score: 0, reward: 0, reports: 0 };
  entry.score = Number((entry.score + score).toFixed(4));
  entry.reward = Number((entry.reward + reward).toFixed(6));
  entry.reports += 1;
  entry.lastReportAt = new Date().toISOString();
  ledger.set(peerId, entry);
  metricas.inc('mining_reports_total');
  persistencia.programar(estadoParaGuardar);

  res.json({ ok: true, score, reward, total: entry });
});

// ── Minería on-chain ────────────────────────────────────────────────────────
// La app necesita saber a qué contrato/cadena apuntar y si el relé puede firmar.
app.get('/api/mining/config', (req, res) => {
  res.json({
    configured: Boolean(MINING_CONTRACT && REPORT_SIGNER_KEY),
    chainId: CHAIN_ID,
    contract: MINING_CONTRACT || null,
    weights: {
      relay: Number(voucher.WEIGHTS.relay),
      store: Number(voucher.WEIGHTS.store),
      uptime: Number(voucher.WEIGHTS.uptime),
      call: Number(voucher.WEIGHTS.call),
      reputation: Number(voucher.WEIGHTS.reputation),
    },
    rewardFactor: voucher.REWARD_FACTOR.toString(),
    maxRewardPerClaim: MAX_REWARD_PER_CLAIM_WEI.toString(),
    minClaimWei: MIN_CLAIM_WEI.toString(),
    minClaimFormatted: ethers.formatEther(MIN_CLAIM_WEI),
    cooldownSeconds: CLAIM_COOLDOWN_SECONDS,
  });
});

// ── Precio del par WTK/WPOL ─────────────────────────────────────────────────
// La página de liquidez necesita la proporción actual para rellenar la casilla
// que el usuario no escribe. Se consulta aquí y se guarda un minuto.

const PAR_WTK_WPOL = '0xBbA5dd1bE09B78EFEF3a603e431D192E90695a18';
const WPOL = '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270';
let cachePar = { cuando: 0, datos: null };
let nodoPar = null;

app.get('/api/par', async (req, res) => {
  if (cachePar.datos && Date.now() - cachePar.cuando < 60_000) {
    return res.json(cachePar.datos);
  }
  try {
    nodoPar = nodoPar || new ethers.JsonRpcProvider(
      process.env.POLYGON_RPC || 'https://polygon-bor-rpc.publicnode.com');
    const par = new ethers.Contract(PAR_WTK_WPOL, [
      'function getReserves() view returns (uint112,uint112,uint32)',
      'function token0() view returns (address)',
    ], nodoPar);
    const [reservas, token0] = await Promise.all([par.getReserves(), par.token0()]);
    const esPol = token0.toLowerCase() === WPOL.toLowerCase();
    const pol = ethers.formatEther(esPol ? reservas[0] : reservas[1]);
    const wtk = ethers.formatEther(esPol ? reservas[1] : reservas[0]);
    const datos = {
      pair: PAR_WTK_WPOL,
      token: MINING_CONTRACT || null,
      pol,
      wtk,
      price: Number(pol) / Number(wtk),
    };
    cachePar = { cuando: Date.now(), datos };
    res.json(datos);
  } catch {
    res.status(503).json({ error: 'sin datos del par' });
  }
});

// ── Cotización de venta WTK → USDT ──────────────────────────────────────────
// Va por dos saltos (WTK → WPOL → USDT) para no crear un par nuevo.

const USDT = '0xc2132D05D31c914a87C6611C10748AEb04B58e8F';
const PAR_WTK_WPOL_TOKEN = '0x09b839f03d6266a18A898bF0be37a4e2fB94b4c8';
const ROUTER_QUICKSWAP = '0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff';

app.get('/api/cotizacion', async (req, res) => {
  const texto = String(req.query.wtk || '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(texto)) {
    return res.status(400).json({ error: 'cantidad no válida' });
  }
  try {
    nodoPar = nodoPar || new ethers.JsonRpcProvider(
      process.env.POLYGON_RPC || 'https://polygon-bor-rpc.publicnode.com');
    const entrada = ethers.parseUnits(texto, 18);
    if (entrada === 0n) return res.json({ wtk: texto, pol: '0', usdt: '0' });
    const router = new ethers.Contract(ROUTER_QUICKSWAP, [
      'function getAmountsOut(uint256,address[]) view returns (uint256[])',
    ], nodoPar);
    const token = MINING_CONTRACT || PAR_WTK_WPOL_TOKEN;
    const salida = await router.getAmountsOut(entrada, [token, WPOL, USDT]);
    res.json({
      wtk: texto,
      pol: ethers.formatEther(salida[1]),
      usdt: ethers.formatUnits(salida[2], 6),
    });
  } catch {
    res.status(503).json({ error: 'sin cotización' });
  }
});

function isAddress(value) {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
}

// ── Donaciones: destino y registro de carteras ──────────────────────────────
// El registro guarda, por Peer ID, la cartera que el usuario demuestra poseer.
// La prueba es una firma de esa cartera (personal_sign) sobre un mensaje que
// incluye su Peer ID: así nadie puede registrar una cartera que no es suya.

app.get('/api/donations/config', (req, res) => {
  res.json({
    chainId: CHAIN_ID,
    // Si no hay variable configurada, el frontend usa su respaldo.
    wallet: DONATION_WALLET || null,
    configured: Boolean(DONATION_WALLET),
  });
});

app.post('/api/wallets', async (req, res) => {
  const body = req.body || {};
  const { peerId, address, signature, signPub, nodeSignature } = body;

  if (!validatePeerId(peerId)) {
    return res.status(400).json({ error: 'peerId inválido' });
  }
  if (!isAddress(address)) {
    return res.status(400).json({ error: 'dirección de cartera inválida' });
  }
  if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signature)) {
    return res.status(400).json({ error: 'firma inválida' });
  }

  const message = donaciones.mensajeRegistroCartera(peerId, address);

  // Firma del nodo: sin ella cualquiera podría apuntar su cartera al Peer ID de
  // otro y cobrar las unidades que ese nodo ha minado.
  if (typeof signPub !== 'string' || !signPub || typeof nodeSignature !== 'string' || !nodeSignature) {
    return res.status(400).json({ error: 'falta la firma del nodo' });
  }
  if (peerIdDeSignPub(signPub) !== peerId) {
    return res.status(400).json({ error: 'el Peer ID no corresponde a esa clave' });
  }
  let nodoOk = false;
  try {
    const key = crypto.createPublicKey({
      key: Buffer.from(signPub, 'base64'),
      format: 'der',
      type: 'spki',
    });
    nodoOk = crypto.verify(
      'sha256',
      Buffer.from(message),
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(nodeSignature, 'base64'),
    );
  } catch {
    nodoOk = false;
  }
  if (!nodoOk) {
    return res.status(400).json({ error: 'la firma del nodo no corresponde a ese Peer ID' });
  }

  let recovered;
  try {
    recovered = ethers.verifyMessage(message, signature);
  } catch {
    return res.status(400).json({ error: 'no se pudo verificar la firma' });
  }
  if (recovered.toLowerCase() !== address.toLowerCase()) {
    return res.status(400).json({ error: 'la firma no corresponde a esa cartera' });
  }

  const entry = {
    address: recovered, // con las mayúsculas de comprobación de ethers
    peerId,
    registeredAt: new Date().toISOString(),
  };
  wallets.set(peerId, entry);
  metricas.inc('wallets_registered_total');
  persistencia.programar(estadoParaGuardar);
  res.json({ ok: true, wallet: entry });
});

app.get('/api/wallets/:peerId', (req, res) => {
  const entry = wallets.get(req.params.peerId);
  if (!entry) return res.status(404).json({ error: 'no hay cartera registrada' });
  res.json({ ok: true, wallet: entry });
});

// ── Referidos: compartir la app y ganar estatus ─────────────────────────────
// Invitar NO da dinero ni tokens: solo suma estatus y posición en la tabla. El
// invitado firma con su clave para demostrar que acepta, y el relé comprueba
// que su Peer ID sale de esa clave (nadie puede apuntar a otro como invitado).

// Deriva el Peer ID a partir de una clave pública SPKI en base64. Es el mismo
// cálculo que hace la app: sha256(spki) en base58, con prefijo "wt1".
function peerIdDeSignPub(signPub) {
  try {
    const der = Buffer.from(signPub, 'base64');
    const digest = crypto.createHash('sha256').update(der).digest();
    return 'wt1' + referidos.base58(digest);
  } catch {
    return null;
  }
}

app.post('/api/referrals', (req, res) => {
  const body = req.body || {};
  const { invitado, padrino, signPub, signature } = body;

  if (!referidos.esPeerIdValido(invitado)) {
    return res.status(400).json({ error: 'Peer ID de invitado inválido' });
  }
  if (!referidos.esPeerIdValido(padrino)) {
    return res.status(400).json({ error: 'Peer ID de padrino inválido' });
  }
  if (invitado === padrino) {
    return res.status(400).json({ error: 'nadie puede invitarse a sí mismo' });
  }
  if (typeof signPub !== 'string' || typeof signature !== 'string' || !signature) {
    return res.status(400).json({ error: 'signPub y signature son obligatorios' });
  }

  // El Peer ID declarado tiene que salir de la clave pública: si no, cualquiera
  // podría registrar a otro como invitado.
  if (peerIdDeSignPub(signPub) !== invitado) {
    return res.status(400).json({ error: 'el Peer ID no corresponde a esa clave' });
  }

  const mensaje = referidos.mensajeInvitacion(invitado, padrino);
  let firmaOk = false;
  try {
    const key = crypto.createPublicKey({
      key: Buffer.from(signPub, 'base64'),
      format: 'der',
      type: 'spki',
    });
    firmaOk = crypto.verify(
      'sha256',
      Buffer.from(mensaje),
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64'),
    );
  } catch {
    firmaOk = false;
  }
  if (!firmaOk) return res.status(400).json({ error: 'firma ECDSA inválida' });

  // Un invitado solo puede tener un padrino, y solo una vez.
  const previo = referrals.get(invitado);
  if (previo) {
    return res.status(409).json({ error: 'ese Peer ID ya tiene padrino', padrino: previo.padrino });
  }

  const entry = { padrino, at: new Date().toISOString() };
  referrals.set(invitado, entry);
  metricas.inc('referrals_total');
  persistencia.programar(estadoParaGuardar);

  const count = invitadosDe(padrino).length;
  res.json({
    ok: true,
    padrino,
    invitados: count,
    estatus: referidos.estatusPorInvitados(count).id,
    puntos: referidos.puntosPorInvitados(count),
  });
});

app.get('/api/referrals/ranking', (req, res) => {
  const tabla = tablaInvitadores()
    .sort((a, b) => b.count - a.count || a.peerId.localeCompare(b.peerId))
    .slice(0, 50);
  res.json({
    count: tabla.length,
    ranking: tabla.map((e, i) => ({
      posicion: i + 1,
      peerId: e.peerId,
      invitados: e.count,
      estatus: referidos.estatusPorInvitados(e.count).id,
    })),
  });
});

app.get('/api/referrals/:peerId', (req, res) => {
  const peerId = req.params.peerId;
  if (!referidos.esPeerIdValido(peerId)) {
    return res.status(400).json({ error: 'Peer ID inválido' });
  }
  const count = invitadosDe(peerId).length;
  const estatus = referidos.estatusPorInvitados(count);
  res.json({
    ok: true,
    peerId,
    invitados: count,
    puntos: referidos.puntosPorInvitados(count),
    estatus: { id: estatus.id, nombre: estatus.nombre, emoji: estatus.emoji },
    posicion: referidos.posicionEnRanking(peerId, tablaInvitadores()),
    padrino: referrals.get(peerId)?.padrino || null,
  });
});

app.post('/api/mining/voucher', (req, res) => {
  if (!MINING_CONTRACT || !REPORT_SIGNER_KEY) {
    return res.status(503).json({ error: 'la minería on-chain no está configurada' });
  }

  const body = req.body || {};
  const { user, peerId } = body;
  if (!isAddress(user)) {
    return res.status(400).json({ error: 'dirección de wallet inválida' });
  }
  if (!validatePeerId(peerId)) {
    return res.status(400).json({ error: 'peerId inválido' });
  }

  // La cartera tiene que estar registrada por ese nodo; si no, cualquiera
  // podría cobrar en la suya las unidades que ha minado otro.
  const registered = wallets.get(peerId);
  if (!registered) {
    return res.status(409).json({ error: 'la cartera no está registrada para este nodo' });
  }
  if (registered.address.toLowerCase() !== user.toLowerCase()) {
    return res.status(403).json({ error: 'la cartera no pertenece a este nodo' });
  }

  const entry = miningEntry(peerId);
  const now = Math.floor(Date.now() / 1000);

  // Si el vale anterior sigue vigente se devuelve ese mismo: el nodo pudo no
  // llegar a enviar la transacción (sin gas, wallet cerrada) y no debe perder
  // lo medido. Al caducar, sus unidades vuelven a estar pendientes.
  const vigente = valePendiente.valeVigente(entry, now);
  if (vigente) {
    return res.json({ ...vigente, reutilizado: true, esperaSegundos: Number(vigente.deadline) - now });
  }
  valePendiente.liberarReservadas(entry);

  const waiting = entry.lastClaimAt + CLAIM_COOLDOWN_SECONDS - now;
  if (waiting > 0) {
    return res.status(429).json({
      error: `espera ${waiting} s antes de pedir otro vale`,
      retryAfter: waiting,
    });
  }

  // Las unidades salen de lo que ha medido el relé, nunca del cuerpo.
  let units = claimableUnits(peerId);
  let score = voucher.scoreOf(units);
  if (score === 0n) {
    return res.status(400).json({ error: 'no hay unidades nuevas que reclamar' });
  }

  // Recorte proporcional para no pasarse del tope por vale.
  const maxScore = MAX_REWARD_PER_CLAIM_WEI / voucher.REWARD_FACTOR;
  if (score > maxScore) {
    const scale = (n) => (n * maxScore) / score;
    units = {
      relay: scale(units.relay),
      store: 0n,
      uptime: scale(units.uptime),
      call: scale(units.call),
      reputation: 0n,
    };
    score = voucher.scoreOf(units);
  }

  const premioWei = voucher.rewardUnits(units);
  const falta = valePendiente.faltaParaMinimo(premioWei, MIN_CLAIM_WEI);
  if (falta > 0n) {
    return res.status(400).json({
      error: `mínimo de cobro: tienes ${voucher.formatReward(units)} WTK y el mínimo es ${ethers.formatEther(MIN_CLAIM_WEI)} WTK. Te faltan ${ethers.formatEther(falta)} WTK de actividad.`,
      minRewardWei: MIN_CLAIM_WEI.toString(),
      rewardWei: premioWei.toString(),
      faltaWei: falta.toString(),
      faltaFormatted: ethers.formatEther(falta),
      rewardFormatted: voucher.formatReward(units),
    });
  }

  const claimCount = entry.claimCount + 1;
  const reportHash = voucher.reportHashFor(
    peerId,
    `${claimCount}:${crypto.randomBytes(8).toString('hex')}`,
  );
  const deadline = now + VOUCHER_TTL_SECONDS;

  let signature;
  try {
    signature = voucher.signVoucher(REPORT_SIGNER_KEY, {
      chainId: CHAIN_ID,
      contract: MINING_CONTRACT,
      user: registered.address,
      reportHash,
      units,
      deadline,
    });
  } catch (err) {
    return res.status(500).json({ error: `no se pudo firmar: ${err.message}` });
  }

  // Reservamos las unidades antes de responder: dos peticiones seguidas no
  // pueden firmar dos veces el mismo trabajo.
  entry.claimed.relay += units.relay;
  entry.claimed.uptime += units.uptime;
  entry.claimed.call += units.call;
  entry.claimCount = claimCount;
  entry.lastClaimAt = now;
  metricas.inc('mining_claims_total');
  persistencia.programar(estadoParaGuardar);

  const vale = {
    ok: true,
    chainId: CHAIN_ID,
    contract: MINING_CONTRACT,
    user: registered.address,
    reportHash,
    units: unitsToJson(units),
    score: score.toString(),
    reward: voucher.rewardUnits(units).toString(),
    rewardFormatted: voucher.formatReward(units),
    deadline,
    signature,
  };
  entry.vale = vale;
  persistencia.programar(estadoParaGuardar);
  res.json(vale);
});

// Lo que el relé ha medido para un nodo, sin firmar nada.
app.get('/api/mining/status/:peerId', (req, res) => {
  const { peerId } = req.params;
  if (!validatePeerId(peerId)) {
    return res.status(400).json({ error: 'peerId inválido' });
  }
  const entry = mining.get(peerId);
  const measured = measuredUnits(peerId);
  const pending = claimableUnits(peerId);
  const now = Math.floor(Date.now() / 1000);
  res.json({
    peerId,
    units: unitsToJson(measured),
    claimable: unitsToJson(pending),
    score: voucher.scoreOf(pending).toString(),
    rewardFormatted: voucher.formatReward(pending),
    cooldownSeconds: entry ? Math.max(0, entry.lastClaimAt + CLAIM_COOLDOWN_SECONDS - now) : 0,
    wallet: wallets.get(peerId)?.address || null,
  });
});

app.get('/api/mining/:peerId', (req, res) => {
  const entry = ledger.get(req.params.peerId);
  if (!entry) return res.status(404).json({ error: 'sin reportes para ese nodo' });
  res.json(entry);
});

// Avisos push: con la app cerrada el único camino para que suene el teléfono.
app.get('/api/push/key', (req, res) => {
  res.json({ key: push.clavePublica(), efimeras: push.efimeras });
});

app.post('/api/push/subscribe', (req, res) => {
  const { peerId, subscription } = req.body || {};
  if (!validatePeerId(String(peerId || ''))) return res.status(400).json({ error: 'peerId inválido' });
  if (!push.suscribir(String(peerId), subscription)) {
    return res.status(400).json({ error: 'suscripción inválida' });
  }
  persistencia.programar(estadoParaGuardar);
  res.json({ ok: true, avisos: push.cuantas(String(peerId)) });
});

// Cuántos teléfonos tiene registrados este peer. La app lo usa para saber si
// de verdad puede sonar con la app cerrada, sin adivinar por el permiso.
app.get('/api/push/estado', (req, res) => {
  const peerId = String(req.query.peerId || '');
  if (!validatePeerId(peerId)) return res.status(400).json({ error: 'peerId inválido' });
  res.json({ avisos: push.cuantas(peerId), total: push.total() });
});

// Aviso de prueba a uno mismo: si el teléfono lo muestra con la app cerrada,
// el repique funciona de verdad. Si no, el problema está en el móvil y no en
// el relé.
app.post('/api/push/probar', async (req, res) => {
  const peerId = String((req.body && req.body.peerId) || '');
  if (!validatePeerId(peerId)) return res.status(400).json({ error: 'peerId inválido' });
  const avisos = push.cuantas(peerId);
  if (!avisos) return res.status(409).json({ error: 'sin_avisos', avisos: 0 });
  try {
    const entregados = await push.enviar(peerId, {
      tipo: 'prueba',
      nombre: (directorio.get(peerId) || {}).name || 'Whataka',
    });
    res.json({ ok: true, avisos, entregados });
  } catch (err) {
    res.status(500).json({ error: 'no_enviado', detalle: String((err && err.message) || err) });
  }
});

app.post('/api/push/unsubscribe', (req, res) => {
  const { peerId, endpoint } = req.body || {};
  push.desuscribir(String(peerId || ''), endpoint ? String(endpoint) : null);
  persistencia.programar(estadoParaGuardar);
  res.json({ ok: true });
});

// Copia de respaldo de la app, servida desde el propio relé. Sirve para los
// navegadores internos de las wallets (MetaMask, Brave), que a veces no abren
// github.io. Solo se exponen los ficheros del frontend, nunca el código del
// servidor ni node_modules.
const PUBLIC_FILES = new Set([
  '/', '/index.html', '/app.js', '/sw.js', '/manifest.webmanifest',
  '/deploy.html', '/contract-artifact.js', '/recuperar.html', '/manual.html',
  '/token.html', '/liquidez.html', '/tokenlist.json',
  '/desplegar-v2.html', '/contract-artifact-v2.js', '/liquidez-v2.html', '/transferir.html', '/vender.html',
  '/docs/ejemplo-pack-stickers.json',
]);
const PUBLIC_DIRS = ['/vendor/', '/icons/', '/lib/', '/assets/'];
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const p = req.path;
  if (!PUBLIC_FILES.has(p) && !PUBLIC_DIRS.some((d) => p.startsWith(d))) return next();
  express.static(__dirname, { index: 'index.html' })(req, res, next);
});

app.use((req, res) => res.status(404).json({ error: 'ruta no encontrada' }));

// ── Servidor HTTP + WebSocket ────────────────────────────────────────────────
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/relay', maxPayload: MAX_FRAME });

// La presencia llega a todos los sockets conectados, incluso a los que
// todavía no han enviado su "hello".
function broadcast(obj, exceptSocket) {
  const data = JSON.stringify(obj);
  for (const socket of wss.clients) {
    if (socket !== exceptSocket && socket.readyState === 1) socket.send(data);
  }
}

function sendPresence() {
  broadcast({ t: 'presence', peers: peerList() });
}

function dropPeer(socket) {
  const peer = peers.get(socket.peerId);
  if (!peer) return;
  peer.sockets.delete(socket);
  if (peer.sockets.size === 0) {
    peers.delete(socket.peerId);
    closeMiningSession(socket.peerId);
  }
  sendPresence();
}

wss.on('connection', (socket) => {
  metricas.inc('websocket_connections_total');
  socket.isAlive = true;
  socket.on('pong', () => { socket.isAlive = true; });

  socket.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    switch (msg.t) {
      case 'hello': {
        if (!validatePeerId(msg.id)) {
          rechazarIdentidad(socket, 'peerId inválido');
          return;
        }
        if (REQUIRE_IDENTITY) {
          if (typeof msg.signPub !== 'string' || !msg.signPub) {
            rechazarIdentidad(socket, 'falta signPub');
            return;
          }
          if (peerIdDeSignPub(msg.signPub) !== msg.id) {
            rechazarIdentidad(socket, 'el Peer ID no corresponde a signPub');
            return;
          }
          if (!validateAgreePub(msg.agreePub)) {
            rechazarIdentidad(socket, 'agreePub inválida');
            return;
          }
        }
        metricas.inc('hellos_total');
        socket.peerId = msg.id;
        const peer = peers.get(msg.id) || {
          id: msg.id,
          sockets: new Set(),
          connectedAt: new Date().toISOString(),
        };
        peer.name = typeof msg.name === 'string' ? msg.name.slice(0, 40) : peer.name;
        if (msg.photo === null) {
          peer.photo = undefined;
        } else {
          const photo = sanitizePhoto(msg.photo);
          if (photo !== undefined) peer.photo = photo;
        }
        peer.agreePub = typeof msg.agreePub === 'string' ? msg.agreePub : peer.agreePub;
        peer.signPub = typeof msg.signPub === 'string' ? msg.signPub : peer.signPub;
        peer.sockets.add(socket);
        peers.set(msg.id, peer);
        openMiningSession(msg.id);
        directorio.set(msg.id, {
          name: peer.name || '',
          agreePub: peer.agreePub || null,
          signPub: peer.signPub || null,
          at: Date.now(),
        });
        persistencia.programar(estadoParaGuardar);
        sendPresence();
        // Llamadas que entraron mientras la app estaba cerrada.
        for (const pendiente of push.tomarPendientes(msg.id)) {
          socket.send(JSON.stringify(pendiente));
        }
        // Mensajes guardados mientras el móvil estaba dormido.
        for (const sobre of buzon.pendientes(msg.id)) {
          socket.send(JSON.stringify({ t: 'msg', ...sobre }));
        }
        break;
      }
      case 'getkey': {
        // La clave pública se sirve aunque el contacto esté desconectado: si no,
        // no se le podría escribir precisamente cuando hace falta el buzón.
        const target = peers.get(msg.id);
        const guardada = directorio.get(String(msg.id || ''));
        const agreePub = (target && target.agreePub) || (guardada && guardada.agreePub) || null;
        socket.send(JSON.stringify({
          t: 'key',
          id: msg.id,
          agreePub,
          error: agreePub ? undefined : 'peer desconocido',
        }));
        break;
      }
      case 'msg': {
        if (!socket.peerId) return;
        const destino = String(msg.to || '');
        const id = typeof msg.id === 'string' && msg.id ? msg.id.slice(0, 64) : crypto.randomUUID();
        const sobre = {
          id,
          from: socket.peerId,
          iv: String(msg.iv || '').slice(0, 128),
          ct: String(msg.ct || '').slice(0, 400000),
        };
        const target = peers.get(destino);
        if (!target || !target.sockets.size) {
          // El móvil no está: se guarda y se avisa al dueño por push.
          const guardado = buzon.guardar(destino, sobre);
          metricas.inc(guardado ? 'messages_queued_total' : 'messages_undelivered_total');
          socket.send(JSON.stringify({ t: guardado ? 'queued' : 'undelivered', to: destino, id }));
          if (guardado) {
            const emisor = peers.get(socket.peerId) || {};
            push.avisar(destino, {
              tipo: 'mensaje',
              de: socket.peerId,
              nombre: emisor.name || '',
            }).catch(() => {});
          }
          return;
        }
        const envelope = JSON.stringify({ t: 'msg', ...sobre });
        for (const s of target.sockets) {
          if (s.readyState === 1) s.send(envelope);
        }
        miningEntry(socket.peerId).relay += 1n;
        metricas.inc('messages_relayed_total');
        break;
      }
      // Señalización de llamadas WebRTC. El relé NO ve el audio ni el vídeo
      // (van directos entre pares, cifrados con DTLS-SRTP); aquí solo se
      // reenvían los mensajes de negociación (offer/answer/ICE).
      case 'call': {
        if (!socket.peerId) return;
        const destino = String(msg.to || '');
        const kind = String(msg.kind || '').slice(0, 16);
        const callId = typeof msg.callId === 'string' ? msg.callId.slice(0, 64) : '';
        const frame = {
          t: 'call',
          from: socket.peerId,
          callId,
          kind,
          video: !!msg.video,
          payload: msg.payload && typeof msg.payload === 'object' ? msg.payload : null,
        };
        metricas.inc('calls_signaled_total');
        if (kind === 'offer') metricas.inc('calls_started_total');

        // El móvil confirma que tiene la llamada en pantalla: se deja de
        // repicar. Sin esta confirmación, una pestaña congelada no sonaría.
        if (kind === 'recibida') {
          cancelarEspera(callId);
          push.pararRepique(callId);
          break;
        }
        if (kind === 'answer' || kind === 'reject' || kind === 'busy' || kind === 'hangup') {
          cancelarEspera(callId);
          push.pararRepique(callId);
          // El que llama se cansó: la oferta guardada ya no debe sonar y el
          // cartel tiene que desaparecer del teléfono.
          if (kind === 'hangup' || kind === 'reject') {
            const habiaPendiente = push.hayPendiente(callId);
            push.olvidarLlamada(callId);
            if (habiaPendiente) push.enviar(destino, { tipo: 'colgado', callId }).catch(() => {});
          }
        }

        const target = peers.get(destino);
        const conectado = !!(target && target.sockets.size);

        if (kind !== 'offer') {
          if (conectado) {
            const texto = JSON.stringify(frame);
            for (const s of target.sockets) {
              if (s.readyState === 1) s.send(texto);
            }
            push.olvidarLlamada(callId);
            miningEntry(socket.peerId).call += 1n;
          } else if (kind === 'ice' && push.hayPendiente(callId)) {
            push.guardarCandidato(callId, msg.payload);
          }
          break;
        }

        const emisor = peers.get(socket.peerId) || {};
        const aviso = {
          tipo: 'llamada',
          de: socket.peerId,
          callId,
          video: !!msg.video,
          nombre: emisor.name || '',
        };

        if (conectado) {
          const texto = JSON.stringify(frame);
          for (const s of target.sockets) {
            if (s.readyState === 1) s.send(texto);
          }
          miningEntry(socket.peerId).call += 1n;
          // Conectado no siempre es estar despierto: una pestaña en segundo
          // plano puede no sonar. Si en 3 s no confirma, se repica igual.
          const espera = setTimeout(() => {
            esperasRepique.delete(callId);
            push.repicar(destino, aviso);
          }, 3000);
          if (espera.unref) espera.unref();
          esperasRepique.set(callId, espera);
          return;
        }

        // Nadie conectado: el teléfono está con la app cerrada. Se guarda la
        // oferta y se le repica hasta que conteste o se canse el que llama.
        push.guardarLlamada(callId, { to: destino, from: socket.peerId, frame });
        socket.send(JSON.stringify({ t: 'call', to: destino, kind: 'offline', callId }));
        push.enviar(destino, aviso).then((entregados) => {
          if (!entregados) {
            socket.send(JSON.stringify({ t: 'call', to: destino, kind: 'sin_aviso', callId }));
            return;
          }
          push.repicar(destino, aviso, { retraso: 4000 });
        }).catch(() => {});
        break;
      }
      case 'ping': {
        // Latido del cliente: mantiene viva la conexión a través de los NAT
        // móviles, que cortan los enlaces mudos en menos de un minuto.
        socket.send(JSON.stringify({ t: 'pong' }));
        break;
      }
      case 'ack': {
        if (!socket.peerId) return;
        const quitados = buzon.acusar(socket.peerId, msg.ids);
        metricas.inc('messages_acknowledged_total', quitados.length);
        for (const sobre of quitados) {
          const emisor = peers.get(sobre.from);
          if (!emisor) continue;
          const aviso = JSON.stringify({ t: 'delivered', to: sobre.from, from: socket.peerId, ids: [sobre.id] });
          for (const s of emisor.sockets) {
            if (s.readyState === 1) s.send(aviso);
          }
        }
        break;
      }
      default:
        break;
    }
  });

  socket.on('close', () => dropPeer(socket));
  socket.on('error', () => dropPeer(socket));
});

// Limpieza de conexiones muertas.
const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (socket.isAlive === false) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
}, 30000);
wss.on('close', () => clearInterval(heartbeat));

let guardadoPeriodico = null;

async function arrancar() {
  await cargarEstadoPersistido();
  persistencia.programar(estadoParaGuardar, 1000);
  guardadoPeriodico = setInterval(() => persistencia.programar(estadoParaGuardar), 5000);
  guardadoPeriodico.unref();
  server.listen(PORT, '0.0.0.0', () => {
    const guardado = persistencia.info();
    const donde = guardado.remota ? `con estado en ${guardado.tipoRemota}` : 'con estado solo en disco';
    console.log(`Whataka relay escuchando en http://0.0.0.0:${PORT} (${donde})`);
  });
}

arrancar().catch((err) => {
  console.error('No se pudo arrancar el relé:', err);
  process.exit(1);
});

async function shutdown() {
  try {
    await persistencia.volcar();
  } catch (err) {
    console.warn('No se pudo guardar al cerrar:', err.message);
  }
  clearInterval(heartbeat);
  clearInterval(guardadoPeriodico);
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
