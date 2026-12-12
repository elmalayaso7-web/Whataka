# Contrato v2: suministro fijo

La v1 (`0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130`) funciona, pero el dueño
puede subir `annualMintCap` y volver a acuñar, y `rescueTokens` puede mover el
fondo de minería. Mientras eso sea cierto, «suministro congelado» es una promesa
y no una garantía. La v2 quita esas dos puertas.

## Qué cambia

| | v1 | v2 |
|---|---|---|
| `mint` / `fundMiningPool` | existen (solo el dueño) | **no existen** |
| `annualMintCap` | modificable por el dueño | **no existe** |
| `autoMintTopUp` | acuña si el fondo no alcanza | **no existe**: si no alcanza, revierte |
| `rescueTokens` | puede mover el fondo | **no existe** |
| Suministro | 100 M y el dueño decide si sube | 10 M fijos en el constructor |
| Propiedad | un paso | dos pasos (`transferOwnership` + `acceptOwnership`) |
| Freno de emergencia | `setPaused`, `setReportSigner` | igual |

Lo único que puede cambiar `totalSupply` en la v2 es `burn`, y solo hacia abajo.

## Argumentos del constructor

| Argumento | Valor |
|---|---|
| `_reportSigner` | `0x2a7F39bDF3dAe21c240536C4d26c05De0087127a` |
| `_initialSupply` | `10000000000000000000000000` (10.000.000 con 18 decimales) |
| `_liquidityReserve` | `30000000000000000000000` (30.000, el 0,3 %, a la cartera del despliegue) |
| `_halvingInterval` | `315360000` (10 años) |
| `_rewardFactor` | `400000000000000` (0,0004 WTK por punto) |

## Desplegar desde MetaMask

1. Abre <https://remix.ethereum.org> y conecta MetaMask en Polygon (137).
2. Crea un archivo con el contenido de `contracts/WhaTakaTTCv2.sol`.
3. Pestaña *Solidity Compiler*: versión **0.8.38**, optimizer **activado**,
   **200** ejecuciones, EVM **paris**.
4. Pestaña *Deploy & Run*: entorno *Injected Provider - MetaMask*, contrato
   `WhaTakaTTCv2`, pega los cuatro argumentos y despliega.
5. Verifica el código en Polygonscan con esos mismos ajustes y los argumentos
   del constructor en formato ABI-encoded.

## Después del despliegue

- Actualizar `MINING_CONTRACT` en Render (variable de entorno) y reiniciar.
- Actualizar la dirección en `tokenlist.json`, `token.html`, `app.js`, `README.md`
  y `docs/`.
- Verificar el contrato antes de anunciarlo.

## Aviso importante

Un contrato nuevo es un token nuevo. Los 10.000.000 de la v2 son del fondo de
la v2; los saldos de los usuarios (incluidos los 10.000 WTK de la cartera del
dueño) se quedan en la v1. Para conservarlos haría falta un contrato de canje
1:1 con plazo, que es otro trabajo y otra decisión.

Por eso conviene desplegar la v2 **antes** de crear liquidez: si ya hay un par,
cambiarlo obliga a rehacer el LP y su bloqueo.
