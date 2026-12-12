// Persistencia del estado del relé.
//
// Dos destinos:
//   1. Upstash Redis por REST, si están UPSTASH_REDIS_REST_URL y
//      UPSTASH_REDIS_REST_TOKEN. Es el único que sobrevive a un despliegue o a
//      que Render duerma el servicio: el disco del plan gratuito se borra.
//   2. Un archivo JSON local, como respaldo y para desarrollo.
// El archivo se escribe siempre (es barato y sirve de caché); el remoto solo si
// está configurado, y como mucho una vez cada STATE_REMOTE_MIN_MS para no
// agotar el plan gratuito de Upstash.
//
// El archivo no contiene mensajes en claro: los sobres del buzón siguen
// cifrados y no se guardan aquí.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const VERSION = 1;
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');
const ARCHIVO = path.join(DATA_DIR, 'relay-state.json');

const CLAVE_REMOTA = process.env.STATE_KEY || 'whataka:relay-state';
const REMOTO_MIN_MS = Number(process.env.STATE_REMOTE_MIN_MS || 30000);

function remotoConfig() {
  const url = String(process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url, token, clave: CLAVE_REMOTA };
}

// Segundo destino remoto: cualquier almacén compatible con S3 (Cloudflare R2,
// Backblaze B2, MinIO…). Se firma con SigV4 a mano para no añadir el SDK de AWS
// solo por leer y escribir un objeto.
function s3Config() {
  const env = process.env;
  const cuenta = String(env.R2_ACCOUNT_ID || '').trim();
  const endpoint = String(
    env.S3_ENDPOINT || (cuenta ? `https://${cuenta}.r2.cloudflarestorage.com` : ''),
  ).trim().replace(/\/+$/, '');
  const bucket = String(env.S3_BUCKET || env.R2_BUCKET || '').trim();
  const accessKey = String(env.S3_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID || '').trim();
  const secretKey = String(env.S3_SECRET_ACCESS_KEY || env.R2_SECRET_ACCESS_KEY || '').trim();
  if (!endpoint || !bucket || !accessKey || !secretKey) return null;
  const region = String(env.S3_REGION || '').trim()
    || (/r2\.cloudflarestorage\.com$/.test(new URL(endpoint).host) ? 'auto' : 'us-east-1');
  const key = String(env.S3_KEY || 'whataka/relay-state.json').trim().replace(/^\/+/, '');
  return { endpoint, bucket, accessKey, secretKey, region, key };
}

// Upstash primero (una escritura es un comando barato); si no, S3.
function destinoRemoto() {
  const upstash = remotoConfig();
  if (upstash) return { tipo: 'upstash', ...upstash };
  const s3 = s3Config();
  if (s3) return { tipo: 's3', ...s3 };
  return null;
}

function hayRemoto() {
  return Boolean(destinoRemoto());
}

const sha256Hex = (datos) => crypto.createHash('sha256').update(datos).digest('hex');
const hmac = (clave, datos) => crypto.createHmac('sha256', clave).update(datos).digest();

function rutaS3(cfg) {
  return `/${cfg.bucket}/${cfg.key.split('/').map(encodeURIComponent).join('/')}`;
}

