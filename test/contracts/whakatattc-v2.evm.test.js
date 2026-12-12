'use strict';

/* Pruebas del contrato WhaTakaTTCv2 sobre una EVM real (ganache).
 *
 * La v2 existe para una cosa: que el suministro no se pueda inflar. Estas
 * pruebas demuestran esa propiedad en el bytecode, no en un comentario:
 * no hay función que acuñe, el fondo no se puede rescatar y un reclamo que no
 * cabe en el fondo revierte sin crear WTK.
 *
 * Se salta sola si no está ganache instalado o faltan los artefactos:
 *   npm run compile && node --test test/contracts/whakatattc-v2.evm.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ARTIFACTS = path.join(__dirname, '..', '..', 'contracts', 'artifacts');
const voucher = require('../../lib/voucher');

let ganache;
let ethers;
try {
  ganache = require('ganache');
  ethers = require('ethers');
} catch {
  ganache = null;
}

const artPath = path.join(ARTIFACTS, 'WhaTakaTTCv2.json');
const ready = Boolean(ganache && ethers && fs.existsSync(artPath));

const SIGNER_PK = '0x' + '11'.repeat(32);
const CHAIN_ID = 1337;
const EVM_PORT = 18547;
const SUPPLY = ethers?.parseUnits('100000000', 18);

const UNITS = { relay: 10n, store: 2n, uptime: 30n, call: 1n, reputation: 5n };

async function expectRevert(contract, match, fn, ...args) {
  try {
    await contract[fn].staticCall(...args);
  } catch (e) {
    const msg = (e.shortMessage || e.message || '').toString().toLowerCase();
    if (match && !msg.includes(match.toLowerCase())) {
      throw new Error(`revirtió con mensaje inesperado: ${msg}`);
    }
    return;
  }
  throw new Error(`se esperaba una reversión en ${fn} y no ocurrió`);
}

function vale(userAddr, contractAddr, nonce, deadline) {
  const reportHash = voucher.reportHashFor('wt1peer', nonce);
  const sig = voucher.signVoucher(SIGNER_PK, {
    chainId: CHAIN_ID, contract: contractAddr, user: userAddr, reportHash, units: UNITS, deadline,
  });
  return { reportHash, sig };
}

const args = ({ reportHash, sig }, deadline) => [
  reportHash, UNITS.relay, UNITS.store, UNITS.uptime, UNITS.call, UNITS.reputation, deadline, sig,
];

test('WhaTakaTTCv2: suministro fijo y sin función de acuñación', { skip: !ready && 'ganache/artefactos no disponibles' }, async () => {
  const art = JSON.parse(fs.readFileSync(artPath, 'utf8'));
  const server = ganache.server({ chain: { chainId: CHAIN_ID }, logging: { quiet: true }, wallet: { totalAccounts: 5 } });
  await server.listen(EVM_PORT);
  try {
    const provider = new ethers.JsonRpcProvider('http://127.0.0.1:' + EVM_PORT);
    const owner = await provider.getSigner(0);
    const user = await provider.getSigner(1);
    const userAddr = await user.getAddress();
    const signerAddr = voucher.signerAddress(SIGNER_PK);

    const c = await new ethers.ContractFactory(art.abi, art.bytecode, owner)
      .deploy(signerAddr, SUPPLY, 0, 0, 0);
    await c.waitForDeployment();
    const addr = await c.getAddress();

    // 1. Todo el suministro nace en el constructor y va al fondo.
    assert.equal(await c.totalSupply(), SUPPLY);
    assert.equal(await c.balanceOf(addr), SUPPLY);
    assert.equal(await c.rewardPool(), SUPPLY);

    // 1b. Con reserva de liquidez: esa parte nace en la cartera del despliegue
    //     y el resto en el fondo. El suministro total no cambia.
    const RESERVA = ethers.parseUnits('200000', 18);
    const duenio = await owner.getAddress();
    const conReserva = await new ethers.ContractFactory(art.abi, art.bytecode, owner)
      .deploy(signerAddr, SUPPLY, RESERVA, 0, 0);
    await conReserva.waitForDeployment();
    const addrReserva = await conReserva.getAddress();
    assert.equal(await conReserva.totalSupply(), SUPPLY);
    assert.equal(await conReserva.balanceOf(duenio), RESERVA, 'la reserva va al despliegue');
    assert.equal(await conReserva.balanceOf(addrReserva), SUPPLY - RESERVA);
    assert.equal(await conReserva.rewardPool(), SUPPLY - RESERVA);

    // 1c. La reserva no puede comerse el fondo entero. Ganache no devuelve el
    //     motivo en estimateGas, así que basta con que la transacción revierta.
    await assert.rejects(
      new ethers.ContractFactory(art.abi, art.bytecode, owner)
        .deploy(signerAddr, SUPPLY, SUPPLY, 0, 0),
    );

    // 2. No existe ninguna función que acuñe ni que toque el fondo.
    const nombres = art.abi.filter((f) => f.type === 'function').map((f) => f.name);
    for (const prohibida of ['mint', 'fundMiningPool', 'setAnnualMintCap', 'setMinter',
      'setAutoMintTopUp', 'rescueTokens', 'annualMintCap', 'autoMintTopUp', 'minters']) {
      assert.ok(!nombres.includes(prohibida), `no debe existir ${prohibida}`);
    }

    // 3. Un vale válido paga sin cambiar el suministro: el WTK sale del fondo.
    const deadline = Math.floor(Date.now() / 1000) + 600;
    const v1 = vale(userAddr, addr, 'a1', deadline);
    const esperado = voucher.rewardUnits(UNITS);
    await (await c.connect(user).claimMiningReward(...args(v1, deadline))).wait();
    assert.equal(await c.balanceOf(userAddr), esperado);
    assert.equal(await c.totalSupply(), SUPPLY, 'el suministro no cambia al pagar');
    assert.equal(await c.rewardPool(), SUPPLY - esperado);
    assert.equal(await c.processedReports(v1.reportHash), true);

    // 4. El mismo vale no se cobra dos veces.
    await expectRevert(c.connect(user), 'ya procesado', 'claimMiningReward', ...args(v1, deadline));

    // 5. Firma de una clave que no es el oráculo.
    const impostor = new ethers.Wallet('0x' + '22'.repeat(32));
    const h = voucher.reportHashFor('wt1peer', 'a2');
    const mala = await impostor.signMessage(ethers.getBytes(voucher.voucherDigest({
      chainId: CHAIN_ID, contract: addr, user: userAddr, reportHash: h, units: UNITS, deadline,
    })));
    await expectRevert(c.connect(user), 'oraculo', 'claimMiningReward',
      h, UNITS.relay, UNITS.store, UNITS.uptime, UNITS.call, UNITS.reputation, deadline, mala);

    // 6. Vale caducado.
    const pasado = Math.floor(Date.now() / 1000) - 10;
    const v2 = vale(userAddr, addr, 'a3', pasado);
    await expectRevert(c.connect(user), 'expirado', 'claimMiningReward', ...args(v2, pasado));

    // 7. Pausa: el dueño frena los cobros y los reanuda.
    await (await c.connect(owner).setPaused(true)).wait();
    const v3 = vale(userAddr, addr, 'a4', deadline);
    await expectRevert(c.connect(user), 'pausado', 'claimMiningReward', ...args(v3, deadline));
    await (await c.connect(owner).setPaused(false)).wait();
    await (await c.connect(user).claimMiningReward(...args(v3, deadline))).wait();

    // 8. Propiedad en dos pasos: no cambia hasta que el nuevo dueño acepta.
    const nuevo = await provider.getSigner(2);
    const nuevoAddr = await nuevo.getAddress();
    await (await c.connect(owner).transferOwnership(nuevoAddr)).wait();
    assert.equal(await c.owner(), await owner.getAddress(), 'el dueño sigue siendo el anterior');
    await expectRevert(c.connect(user), 'propuesto', 'acceptOwnership');
    await (await c.connect(nuevo).acceptOwnership()).wait();
    assert.equal(await c.owner(), nuevoAddr);
    await expectRevert(c.connect(owner), 'No autorizado', 'setPaused', true);

    // 9. Quemar reduce el suministro: es la única dirección en la que se mueve.
    const antes = await c.totalSupply();
    const saldo = await c.balanceOf(userAddr);
    await (await c.connect(user).burn(saldo)).wait();
    assert.equal(await c.totalSupply(), antes - saldo);
    assert.equal(await c.balanceOf(userAddr), 0n);
  } finally {
    await server.close();
  }
});

test('WhaTakaTTCv2: si el fondo no alcanza, revierte sin crear WTK', { skip: !ready && 'ganache/artefactos no disponibles' }, async () => {
  const art = JSON.parse(fs.readFileSync(artPath, 'utf8'));
  const server = ganache.server({ chain: { chainId: CHAIN_ID }, logging: { quiet: true }, wallet: { totalAccounts: 3 } });
  await server.listen(EVM_PORT + 1);
  try {
    const provider = new ethers.JsonRpcProvider('http://127.0.0.1:' + (EVM_PORT + 1));
    const owner = await provider.getSigner(0);
    const user = await provider.getSigner(1);
    const userAddr = await user.getAddress();

    // Fondo ridículo: 1 wei. Un vale normal pide mucho más.
    const c = await new ethers.ContractFactory(art.abi, art.bytecode, owner)
      .deploy(voucher.signerAddress(SIGNER_PK), 1n, 0, 0, 0);
    await c.waitForDeployment();
    const addr = await c.getAddress();

    const deadline = Math.floor(Date.now() / 1000) + 600;
    const v = vale(userAddr, addr, 'b1', deadline);
    await expectRevert(c.connect(user), 'Fondo de mineria insuficiente', 'claimMiningReward', ...args(v, deadline));

    assert.equal(await c.totalSupply(), 1n, 'no se acuña nada para cubrir el pago');
    assert.equal(await c.balanceOf(userAddr), 0n);
  } finally {
    await server.close();
  }
});
