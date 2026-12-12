'use strict';

/* Lanzamiento de WTK en Polygon real, en un solo comando.
 *
 * Hace, en orden:
 *   1) Muestra el precio del gas AHORA y el coste estimado del lanzamiento.
 *   2) Despliega WhaTakaTTC (el token WTK).
 *   3) Despliega WhaTakaMiningRewards (el que paga las recompensas).
 *   4) Congela la oferta (autoMintTopUp=false, annualMintCap=0, paused=false).
 *   5) Imprime las variables exactas para Render.
 *
 * Uso (simular, NO gasta nada):
 *   DRY_RUN=1 DEPLOYER_KEY=0x... node scripts/lanzar.js
 *
 * Uso (lanzar de verdad en Polygon mainnet):
 *   DEPLOYER_KEY="0x<clave que paga el gas>" \
 *   REPORT_SIGNER_ADDRESS="0x<direccion del oraculo>" \
 *   node scripts/lanzar.js
 *
 * Variables:
 *   DEPLOYER_KEY           (obligatoria) clave privada que paga el gas y queda dueña.
 *   REPORT_SIGNER_ADDRESS  dirección del oráculo. Si no se da, se usa la del
 *                          despliegador (menos seguro: el dueño firmaría los vales).
 *   OWNER_FINAL            si se da, al terminar el dueño del contrato pasa a esa
 *                          dirección (útil cuando el gas lo paga una wallet
 *                          desechable y el dueño debe ser la cuenta real).
 *   RPC_URL                por defecto el RPC público de Polygon mainnet.
 *   DRY_RUN=1              solo estima el gas; no envía ninguna transacción.
 *   INITIAL_SUPPLY, HALVING_SECONDS, REWARD_FACTOR, ANNUAL_MINT_CAP  ver deploy.js.
 *
 * Requiere haber compilado:  npm run compile
 */

const fs = require('node:fs');
const path = require('node:path');
const { ethers } = require('ethers');

const ARTIFACTS = path.join(__dirname, '..', 'contracts', 'artifacts');
const DEFAULT_RPC = 'https://polygon-bor-rpc.publicnode.com';

// Umbrales de aviso, en dólares, para que el usuario vea si el gas se dispara.
const AVISO_USD = 0.5;   // avisa si el lanzamiento supera esto
const MAXIMO_USD = 5;    // aborta si supera esto (salvo FORZAR=1)

