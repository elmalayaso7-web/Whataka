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
  suministro: ethers.parseUnits('10000000', 18),
  halving: 315360000n,
  factor: 400000000000000n,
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

// Las comprobaciones duras deciden si el contrato sirve. Los avisos no
// bloquean: recién desplegado, el código todavía no está verificado.
const resultados = [];
const avisos = [];
const anotar = (nombre, ok, detalle) => resultados.push({ nombre, ok, detalle });
const avisar = (nombre, ok, detalle) => avisos.push({ nombre, ok, detalle });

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
  const [nombre, simbolo, decimales, suministro, fondo, duenio, firmante, pausado, halving, factor] =
    await Promise.all([
      token.name(), token.symbol(), token.decimals(), token.totalSupply(),
      token.balanceOf(DIRECCION), token.owner(), token.reportSigner(), token.paused(),
      token.halvingInterval(), token.rewardFactor(),
    ]);

  anotar('nombre', nombre === ESPERADO.nombre, nombre);
  anotar('símbolo', simbolo === ESPERADO.simbolo, simbolo);
  anotar('decimales', decimales === ESPERADO.decimales, String(decimales));
  anotar('suministro', suministro === ESPERADO.suministro, ethers.formatEther(suministro));
  const reserva = await token.balanceOf(duenio);
  // La reserva de liquidez puede estar en la cartera o dentro del par WTK/WPOL.
  const FACTORY = '0x5757371414417b8C6CAad45bAeF941aBc7d3Ab32';
  const WPOL = '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270';
  let enPar = 0n;
  try {
    const par = await new ethers.Contract(FACTORY,
      ['function getPair(address,address) view returns (address)'], proveedor)
      .getPair(DIRECCION, WPOL);
    if (par !== ethers.ZeroAddress) enPar = await token.balanceOf(par);
  } catch { /* sin acceso a la factoría: se comprueba solo cartera */ }
  anotar('fondo + cartera + par = suministro', fondo + reserva + enPar === suministro,
    `${ethers.formatEther(fondo)} + ${ethers.formatEther(reserva)} + ${ethers.formatEther(enPar)}`);
  anotar('dueño distinto de cero', duenio !== ethers.ZeroAddress, duenio);
  anotar('firmante correcto', firmante.toLowerCase() === ESPERADO.firmante.toLowerCase(), firmante);
  anotar('sin pausar', pausado === false, String(pausado));
  anotar('halving de 10 años', halving === ESPERADO.halving, String(halving));
  anotar('recompensa 0,0004 por punto', factor === ESPERADO.factor, ethers.formatEther(factor));

  const publicado = await abiPublicado();
  if (publicado.funciones) {
    const sobran = PROHIBIDAS.filter((f) => publicado.funciones.includes(f));
    anotar('ABI sin función de acuñación', sobran.length === 0,
      sobran.length ? `sobran: ${sobran.join(', ')}` : 'ninguna');
  }
  if (publicado.verificado !== null) {
    avisar('verificado en Polygonscan', publicado.verificado === true,
      publicado.verificado ? (publicado.compilador || '') : 'pendiente: verifica el código');
  }

  let fallos = 0;
  console.log(`\n${DIRECCION}\n`);
  for (const r of resultados) {
    if (!r.ok) fallos += 1;
    console.log(`${r.ok ? 'OK   ' : 'FALLO'}  ${r.nombre.padEnd(32)} ${r.detalle}`);
  }
  if (avisos.length) {
    console.log('');
    for (const a of avisos) {
      console.log(`${a.ok ? 'aviso ' : 'AVISO '}  ${a.nombre.padEnd(32)} ${a.detalle}`);
    }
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
