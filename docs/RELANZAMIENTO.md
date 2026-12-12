# Relanzamiento del token: de cero, sin acuñación

El token actual (`0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130`) se queda como
histórico: sirvió para probar. Este documento es el lanzamiento bueno.

## Decisiones cerradas

| Dato | Valor |
|---|---|
| Contrato | `WhaTakaTTCv2` (`contracts/WhaTakaTTCv2.sol`) |
| Nombre | `whataka coin` |
| Símbolo | `wtk` |
| Decimales | 18 |
| Suministro | 10.000.000, todo al fondo de minería en el constructor |
| Acuñación posterior | **ninguna**: no hay `mint`, ni tope anual, ni rescate del fondo |
| Halving | cada 10 años |
| Recompensa | 0,0004 WTK por punto |
| Firmante de vales | `0x2a7F39bDF3dAe21c240536C4d26c05De0087127a` (el que ya usa el servidor) |
| Dueño | la cartera que despliega (la de MetaMask con POL) |

## Coste real

El despliegue de la v1 costó **2.286.210 de gas**. Con el gas a 280 gwei son
**0,64 POL**; con el gas tranquilo (30 gwei) son **0,07 POL**. La v2 es más
pequeña (7.516 bytes frente a 9.213), así que sale algo menos.

| Operación | Gas | Coste a 280 gwei |
|---|---|---|
| Despliegue | ~2,0 M | ~0,56 POL |
| Verificar en Polygonscan | 0 | gratis |
| Un cobro de prueba | ~90 k | ~0,025 POL |

Con 3 $ hay de sobra para desplegar, verificar y hacer varias pruebas. **No hay
para liquidez**: un par mínimo decente son decenas de dólares, y sin liquidez el
triángulo amarillo no se va. Eso es otra fase y otro dinero.

## Antes de desplegar: comprobar el gas

```bash
node -e "const{ethers}=require('ethers');new ethers.JsonRpcProvider('https://polygon-bor-rpc.publicnode.com').getFeeData().then(f=>console.log(Number(ethers.formatUnits(f.gasPrice,'gwei')).toFixed(0),'gwei'))"
```

Si está por encima de 100 gwei, espera: Polygon baja a 30 con frecuencia y el
despliegue pasa de 0,6 POL a 0,07.

## Paso a paso

### 1. Desplegar