function artifact(name) {
  const file = path.join(ARTIFACTS, `${name}.json`);
  if (!fs.existsSync(file)) {
    console.error(`No existe ${file}. Ejecuta antes: npm run compile`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function precioPol() {
  try {
    const r = await fetch('https://api.coinbase.com/v2/prices/POL-USD/spot');
    const j = await r.json();
    return Number(j.data.amount);
  } catch {
    return null;
  }
}

async function main() {
  const DRY_RUN = process.env.DRY_RUN === '1';
  const FORZAR = process.env.FORZAR === '1';
  const rpcUrl = process.env.RPC_URL || DEFAULT_RPC;
  const key = (process.env.DEPLOYER_KEY || '').trim();
  if (!key) {
    console.error('Falta DEPLOYER_KEY (la clave privada que paga el gas).');
    process.exit(1);
  }

  const provider = new ethers.JsonRpcProvider(rpcUrl, undefined, { staticNetwork: true });
  const net = await provider.getNetwork();
  const wallet = new ethers.Wallet(key, provider);

  // Comprobamos el checksum EIP-55 del firmante antes de gastar gas: una letra
  // cambiada de mayúscula/minúscula dejaría los vales firmados sin efecto.
  let signerAddress = (process.env.REPORT_SIGNER_ADDRESS || wallet.address).trim();
  try {
    signerAddress = ethers.getAddress(signerAddress);
  } catch {
    console.error(`REPORT_SIGNER_ADDRESS no es una dirección válida (checksum EIP-55): ${signerAddress}`);
    process.exit(1);
  }

  let ownerFinal = (process.env.OWNER_FINAL || '').trim();
  if (ownerFinal) {
    try {
      ownerFinal = ethers.getAddress(ownerFinal);
    } catch {
      console.error(`OWNER_FINAL no es una dirección válida: ${ownerFinal}`);
      process.exit(1);
    }
  }

  const ttcArt = artifact('WhaTakaTTC');

  // Parámetros del token (los mismos que la guía de lanzamiento).
  const initialSupply = ethers.parseUnits(process.env.INITIAL_SUPPLY || '100000000', 18);
  const halvingSeconds = BigInt(process.env.HALVING_SECONDS || '31536000');
  const rewardFactor = ethers.parseUnits(process.env.REWARD_FACTOR || '0.001', 18);
  const annualMintCap = ethers.parseUnits(process.env.ANNUAL_MINT_CAP || '100000000', 18);

  console.log('════════════════════════════════════════════════════════════');
  console.log('  Lanzamiento de Whataka WTK');
  console.log('════════════════════════════════════════════════════════════');
  console.log('Red          :', net.chainId.toString(), net.chainId === 137n ? '(Polygon mainnet)' : '');
  console.log('RPC          :', rpcUrl);
  console.log('Desplegador  :', wallet.address);
  console.log('Firmante     :', signerAddress);
  console.log('Modo         :', DRY_RUN ? 'SIMULACIÓN (no gasta)' : 'REAL');

  const balance = await provider.getBalance(wallet.address);
  console.log('Saldo gas    :', ethers.formatEther(balance), net.chainId === 137n ? 'POL' : 'nativo');

  // ── 1) Precio del gas y coste estimado ───────────────────────────────
  const fee = await provider.getFeeData();
  const gasPrice = fee.maxFeePerGas || fee.gasPrice || 0n;
  const gwei = Number(gasPrice) / 1e9;
  const pol = await precioPol();

  const ttcFactory = new ethers.ContractFactory(ttcArt.abi, ttcArt.bytecode);
  const ttcTx = await ttcFactory.getDeployTransaction(
    signerAddress, initialSupply, halvingSeconds, rewardFactor, annualMintCap,
  );

  // gasLimit de respaldo si estimateGas falla (p. ej. el nodo rechaza la simulación).
  const fallback = (data) => 32000n + BigInt((data.length - 2) / 2) * 250n;
  const est = async (data) => {
    try {
      return await provider.estimateGas({ from: wallet.address, data });
    } catch {
      return fallback(data);
    }
  };
  const gasTtc = await est(ttcTx.data);
  const gasConfig = 3n * 120000n; // 3 llamadas onlyOwner
  const gasTotal = gasTtc + gasConfig;

  const polTotal = Number(ethers.formatEther(gasTotal * gasPrice));
  const usdTotal = pol ? polTotal * pol : null;

  console.log('\n── Precio del gas AHORA ──');
  console.log(`  gasPrice        : ${gwei.toFixed(2)} gwei`);
  console.log(`  POL             : ${pol ? '$' + pol.toFixed(4) : '(precio no disponible)'}`);
  console.log('\n── Coste estimado del lanzamiento ──');
  console.log(`  desplegar WTK   : ${gasTtc.toString()} gas`);
  console.log(`  congelar oferta : ${gasConfig.toString()} gas`);
  console.log(`  TOTAL           : ${gasTotal.toString()} gas`);
  console.log(`  → ${polTotal.toFixed(4)} ${net.chainId === 137n ? 'POL' : 'nativo'}${usdTotal !== null ? '  ≈ $' + usdTotal.toFixed(4) : ''}`);

  if (net.chainId === 137n && usdTotal !== null) {
    if (usdTotal > MAXIMO_USD && !FORZAR) {
      console.error(`\nEl gas se ha disparado (> $${MAXIMO_USD}). Espera un momento de gas bajo o usa FORZAR=1.`);
      process.exit(1);
    }
    if (usdTotal > AVISO_USD) console.log(`\n⚠  El gas está alto hoy ($${usdTotal.toFixed(2)}). Si esperas, suele bajar a menos de $0.05.`);
  }

  if (balance < gasTotal * gasPrice) {
    console.error(`\nSaldo insuficiente: necesitas ~${polTotal.toFixed(4)} ${net.chainId === 137n ? 'POL' : 'nativo'} y tienes ${ethers.formatEther(balance)}.`);
    console.error('Fondea la wallet y reintenta.');
    process.exit(1);
  }

  if (DRY_RUN) {
    console.log('\nDRY_RUN: no se envió nada. Todo listo para lanzar.');
    return;
  }

  // ── 2) Desplegar el token WTK ────────────────────────────────────────
  // WhaTakaTTC es autocontenido: es el ERC-20 Y el pagador de recompensas
  // (expone claimMiningReward). No hace falta un segundo contrato.
  console.log('\n[1/2] Desplegando el token WTK…');
  const ttc = new ethers.ContractFactory(ttcArt.abi, ttcArt.bytecode, wallet);
  const token = await ttc.deploy(signerAddress, initialSupply, halvingSeconds, rewardFactor, annualMintCap);
  const tokenTx = token.deploymentTransaction();
  console.log('      tx:', tokenTx.hash);
  await tokenTx.wait();
  const tokenAddress = await token.getAddress();
  console.log('      ✅ WTK en', tokenAddress);

  // ── 3) Congelar la oferta (configuración "valiosa") ──────────────────
  console.log('\n[2/2] Congelando la oferta (autoMintTopUp=false, annualMintCap=0)…');
  const abi = [
    'function setAutoMintTopUp(bool)',
    'function setAnnualMintCap(uint256)',
    'function setPaused(bool)',
    'function autoMintTopUp() view returns (bool)',
    'function annualMintCap() view returns (uint256)',
    'function paused() view returns (bool)',
    'function totalSupply() view returns (uint256)',
  ];
  const t = new ethers.Contract(tokenAddress, abi, wallet);
  let nonce = await provider.getTransactionCount(wallet.address, 'pending');
  for (const [name, fn] of [
    ['setAutoMintTopUp(false)', () => t.setAutoMintTopUp(false)],
    ['setAnnualMintCap(0)', () => t.setAnnualMintCap(0n)],
    ['setPaused(false)', () => t.setPaused(false)],
  ]) {
    const tx = await fn({ nonce, gasPrice, gasLimit: 120000n });
    console.log(`      ${name}: ${tx.hash}`);
    await tx.wait();
    nonce++;
  }
  console.log('      ✅ Oferta congelada; nadie (ni tú) puede acuñar más.');

  if (ownerFinal) {
    console.log(`\n[3/3] Pasando la propiedad del contrato a ${ownerFinal}…`);
    const c = new ethers.Contract(tokenAddress, ['function transferOwnership(address)', 'function owner() view returns (address)'], wallet);
    const tx = await c.transferOwnership(ownerFinal, { gasLimit: 120000n });
    await tx.wait();
    console.log('      ✅ Dueño ahora:', await c.owner());
  }

  // ── 5) Resumen y variables para Render ───────────────────────────────
  const record = {
    chainId: Number(net.chainId),
    token: tokenAddress,
    reportSigner: signerAddress,
    owner: ownerFinal || wallet.address,
    totalSupply: ethers.formatUnits(await t.totalSupply(), 18),
    deployedAt: new Date().toISOString(),
  };
  console.log('\n════════════════════════════════════════════════════════════');
  console.log('  ✅ LANZADO');
  console.log('════════════════════════════════════════════════════════════');
  console.log(JSON.stringify(record, null, 2));
  console.log('\nConfigura esto en Render (whataka-relay → Environment):');
  console.log(`   CHAIN_ID=${record.chainId}`);
  console.log(`   MINING_CONTRACT=${tokenAddress}`);
  console.log('   REPORT_SIGNER_KEY=<clave privada de la dirección firmante>');
  console.log('\nSiguiente: abrir el pool WTK/USDC en quickswap.exchange (ver docs/PLAN-LANZAMIENTO.md).');

  const outFile = path.join(__dirname, '..', 'deploy-mainnet.json');
  fs.writeFileSync(outFile, JSON.stringify(record, null, 2));
  console.log('\nGuardado en', outFile);
}

main().catch((err) => {
  console.error('\nFallo el lanzamiento:', err.shortMessage || err.message);
  process.exit(1);
});
