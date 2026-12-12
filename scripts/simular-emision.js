'use strict';

/* Simula cuánto WTK sale del fondo cada año y cuándo se agota.
 *
 * La emisión no depende del tiempo, sino de la actividad: cada vale paga
 * `puntos × factor`. El halving parte el factor cada `aniosHalving` años.
 * Por eso la duración del fondo depende de cuántos puntos genere la red.
 *
 * Uso:
 *   node scripts/simular-emision.js
 *   node scripts/simular-emision.js --suministro 10000000 --halving 10 --factor 0.0004 --puntos 1200000000
 */

const args = process.argv.slice(2);
const opcion = (nombre, porDefecto) => {
  const i = args.indexOf('--' + nombre);
  return i === -1 ? porDefecto : Number(args[i + 1]);
};

const SUMINISTRO = opcion('suministro', 10_000_000);
const ANIOS_HALVING = opcion('halving', 10);
const FACTOR = opcion('factor', 0.0004);
const PUNTOS_POR_ANIO = opcion('puntos', 1_200_000_000);
const HORIZONTE = opcion('anios', 70);

let fondo = SUMINISTRO;
let acumulado = 0;
const filas = [];

for (let anio = 1; anio <= HORIZONTE; anio += 1) {
  const epoca = Math.floor((anio - 1) / ANIOS_HALVING);
  const factor = FACTOR / 2 ** epoca;
  const querria = PUNTOS_POR_ANIO * factor;
  const pagado = Math.min(querria, fondo);
  fondo -= pagado;
  acumulado += pagado;
  filas.push({ anio, epoca, factor, querria, pagado, fondo, acumulado });
}

const formato = (n, d = 2) => n.toLocaleString('es', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const porAnio = new Map(filas.map((f) => [f.anio, f]));

console.log(`\nSuministro ${formato(SUMINISTRO)} WTK · halving cada ${ANIOS_HALVING} años`
  + ` · factor ${FACTOR} WTK/punto · ${formato(PUNTOS_POR_ANIO / 1e9, 1)} mil M puntos/año\n`);
console.log('Año   Época   WTK/punto        Emitido ese año     Acumulado      Queda en el fondo');
console.log('─'.repeat(88));

for (const anio of [1, 5, 10, 11, 20, 30, 40, 50, 60, 70]) {
  const f = porAnio.get(anio);
  if (!f) continue;
  console.log(
    String(f.anio).padStart(3) + '   '
    + String(f.epoca).padStart(4) + '   '
    + f.factor.toExponential(2).padEnd(14) + '  '
    + formato(f.pagado).padStart(16) + '  '
    + formato(f.acumulado).padStart(14) + '  '
    + formato(f.fondo).padStart(16),
  );
}

const anioAgotado = filas.find((f) => f.fondo < SUMINISTRO * 0.001);
console.log('\nResumen');
console.log(`  Distribuido en ${HORIZONTE} años: ${formato(acumulado)} WTK (${formato(acumulado / SUMINISTRO * 100, 1)} % del suministro)`);
console.log(`  Queda en el fondo: ${formato(fondo)} WTK`);
console.log(`  Último año con emisión apreciable (>0,1 % del suministro): ${anioAgotado ? anioAgotado.anio : 'más de ' + HORIZONTE}`);
console.log(`  Recompensa por 1.000 puntos en el año 1: ${formato(1000 * FACTOR, 4)} WTK`);
console.log(`  Recompensa por 1.000 puntos en el año ${HORIZONTE}: ${formato(1000 * filas[filas.length - 1].factor, 6)} WTK`);
