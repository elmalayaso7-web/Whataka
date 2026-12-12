# Validación del token WTK (Polygon, 12/12/2026)

Todo lo de aquí se leyó de la cadena o de los endpoints públicos, sin fiarse de
la documentación. Al final están los comandos para repetirlo.

## 1. Datos on-chain

| Dato | Valor | Cómo se comprobó |
|---|---|---|
| Contrato | `0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130` | `getCode` → 8.507 bytes |
| Nombre / símbolo / decimales | `whataka coin` / `wtk` / 18 | `name()`, `symbol()`, `decimals()` |
| Suministro | 100.000.000 WTK | `totalSupply()` |
| Fondo en el contrato | 99.989.997,841 WTK | `rewardPool()` = `balanceOf(contrato)` |
| Dueño | `0xb8AE095350e8B141204b4bD61894be08EFed54fc` | `owner()` |
| Firmante de vales | `0x2a7F39bDF3dAe21c240536C4d26c05De0087127a` | `reportSigner()` |
| Pausado | no | `paused()` |
| Emisión futura | **imposible** | `annualMintCap = 0`, `autoMintTopUp = false` |
| Halving | anual, época 0 | `halvingInterval = 31.536.000 s`, `currentEpoch() = 0` |
| Precio por punto | 0,001 WTK | `rewardFactor = 1e15` |
| Fuente | **verificado en Polygonscan** | el explorador devuelve el standard-json con `WhaTakaTTC.sol` |

Enlaces:

- Token: <https://polygonscan.com/token/0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130>
- Dueño: <https://polygonscan.com/address/0xb8AE095350e8B141204b4bD61894be08EFed54fc>
- Firmante: <https://polygonscan.com/address/0x2a7F39bDF3dAe21c240536C4d26c05De0087127a>

Reparto del suministro: 99.989.997,841 en el fondo, 10.000 en la cartera del
dueño y 2,159 cobrados por mineros. Nada más fuera del contrato.

## 2. La minería paga de verdad

El contrato no se fía de las unidades que manda el usuario: exige un vale firmado
por `reportSigner`. Para comprobar que esa firma funciona en producción no hace
falta simular nada, porque **ya ha pagado 7 veces**:

| Bloque | Destino | WTK |
|---|---|---|
| 98761134 | `0x34edfe22…862a` | 0,335 |
| 98763243 | `0x43dc32dd…bee23` | 0,386 |
| 98764018 | `0x34edfe22…862a` | 0,352 |
| 98790196 | `0x34edfe22…862a` | 0,357 |
| 98801578 | `0x34edfe22…862a` | 0,359 |
| 98877302 | `0x34edfe22…862a` | 0,370 |

Son transferencias del propio contrato, así que el `ecrecover` del vale aceptó la
clave del oráculo. La única condición que queda es que la clave de Render siga
siendo la misma: si se rota, hay que llamar a `setReportSigner` o los cobros
nuevos fallarán.

## 3. El relé publica lo mismo que la cadena

`GET https://whataka.vip/api/mining/config`

```json
{"configured":true,"chainId":137,"contract":"0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130",
 "weights":{"relay":5,"store":8,"uptime":1,"call":10,"reputation":3},
 "rewardFactor":"1000000000000000","maxRewardPerClaim":"5000000000000000000",
 "minClaimWei":"50000000000000000","cooldownSeconds":600}
```

- `chainId` y `contract` coinciden con la cadena.
- `tokenlist.json` (servido en `/tokenlist.json`) coincide en dirección, nombre,
  símbolo y decimales.
- Los pesos coinciden con los del contrato (`relayWeight`… `reputationWeight`).
- `minClaimFormatted = 0.05`: en producción el mínimo de cobro es 0,05 WTK
  (el código usa 1 WTK por defecto; se cambia con `MIN_CLAIM_WEI`).

## 4. Lo que todavía no hay

- **Liquidez**: QuickSwap devuelve la dirección cero para WTK/WMATIC, WTK/USDC y
  WTK/USDT. Sin par no hay precio, y un token sin precio no se puede valorar.
- **Prueba de servicio**: el vale certifica que *el relé* dijo unas unidades, pero
  esas unidades las reporta el nodo del propio usuario (`relay`, `uptime`,
  `call`). Nadie comprueba que el nodo haya reenviado o alojado nada. Es el punto
  "prueba de servicio" del plan y sigue pendiente.
- **Verificación en Sourcify**: no hay match; solo está verificado en Polygonscan.

## 5. Repetirlo

```bash
# Estado del token y del oráculo (solo lectura)
node scripts/verificar-contrato.js 0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130
node scripts/validar-token.cjs

# Endpoints del relé
curl -s https://whataka.vip/api/mining/config
curl -s https://whataka.vip/api/donations/config
curl -s https://whataka.vip/tokenlist.json
```

## 6. Añadirlo a MetaMask

- Red: Polygon (chainId 137, gas en POL) — <https://chainlist.org/chain/137>
- Dirección: `0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130`
- Símbolo: `WTK`
- Decimales: 18

En el móvil, abrir <https://whataka.vip>, ir a la pestaña **Minería** y conectar
MetaMask desde ahí; la app pide el cambio de red ella sola. Para que el saldo se
vea en la cartera hay que importar el token a mano (o usar el botón «Add token to
MetaMask» de Polygonscan): la app todavía no llama a `wallet_watchAsset`.