// Firma SigV4 para un objeto: cubre host, fecha y el hash del cuerpo, que es lo
// que exigen R2 y S3 para un PUT/GET sencillo.
function firmarS3(cfg, metodo, cuerpo, ahora = new Date()) {
  const ruta = rutaS3(cfg);
  const fecha = ahora.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dia = fecha.slice(0, 8);
  const hashCuerpo = sha256Hex(cuerpo || '');
  const cabeceras = {
    host: new URL(cfg.endpoint).host,
    'x-amz-content-sha256': hashCuerpo,
    'x-amz-date': fecha,
  };
  const firmadas = Object.keys(cabeceras).sort();
  const canonico = [
    metodo,
    ruta,
    '',
    firmadas.map((k) => `${k}:${cabeceras[k]}\n`).join(''),
    firmadas.join(';'),
    hashCuerpo,
  ].join('\n');
  const ambito = `${dia}/${cfg.region}/s3/aws4_request`;
  const aFirmar = ['AWS4-HMAC-SHA256', fecha, ambito, sha256Hex(canonico)].join('\n');
  const claveFirma = hmac(hmac(hmac(hmac(`AWS4${cfg.secretKey}`, dia), cfg.region), 's3'), 'aws4_request');
  const firma = crypto.createHmac('sha256', claveFirma).update(aFirmar).digest('hex');
  return {
    url: cfg.endpoint + ruta,
    cabeceras: {
      ...cabeceras,
      Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${ambito}, `
        + `SignedHeaders=${firmadas.join(';')}, Signature=${firma}`,
    },
  };
}

async function leerS3(cfg) {
  const { url, cabeceras } = firmarS3(cfg, 'GET', '');
  const res = await fetch(url, { headers: cabeceras, signal: AbortSignal.timeout(8000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`S3 respondió ${res.status}`);
  return res.text();
}

async function escribirS3(cfg, texto) {
  const { url, cabeceras } = firmarS3(cfg, 'PUT', texto);
  const res = await fetch(url, {
    method: 'PUT',
    headers: { ...cabeceras, 'Content-Type': 'application/json' },
    body: texto,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`S3 respondió ${res.status}`);
  return true;
}

function envolver(estado) {
  return JSON.stringify({ version: VERSION, guardadoAt: new Date().toISOString(), estado });
}

function desenvolver(texto) {
  try {
    const datos = JSON.parse(texto);
    if (!datos || datos.version !== VERSION || !datos.estado) return null;
    return datos.estado;
  } catch {
    return null;
  }
}

async function comandoRemoto(comando) {
  const cfg = remotoConfig();
  if (!cfg) return null;
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(comando),
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
  });
  if (!res.ok) throw new Error(`Upstash respondió ${res.status}`);
  const datos = await res.json();
  if (datos && datos.error) throw new Error(String(datos.error));
  return datos ? datos.result : null;
}

let ultimoErrorRemoto = null;

async function cargarRemoto() {
  const destino = destinoRemoto();
  if (!destino) return null;
  try {
    const texto = destino.tipo === 'upstash'
      ? await comandoRemoto(['GET', CLAVE_REMOTA])
      : await leerS3(destino);
    if (!texto) return null;
    const estado = desenvolver(texto);
    if (!estado) {
      console.warn('El estado remoto no tiene el formato esperado; se ignora');
      return null;
    }
    return estado;
  } catch (err) {
    ultimoErrorRemoto = `lectura: ${err.message}`;
    console.warn('No se pudo leer el estado remoto:', err.message);
    return null;
  }
}

async function guardarRemoto(estado) {
  const destino = destinoRemoto();
  if (!destino) return false;
  try {
    const texto = envolver(estado);
    if (destino.tipo === 'upstash') {
      return (await comandoRemoto(['SET', CLAVE_REMOTA, texto])) === 'OK';
    }
    return await escribirS3(destino, texto);
  } catch (err) {
    ultimoErrorRemoto = `guardado: ${err.message}`;
    console.warn('No se pudo guardar el estado remoto:', err.message);
    return false;
  }
}

function cargar() {
  try {
    const data = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
    if (!data || data.version !== VERSION || !data.estado) return null;
    return data.estado;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn('No se pudo cargar el estado persistido:', err.message);
    }
    return null;
  }
}

function guardar(estado) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const temporal = `${ARCHIVO}.tmp`;
    fs.writeFileSync(temporal, envolver(estado), 'utf8');
    fs.renameSync(temporal, ARCHIVO);
    return true;
  } catch (err) {
    console.warn('No se pudo guardar el estado del relé:', err.message);
    return false;
  }
}

// El remoto manda: si responde, se copia al archivo para tener algo con qué
// arrancar cuando la red falle.
async function cargarInicial() {
  const remoto = await cargarRemoto();
  if (remoto) {
    guardar(remoto);
    return remoto;
  }
  return cargar();
}

let timer = null;
let obtenerEstado = null;
let remotoTimer = null;
let remotoPendiente = null;
let remotoUltimo = 0;

// El plan gratuito de Upstash da 10.000 comandos al día: escribir cada 5 s lo
// agotaría, así que el remoto se escribe como mucho cada REMOTO_MIN_MS y
// siempre con el estado más reciente.
function programarRemoto(estado) {
  if (!hayRemoto() || !estado) return;
  remotoPendiente = estado;
  if (remotoTimer) return;
  const espera = Math.max(0, REMOTO_MIN_MS - (Date.now() - remotoUltimo));
  remotoTimer = setTimeout(() => {
    remotoTimer = null;
    const enviar = remotoPendiente;
    remotoPendiente = null;
    remotoUltimo = Date.now();
    guardarRemoto(enviar).catch(() => {});
  }, espera);
  if (remotoTimer.unref) remotoTimer.unref();
}

function programar(fn, ms = 1500) {
  if (typeof fn === 'function') obtenerEstado = fn;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    if (obtenerEstado) {
      const estado = obtenerEstado();
      guardar(estado);
      programarRemoto(estado);
    }
  }, ms);
  if (timer.unref) timer.unref();
}

function guardarAhora() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!obtenerEstado) return false;
  const estado = obtenerEstado();
  guardar(estado);
  programarRemoto(estado);
  return true;
}

// Guardado de cierre: se espera al remoto, porque el proceso va a terminar y
// una escritura en vuelo se perdería.
async function volcar() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (remotoTimer) {
    clearTimeout(remotoTimer);
    remotoTimer = null;
  }
  if (!obtenerEstado) return false;
  const estado = obtenerEstado();
  guardar(estado);
  const pendiente = remotoPendiente;
  remotoPendiente = null;
  return guardarRemoto(pendiente || estado);
}

// Qué variables llegaron al proceso, sin enseñar ningún valor: sirve para saber
// cuál falta cuando el relé no encuentra el destino remoto.
function diagnostico() {
  const env = process.env;
  const hay = (valor) => Boolean(String(valor || '').trim());
  return {
    upstashUrl: hay(env.UPSTASH_REDIS_REST_URL),
    upstashToken: hay(env.UPSTASH_REDIS_REST_TOKEN),
    r2AccountId: hay(env.R2_ACCOUNT_ID),
    s3Endpoint: hay(env.S3_ENDPOINT),
    s3Bucket: hay(env.S3_BUCKET) || hay(env.R2_BUCKET),
    s3AccessKey: hay(env.S3_ACCESS_KEY_ID) || hay(env.R2_ACCESS_KEY_ID),
    s3SecretKey: hay(env.S3_SECRET_ACCESS_KEY) || hay(env.R2_SECRET_ACCESS_KEY),
  };
}

function info() {
  const destino = destinoRemoto();
  return {
    archivo: ARCHIVO,
    dir: DATA_DIR,
    existe: fs.existsSync(ARCHIVO),
    remota: Boolean(destino),
    tipoRemota: destino ? destino.tipo : null,
    ultimoErrorRemoto,
    claveRemota: destino && destino.tipo === 'upstash' ? CLAVE_REMOTA : null,
    config: diagnostico(),
  };
}

module.exports = {
  cargar,
  cargarInicial,
  cargarRemoto,
  guardar,
  guardarRemoto,
  programar,
  guardarAhora,
  volcar,
  info,
  hayRemoto,
  diagnostico,
  firmarS3,
  ARCHIVO,
  DATA_DIR,
  CLAVE_REMOTA,
};
