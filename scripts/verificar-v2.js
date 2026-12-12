'use strict';

/* Comprueba que un token desplegado con WhaTakaTTCv2 cumple lo prometido:
 * suministro fijo, todo en el fondo, sin función de acuñación y con el
 * firmante correcto. Se ejecuta justo después de desplegar y antes de
 * anunciar nada.
 *
 * Uso:
 *   node scripts/verificar-v2.js 0x<dirección>
 *
 * Si ETHERSCAN_API_KEY está en el entorno, además comprueba que el contrato
 * está verificado en Polygonscan y que el ABI publicado no tiene `mint`.
 */

const { ethers } = require('ethers');

const DIRECCION = process.argv[2];
const RPC = process.env.RPC_URL || 'https://polygon-bor-rpc.publicnode.com';
const ESPERADO = {
  nombre: 'whataka coin',
  simbolo: 'wtk',
  decimales: 18n,
  suministro: ethers.parseUnits('100000000', 18),
  firmante: '0x2a7F39bDF3dAe21c240536C4d26c05De0087127a',
};

const PROHIBIDAS = ['mint', 'fundMiningPool', 'setAnnualMintCap', 'setMinter',
  'setAutoMintTopUp', 'rescueTokens'];

if (!DIRECCION || !ethers.isAddress(DIRECCION)) {
  console.error('Uso: node scripts/verificar-v2.js 0x<dirección>');
  process.exit(2);
}

const abi = [
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function owner() view returns (address)',
  'function reportSigner() view returns (address)',
  'function paused() view returns (bool)',
  'function maxRewardPerReport() view returns (uint256)',
  'function halvingInterval() view returns (uint256)',
  'function rewardFactor() view returns (uint256)',
];

const resultados = [];
const anotar = (nombre, ok, detalle) => resultados.push({ nombre, ok, detalle });

async function abiPublicado() {
  const clave = process.env.ETHERSCAN_API_KEY;
  if (!clave) return { estado: 'sin clave', funciones: null, verificado: null };
  const url = `https://api.etherscan.io/v2/api?chainid=137&module=contract&action=getsourcecode`
    + `&address=${DIRECCION}&apikey=${clave}`;
  const respuesta = await fetch(url).then((r) => r.json());
  const fila = (respuesta.result || [{}])[0] || {};
  const verificado = Boolean((fila.SourceCode || '').trim());
  let funciones = null;
  if (verificado && fila.ABI) {
    try {
      funciones = JSON.parse(fila.ABI).filter((f) => f.type === 'function').map((f) => f.name);
    } catch { /* ABI ilegible */ }
  }
  return { estado: 'consultado', funciones, verificado, compilador: fila.CompilerVersion };
}

(async () => {
  const proveedor = new ethers.JsonRpcProvider(RPC);
  const codigo = await proveedor.getCode(DIRECCION);
  if (codigo === '0x') {
    console.error('No hay contrato en esa dirección.');
    process.exit(1);
  }

  const token = new ethers.Contract(DIRECCION, abi, proveedor);
  const [nombre, simbolo, decimales, suministro, fondo, duenio, firmante, pausado] =
    await Promise.all([
      token.name(), token.symbol(), token.decimals(), token.totalSupply(),
      token.balanceOf(DIRECCION), token.owner(), token.reportSigner(), token.paused(),
    ]);

  anotar('nombre', nombre === ESPERADO.nombre, nombre);
  anotar('símbolo', simbolo === ESPERADO.simbolo, simbolo);
  anotar('decimales', decimales === ESPERADO.decimales, String(decimales));
  anotar('suministro', suministro === ESPERADO.suministro, ethers.formatEther(suministro));
  anotar('todo el suministro en el fondo', fondo === suministro, ethers.formatEther(fondo));
  anotar('dueño distinto de cero', duenio !== ethers.ZeroAddress, duenio);
  anotar('firmante correcto', firmante.toLowerCase() === ESPERADO.firmante.toLowerCase(), firmante);
  anotar('sin pausar', pausado === false, String(pausado));

  const publicado = await abiPublicado();
  if (publicado.funciones) {
    const sobran = PROHIBIDAS.filter((f) => publicado.funciones.includes(f));
    anotar('ABI sin función de acuñación', sobran.length === 0,
      sobran.length ? `sobran: ${sobran.join(', ')}` : 'ninguna');
  } else {
    anotar('ABI publicado', false, 'no se pudo leer (falta ETHERSCAN_API_KEY o sin verificar)');
  }
  if (publicado.verificado !== null) {
    anotar('verificado en Polygonscan', publicado.verificado === true, publicado.compilador || '');
  }

  let fallos = 0;
  console.log(`\n${DIRECCION}\n`);
  for (const r of resultados) {
    if (!r.ok) fallos += 1;
    console.log(`${r.ok ? 'OK   ' : 'FALLO'}  ${r.nombre.padEnd(32)} ${r.detalle}`);
  }
  console.log(`\n${resultados.length - fallos} de ${resultados.length} comprobaciones en verde.`);
  if (fallos > 0) {
    console.log('No anuncies ni actualices la app hasta resolver los FALLO.');
    process.exit(1);
  }
})().catch((error) => {
  console.error('Error comprobando el contrato:', error.message);
  process.exit(1);
});
