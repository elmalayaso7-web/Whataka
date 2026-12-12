'use strict';

/* Después de desplegar el v2, en un solo paso: comprueba el contrato en la
 * cadena, cambia la dirección en todos los archivos del repositorio y actualiza
 * el relé en Render. Si una comprobación falla, no toca nada.
 *
 * Uso:
 *   node scripts/tras-desplegar.js 0x<nueva> [--simular]
 *
 * Para el paso de Render hacen falta dos variables:
 *   RENDER_API_KEY=rnd_...  RENDER_SERVICE_ID=srv-...
 * Sin ellas, el script cambia los archivos y avisa de que Render quedó pendiente.
 */

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { ethers } = require('ethers');

const RAIZ = path.join(__dirname, '..');

function direccionActual() {
  const lista = JSON.parse(fs.readFileSync(path.join(RAIZ, 'tokenlist.json'), 'utf8'));
  const token = (lista.tokens || []).find((t) => String(t.symbol).toLowerCase() === 'wtk');
  return token ? token.address : null;
}

// Conserva todas las variables y cambia solo MINING_CONTRACT.
function construirEnv(actuales, nueva) {
  const env = actuales.map((e) => {
    const v = e.envVar || e;
    return { key: v.key, value: v.value };
  });
  const i = env.findIndex((e) => e.key === 'MINING_CONTRACT');
  const resto = env.filter((e) => e.key !== 'MINING_CONTRACT');
  const entrada = { key: 'MINING_CONTRACT', value: nueva };
  if (i === -1) resto.push(entrada);
  else resto.splice(i, 0, entrada);
  return resto;
}

async function actualizarRender(nueva) {
  const clave = process.env.RENDER_API_KEY;
  const servicio = process.env.RENDER_SERVICE_ID;
  if (!clave || !servicio) return 'sin configurar (faltan RENDER_API_KEY y RENDER_SERVICE_ID)';

  const base = `https://api.render.com/v1/services/${servicio}/env-vars`;
  const cabeceras = { Authorization: `Bearer ${clave}`, Accept: 'application/json' };
  const actuales = await fetch(`${base}?limit=50`, { headers: cabeceras }).then((r) => {
    if (!r.ok) throw new Error(`Render no dejó leer las variables (${r.status})`);
    return r.json();
  });
  const respuesta = await fetch(base, {
    method: 'PUT',
    headers: { ...cabeceras, 'Content-Type': 'application/json' },
    body: JSON.stringify(construirEnv(actuales, nueva)),
  });
  if (!respuesta.ok) throw new Error(`Render rechazó el cambio (${respuesta.status})`);
  return 'MINING_CONTRACT actualizado';
}

async function main() {
  const argumentos = process.argv.slice(2).filter((a) => a !== '--simular');
  const simular = process.argv.includes('--simular');
  const nueva = argumentos[0];

  if (!nueva || !ethers.isAddress(nueva)) {
    console.error('Uso: node scripts/tras-desplegar.js 0x<nueva> [--simular]');
    process.exit(2);
  }

  const vieja = direccionActual();
  if (!vieja) {
    console.error('No encuentro la dirección actual en tokenlist.json.');
    process.exit(2);
  }
  if (vieja.toLowerCase() === nueva.toLowerCase()) {
    console.error('La dirección nueva ya está puesta: no hay nada que cambiar.');
    process.exit(2);
  }

  console.log(`\nContrato viejo: ${vieja}\nContrato nuevo: ${nueva}\n`);

  console.log('1. Comprobando el contrato nuevo en la cadena…');
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verificar-v2.js'), nueva], { stdio: 'inherit' });
  } catch {
    console.error('\nEl contrato no pasa las comprobaciones. No se cambia nada.');
    process.exit(1);
  }

  console.log('\n2. Cambiando la dirección en el repositorio…');
  const pasos = [path.join(__dirname, 'actualizar-direccion.js')];
  if (simular) pasos.push('--simular');
  pasos.push(nueva, vieja);
  execFileSync(process.execPath, pasos, { stdio: 'inherit' });

  if (simular) {
    console.log('\nSimulación: no se cambió nada de verdad.');
    return;
  }

  console.log('\n3. Actualizando el relé en Render…');
  try {
    console.log('   ' + (await actualizarRender(nueva)));
  } catch (error) {
    console.error(`   Falló: ${error.message}`);
    console.error('   Los archivos ya están cambiados; actualiza MINING_CONTRACT a mano en el panel.');
  }

  console.log(`
Listo. Falta lo que no se puede automatizar:
  1. Verifica el código en https://polygonscan.com/verifyContract?a=${nueva}
  2. Comprueba que el relé responde:  /api/mining/config debe decir configured:true
  3. Añade el token a MetaMask desde /token.html
  4. Confirma que nadie tiene el contrato viejo en la lista de contactos`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Error:', error.message);
    process.exit(1);
  });
}

module.exports = { construirEnv };
