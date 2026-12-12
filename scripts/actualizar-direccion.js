'use strict';

/* Cambia la dirección del token en todos los archivos que la mencionan, para
 * que un relanzamiento no deje rastros del contrato viejo.
 *
 * Uso:
 *   node scripts/actualizar-direccion.js 0x<nueva> 0x<vieja>
 *   node scripts/actualizar-direccion.js --simular 0x<nueva> 0x<vieja>
 *
 * No toca docs/RELANZAMIENTO.md ni docs/CONTRATO-V2.md: ahí la dirección vieja
 * aparece a propósito, como historia.
 */

const fs = require('node:fs');
const path = require('node:path');
const { ethers } = require('ethers');

const argumentos = process.argv.slice(2).filter((a) => a !== '--simular');
const simular = process.argv.includes('--simular');
const [nueva, vieja] = argumentos;

if (!nueva || !vieja || !ethers.isAddress(nueva) || !ethers.isAddress(vieja)) {
  console.error('Uso: node scripts/actualizar-direccion.js [--simular] 0x<nueva> 0x<vieja>');
  process.exit(2);
}
if (nueva.toLowerCase() === vieja.toLowerCase()) {
  console.error('La dirección nueva y la vieja son la misma.');
  process.exit(2);
}

const RAIZ = path.join(__dirname, '..');
const EXCLUIDOS = new Set(['docs/RELANZAMIENTO.md', 'docs/CONTRATO-V2.md', 'docs/PUBLICAR-TOKEN.md']);
const EXTENSIONES = new Set(['.js', '.json', '.html', '.md', '.example', '.yaml', '.yml']);
const IGNORAR = new Set(['node_modules', '.git', 'artifacts', 'coverage']);

function archivos(dir, acc = []) {
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORAR.has(entrada.name)) continue;
    const completo = path.join(dir, entrada.name);
    if (entrada.isDirectory()) archivos(completo, acc);
    else if (EXTENSIONES.has(path.extname(entrada.name)) || entrada.name.startsWith('.env')) {
      acc.push(completo);
    }
  }
  return acc;
}

const patron = new RegExp(vieja.slice(2), 'gi');
let tocados = 0;
let cambios = 0;

for (const completo of archivos(RAIZ)) {
  const relativo = path.relative(RAIZ, completo);
  if (EXCLUIDOS.has(relativo)) continue;

  const original = fs.readFileSync(completo, 'utf8');
  const coincidencias = original.match(patron);
  if (!coincidencias) continue;

  const actualizado = original.replace(patron, nueva.slice(2));
  console.log(`${simular ? 'cambiaría' : 'cambiado'}  ${relativo}  (${coincidencias.length})`);
  tocados += 1;
  cambios += coincidencias.length;
  if (!simular) fs.writeFileSync(completo, actualizado);
}

console.log(`\n${tocados} archivos, ${cambios} sustituciones${simular ? ' (simulación)' : ''}.`);
if (cambios > 0) {
  console.log('\nDespués:');
  console.log('  1. npm test');
  console.log('  2. MINING_CONTRACT en Render = ' + nueva);
  console.log('  3. curl -s https://whataka.vip/api/mining/config');
  console.log('  4. node scripts/verificar-v2.js ' + nueva);
}