En Remix (<https://remix.ethereum.org>), con MetaMask en Polygon (137):

- Archivo: el contenido de `contracts/WhaTakaTTCv2.sol`.
- Compilador: **0.8.38**, optimizer **activado**, **200** ejecuciones,
  EVM **paris**.
- *Deploy & Run* → *Injected Provider - MetaMask* → contrato `WhaTakaTTCv2`.
- Argumentos:

| Argumento | Valor |
|---|---|
| `_reportSigner` | `0x2a7F39bDF3dAe21c240536C4d26c05De0087127a` |
| `_initialSupply` | `10000000000000000000000000` (10.000.000) |
| `_liquidityReserve` | `30000000000000000000000` (30.000 para liquidez) |
| `_halvingInterval` | `315360000` (10 años) |
| `_rewardFactor` | `400000000000000` (0,0004) |

Apunta la dirección que devuelve Remix. Es la definitiva.

### 2. Comprobar el contrato antes de anunciarlo

```bash
node scripts/verificar-v2.js 0x<la-nueva>
```

Tiene que salir todo en OK. Si algo falla, no sigas: mira qué es antes de tocar
el resto.

### 3. Verificar el código en Polygonscan

*Contract* → *Verify and Publish* → *Solidity (Single file)*, compilador 0.8.38,
optimizer 200, `paris`, y los argumentos del constructor en formato ABI-encoded
(los genera Remix en el panel de despliegue).

Sin esto, el contrato no tiene ficha y el triángulo sigue.

### 4. Actualizar el repositorio

```bash
node scripts/actualizar-direccion.js 0x<nueva> 0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130
```

Cambia la dirección en `tokenlist.json`, `token.html`, `README.md`, `docs/` y
`.env.example`, y avisa de lo que ha tocado. Después:

```bash
npm test
```

### 5. Actualizar Render

En el servicio del relé, variable `MINING_CONTRACT` = la nueva dirección.
Reiniciar y comprobar:

```bash
curl -s https://whataka.vip/api/mining/config
```

`contract` tiene que ser la nueva y `configured` tiene que ser `true`.

### 6. Probar un cobro de verdad

Con la app abierta, conectar la cartera, minar un poco, reclamar. En el
explorador: el vale se paga, el saldo sube y `totalSupply` **no cambia**.

### 7. Marcar el token viejo como histórico

En `tokenlist.json` solo va el nuevo. En `docs/` y en `token.html`, una nota:
el `0xE366…B130` fue la versión de pruebas.

## Por qué 10 millones y halving cada 10 años

La emisión no depende del reloj, sino de la actividad: cada vale paga
`puntos × factor`. Por eso la duración del fondo depende de cuántos puntos
genere la red. Con el supuesto de 1.200 millones de puntos al año (lo que
generó la v1 en sus primeros días), la simulación da esto:

| Año | WTK por punto | Emitido ese año | Acumulado | Queda en el fondo |
|---|---|---|---|---|
| 1 | 0,0004 | 480.000 | 480.000 | 9.520.000 |
| 10 | 0,0004 | 480.000 | 4.800.000 | 5.200.000 |
| 20 | 0,0002 | 240.000 | 7.200.000 | 2.800.000 |
| 40 | 0,00005 | 60.000 | 9.000.000 | 1.000.000 |
| 70 | 0,00000625 | 7.500 | 9.525.000 | 475.000 |

A los 70 años se ha repartido el **95,3 %**. La cola sigue existiendo, pero es
polvo: en el año 70 se pagan 7.500 WTK en total. Eso es lo que significa
«70 años de minería» con halving: el fondo no se agota, se apaga.

Para rehacer la cuenta con otros números:

```bash
node scripts/simular-emision.js --suministro 10000000 --halving 10 --factor 0.0004 --puntos 1200000000
```

**Aviso honesto:** reducir el suministro de 100 a 10 millones no crea valor. Es
un cambio de unidad: si el fondo vale lo mismo en dólares, cada token vale diez
veces más y hay diez veces menos. Lo que sube el precio es la demanda y la
liquidez, no el número del suministro.

**Ajuste necesario en el servidor:** con 0,0004 WTK por punto, 1 WTK son 2.500
puntos. El mínimo de cobro (`MIN_CLAIM_WEI`, hoy 1 WTK) debería bajar a 0,1 WTK
para que nadie tenga que minar una semana para cobrar.

## Después de desplegar, un solo comando

```bash
npm run tras-desplegar -- 0x<dirección-nueva>
```

Hace tres cosas y se para si la primera falla:

1. Comprueba el contrato en la cadena con `verificar-v2.js` (nombre, símbolo,
   decimales, 10.000.000 de suministro, todo en el fondo, firmante, halving,
   factor y ausencia de `mint`). Si algo no cuadra, no toca nada.
2. Cambia la dirección en todos los archivos del repositorio
   (`actualizar-direccion.js`), incluidos `tokenlist.json` y `token.html`.
3. Actualiza `MINING_CONTRACT` en Render, conservando el resto de variables.
   Necesita `RENDER_API_KEY` y `RENDER_SERVICE_ID` en el entorno.

Con `--simular` enseña qué cambiaría sin escribir nada.

## Checklist: no falta nada

- [ ] `verificar-v2.js` en verde (suministro, fondo, dueño, firmante, sin `mint`)
- [ ] Contrato verificado en Polygonscan
- [ ] `tokenlist.json` con la dirección nueva y `npm test` en verde
- [ ] `MINING_CONTRACT` actualizado en Render y `/api/mining/config` lo confirma
- [ ] Un cobro real pagado y `totalSupply` intacto
- [ ] El token viejo marcado como histórico
- [ ] Anotada la dirección nueva y la clave del dueño en un sitio seguro

## Lo que este lanzamiento no resuelve

- **El triángulo amarillo.** Sin liquidez ni listados, MetaMask seguirá marcando
  el token. No es un fallo del contrato.
- **La liquidez.** Requiere dinero real y un par; es la siguiente fase.
- **La confianza del dueño.** La v2 no puede acuñar ni tocar el fondo, pero el
  dueño todavía puede pausar y cambiar el firmante. Eso es el freno de
  emergencia, no un poder sobre el suministro.
