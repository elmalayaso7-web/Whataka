'use strict';

/* Publica el código fuente del token en el explorador (PolygonScan) para que
 * cualquiera pueda leerlo y comprobar la oferta y el oráculo sin fiarse de
 * nadie. Los argumentos del constructor se sacan de la transacción que lo
 * desplegó, así que sirve para cualquier despliegue sin tocar el script.
 *
 * Uso:
 *   ETHERSCAN_API_KEY=... node scripts/verificar-etherscan.js <dirección> <tx>
 */

const fs = require('node:fs');
const path = require('node:path');
const { ethers } = require('ethers');

const DIRECCION = process.argv[2];
const TX = process.argv[3];
const CLAVE = process.env.ETHERSCAN_API_KEY;
const CADENA = Number(process.env.CHAIN_ID || 137);
const RPC = process.env.RPC_URL || 'https://polygon-bor-rpc.publicnode.com';
const API = `https://api.etherscan.io/v2/api?chainid=${CADENA}`;
const COMPILADOR = 'v0.8.38+commit.1835d247';
const FUENTE = path.join(__dirname, '..', 'contracts', 'WhaTakaTTC.sol');

if (!DIRECCION || !/^0x[0-9a-fA-F]{40}$/.test(DIRECCION) || !TX) {
  console.error('Uso: ETHERSCAN_API_KEY=... node scripts/verificar-etherscan.js <dirección> <tx>');
  process.exit(1);
}
if (!CLAVE) {
  console.error('Falta ETHERSCAN_API_KEY (se saca gratis en etherscan.io/apidashboard).');
  process.exit(1);
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const artefacto = require('../contracts/artifacts/WhaTakaTTC.json');
  const proveedor = new ethers.JsonRpcProvider(RPC, CADENA, { staticNetwork: true });

  const tx = await proveedor.getTransaction(TX);
  if (!tx) throw new Error(`no existe la transacción ${TX} en la cadena ${CADENA}`);
  if (!tx.data.toLowerCase().startsWith(artefacto.bytecode.toLowerCase())) {
    throw new Error('la transacción no desplegó este artefacto: compila antes con npm run compile');
  }
  const argumentos = tx.data.slice(artefacto.bytecode.length);
  console.log(`argumentos del constructor: ${argumentos.length / 2} bytes`);

  const cuerpo = new URLSearchParams({
    module: 'contract',
    action: 'verifysourcecode',
    apikey: CLAVE,
    contractaddress: DIRECCION,
    sourceCode: JSON.stringify({
      language: 'Solidity',
      sources: { 'WhaTakaTTC.sol': { content: fs.readFileSync(FUENTE, 'utf8') } },
      settings: {
        optimizer: { enabled: true, runs: 200 },
        evmVersion: 'paris',
        outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
      },
    }),
    codeformat: 'solidity-standard-json-input',
    contractname: 'WhaTakaTTC.sol:WhaTakaTTC',
    compilerversion: COMPILADOR,
    constructorArguements: argumentos.replace(/^0x/, ''),
  });

  const envio = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: cuerpo,
  }).then((r) => r.json());
  if (envio.status !== '1') throw new Error(`el explorador rechazó el envío: ${envio.result || envio.message}`);

  for (let intento = 0; intento < 60; intento++) {
    await esperar(10000);
    const estado = await fetch(`${API}&module=contract&action=checkverifystatus&guid=${envio.result}&apikey=${CLAVE}`)
      .then((r) => r.json());
    const texto = estado.result || estado.message;
    console.log(`${intento + 1}: ${texto}`);
    if (texto !== 'Pending in queue') {
      process.exitCode = texto.startsWith('Pass') ? 0 : 1;
      return;
    }
  }
  console.log('Sigue en cola. Vuelve a mirar con: action=checkverifystatus&guid=' + envio.result);
})();
