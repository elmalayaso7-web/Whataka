# Notas para quien trabaje en este repositorio

PWA de mensajería P2P (estilo chat) con llamadas WebRTC, minería WTK y
avisos push. Se sirve desde un único servicio de Node (`server.js`), que hace de
relé y de servidor de estáticos. Todo el texto que ve el usuario va **en
español**; la marca se escribe **Whataka**.

## Qué archivos son la fuente de verdad

En la raíz hay copias y prototipos de subidas manuales: `code*.html`,
`app_a7ca26*.js`, `app.js_integrado.js`, `index.html_integrado.html`,
`manual_04c3aa*.html`, `manual.html_actualizado.html`, `agents_ebf4c0*.md`,
`server_6d2502*.js`, `sw_230222*.js`, `recuperar_b7f031*.html`,
`deploy_feb183*.html`, `readme_94e53d*.md`, `whataka_design_system_*.md`,
`package_243362*.json`, `package_lock_e91d3d*.json`, `contract_artifact_060724*.js`.

Ninguno se sirve ni se referencia, y varios llevan todavía la dirección de Amoy y
el firmante viejo. **No son fuente de verdad**: lo que se despliega es
`index.html`, `app.js`, `sw.js`, `manual.html`, `server.js` y lo que hay en
`lib/`, `scripts/`, `contracts/`, `assets/` y `vendor/`.

## Comandos

```bash
npm test                  # más de 200 pruebas, sin navegador
node server.js            # PORT=10099 para pruebas locales
node test/repro-llamada.mjs        # e2e real con Playwright (necesita el relé en 10099)
node test/repro-efectos.mjs        # e2e de la vista propia y los fondos
```

Los `test/repro-*.mjs` abren dos navegadores con cámara falsa, llaman de uno a
otro y comprueban lo que llega al otro lado leyendo píxeles del vídeo. Sirven
para no dar por bueno "a mí me funciona".

## Versión

Un solo número, en tres sitios: las URL `?v=` de `index.html`, `CACHE` de
`sw.js` y `WHATAKA_BUILD` de `app.js`. `test/version.test.js` falla si uno se
queda atrás, que es la causa clásica de "desplegué y sigo viendo lo viejo". Al
tocar cualquier estático, sube los tres. La versión se ve en Ajustes → ABOUT,
que es lo que se le pregunta al usuario para saber qué copia tiene.

## Despliegue

Producción es `https://whataka.vip`, servida por Render desde `main` de
`github.com/whataka777/Whataka` (servicio `whataka-relay`,
`srv-dbrneam7bikc73b2iu2g`). El push es todo lo que hace falta: el despliegue lo
lanza `.github/workflows/deploy-render.yml`, porque el webhook de Render hacia el
repositorio nunca llegó. Ese flujo usa el secreto `RENDER_API_KEY`; si se rota la
clave de Render hay que actualizarlo o los envíos se quedan sin publicar con un
401 silencioso (así estuvo producción congelada en la versión 50 durante días).

El token de la app de OpenHands (`ghu_…`) es de **solo lectura**: `git push` da
403. Para publicar hace falta un PAT con *Contents: Read and write*.

`.github/workflows/keep-alive.yml` saluda al relé cada cinco minutos: el plan
gratuito de Render duerme la instancia a los ~15 minutos sin tráfico y entonces
la app tarda medio minuto en abrir y las llamadas en curso se cortan.

Variables de entorno que importan en Render:

- `VAPID_SEED` — sin ella el relé inventa claves nuevas al arrancar y **todas
  las suscripciones push dejan de valer** en cada despliegue. Con ella,
  `/api/push/key` responde `efimeras: false`.
- `CANONICAL_HOST` — el dominio único (`whataka.vip`); sin él se acaba con dos
  identidades porque `localStorage` es por origen.
- `DATA_DIR` — carpeta del archivo de estado. En Docker, `/data`; en Render con
  disco, `/var/data`. Sin ella se usa `./data`.
- `REQUIRE_IDENTITY` — `1` por defecto: el relé exige que el Peer ID salga de
  `signPub` y que `agreePub` sea P-256. `0` solo para pruebas antiguas.
- `METRICS_TOKEN` — si se define, `/metrics` exige `Authorization: Bearer`.
- `REPORT_SIGNER_KEY` — la clave del firmante de vales de minería. **Está puesta**
  en producción: `/api/mining/config` responde `configured: true`. Tiene que ser
  la clave privada de `0x2a7F39bDF3dAe21c240536C4d26c05De0087127a`, que es el
  `reportSigner` del contrato vivo. El firmante `0xA5f1…1186` pertenece al
  contrato muerto de Amoy: si se pone esa clave, el contrato rechaza el vale.

Después de desplegar, cada persona tiene que abrir la app y tocar **Activar**
en la franja de avisos una vez; sin ese gesto el navegador no deja que el
teléfono suene con la app cerrada.

## Estado de la cadena (12/12, Polygon real)

El token vivo es **whataka coin (wtk)**, desplegado el 08/12/2026 en Polygon
(cadena 137): `0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130`, 18 decimales,
100.000.000 de suministro **dentro del propio contrato** como fondo de minería.
El fuente está verificado en Polygonscan.

| Dato | Valor |
|---|---|
| Dueño | `0xb8AE095350e8B141204b4bD61894be08EFed54fc` (cartera del usuario) |
| Firmante de vales | `0x2a7F39bDF3dAe21c240536C4d26c05De0087127a` (clave en Render) |
| Oferta | **congelada**: `autoMintTopUp=false`, `annualMintCap=0`, sin pausa |
| Fondo en el contrato | 99.989.997,841 WTK |
| Fuera del fondo | 10.000 WTK del dueño + 2,159 WTK ya cobrados por mineros |
| Halving | anual; época 0; 0,001 WTK por punto |
| Render | `CHAIN_ID=137`, `MINING_CONTRACT` y `REPORT_SIGNER_KEY` apuntan aquí |

Comprobado el 12/12 leyendo la cadena con `node scripts/verificar-contrato.js`:
nombre, símbolo, decimales, suministro, fondo, dueño, firmante, pausa y tope
coinciden con esta tabla. Además hay **7 cobros reales pagados por el contrato**
(entre 0,335 y 0,386 WTK cada uno) a `0x34edfe22…` y `0x43dc32dd…`, así que la
firma del oráculo de producción es válida de punta a punta; no hace falta
repetir la prueba con `eth_call`.

**No hay pool de liquidez.** QuickSwap devuelve la dirección cero para
WTK/WMATIC, WTK/USDC y WTK/USDT, así que el token todavía no tiene precio de
mercado y el botón de la app que crea el par sigue sin usarse.

El token de Amoy (`0x57C9…41Fb`) queda como histórico: el relé ya no lo usa.
El contrato anterior (`0x4b0C9d82…`) también está en Amoy, no en Polygon: su
dueño (`0xAdd0…b5d9`) y su firmante (`0xA5f1…1186`) perdieron la clave, así que
no se puede reconfigurar y sus 90 millones están congelados. Era dinero de prueba.

La clave del firmante solo vive en Render (`REPORT_SIGNER_KEY`). No hay copia en
el repositorio ni en ningún otro sitio del proyecto: si se pierde, hay que
desplegar otro contrato o llamar a `setReportSigner` desde el dueño.

`whataka.vip/deploy.html` despliega el token desde el móvil y deja dueño a quien
firma; `npm run compile` necesita `solc` (ya está en devDependencies).

## El manual

`manual.html` es la guía del usuario: diecisiete capítulos y siete ilustraciones
vectoriales en SVG (nada de emojis dentro de las figuras, para que se vean en
cualquier pantalla y al imprimir). Se abre desde el 📖 al final de la barra
inferior, después de la tuerca. Cualquier función nueva tiene que aparecer ahí:
`test/manual.test.js` comprueba las secciones, las ilustraciones y el botón.

## Cuentas de los teléfonos

El Peer ID se genera en el móvil y vive en `localStorage` (`whataka.identity`),
sin ataduras a la versión: **actualizar la app no cambia el código**. Se pierde
al borrar los datos del sitio, al desinstalar la app o al cambiar de dirección
web, porque cada origen tiene su propio almacén. Ahí es donde el usuario ve que
"le han dado otro código".

Por eso existe **Ajustes → Copia de cuenta**: genera un texto
`WHATAKA-CUENTA-1.<base64>` con el Peer ID y sus claves, y lo restaura con
`restaurarCuenta()`. El Peer ID suelto no sirve para recuperar nada: identifica
la cuenta pero no lleva las claves privadas.

`recuperar.html` se sirve a propósito desde el subdominio de Render, sin la
redirección al dominio oficial, para que quien tenga la cuenta guardada en ese
origen pueda sacarla antes de mudarse.

Los datos del relé (`peers`, `ledger`, `wallets`, `mining`, `referrals`) se
guardan con `lib/persistencia.js`; en producción hay un bucket S3 configurado
(`/api/status` responde `persistenciaTipo: "s3"`), así que **sobreviven a los
despliegues**. Sin esas variables se cae a `DATA_DIR/relay-state.json`, que en un
servicio sin disco sí se borra en cada arranque.

## Relés de respaldo

Ajustes → DATOS Y RED acepta varias direcciones, una por línea. La app usa la
primera y prueba las siguientes si falla; el relé oficial puede quedar como
último recurso. Cada relé tiene su propio directorio y ledger, así que un
contacto conocido solo en uno no aparece en el otro. La app guarda la lista en
`whataka.relays` y la dirección principal en `whataka.relay`.

## Packs de stickers

`lib/stickers.js` acepta packs con formato propio `WHATAKA-STICKERS-1`
(máximo 20 packs, 40 stickers por pack, 64 KB). Se importan desde el selector
de stickers, se guardan en `whataka.stickerPacks` y los stickers nuevos viajan
con emoji, animación y `spark` dentro del mensaje, para que el receptor los vea
aunque no tenga el pack. Hay un ejemplo en `docs/ejemplo-pack-stickers.json`.

## Identidad y métricas del relé

El `hello` comprueba `peerIdDeSignPub(signPub) === id` y que `agreePub` sea un
punto P-256 válido; si no, cierra con 1008. `GET /metrics` publica contadores
Prometheus (mensajes, llamadas, push, identidades rechazadas, minería, memoria)
y `GET /api/status` resume el estado en JSON. `lib/metricas.js` no persiste.

## Dominio

DNS en Porkbun: el apex va por ALIAS a `whataka-relay.onrender.com`, y `www`
por CNAME al mismo destino. Los dos están verificados en Render
(`POST /v1/services/{id}/custom-domains/{nombre}/verify` fuerza la
comprobación cuando se queda en `unverified`). `hola@whataka.vip` se reenvía
al buzón de la cuenta de Porkbun con los MX de Porkbun (`fwd1`/`fwd2`) y su
SPF; el sitio no depende de esos registros.

GitHub Pages publica una copia en `https://whataka777.github.io/Whataka/`. Es
otro origen: otra identidad guardada y sin `/api` detrás, así que `index.html`
manda esa visita al dominio oficial en cuanto arranca.

## Portada

El splash (`#splash-screen`) muestra `icons/mango-portada.png` y debajo el lema
`SOMOS LA PEPA DEL QUESO`. La imagen va precargada en `sw.js`; si se cambia,
sube la versión para que no se quede la vieja en caché. El servicio de Render
tiene `autoDeploy=yes` sobre `main`: en cuanto el commit llega a GitHub, Render
despliega solo.

## Seguridad de contacto

`lib/seguridad.js` calcula el número de seguridad de 60 cifras que los dos
contactos ven igual: ordena las dos claves ECDH y las resume con SHA-256. Se
muestra al tocar el candado del chat y se puede marcar como verificado.
`rememberPeer()` compara la clave pública nueva con la anterior y, si cambia,
guarda `keyCambiada` y enciende el aviso del chat. El aviso no se repite si el
usuario ya había verificado esa misma clave. El módulo tiene que cargarse antes
que `app.js`.

## Diagnóstico

Ajustes → DIAGNÓSTICO revisa versión, relé, WebSocket, avisos, suscripción push,
cámara, micrófono, service worker, almacenamiento, contactos, mensajes y
servidores ICE/TURN. El botón Copiar informe genera un texto para soporte. No
envía nada por su cuenta ni necesita herramientas externas.

## Efectos de vídeo

`lib/efectos.js` dibuja el fotograma en un lienzo (fondo + filtro + sombrero +
careta) y lo que se envía por `replaceTrack` es el lienzo, así que el efecto
viaja dentro de la llamada cifrada. El lienzo toma la proporción real de la
cámara (lado largo máximo 720 px) y los dos `<video>` de la llamada usan
`object-fit: contain`: con un lienzo fijo 16:9 y `cover`, una cámara vertical
salía estirada, ampliada y descentrada. Los fondos con recorte usan MediaPipe
Selfie Segmentation servido desde `vendor/mediapipe/` (~6 MB, solo se descarga al
elegir un fondo). Los sombreros y las caretas salen de `lib/disfraces.js`, que
**tiene que cargarse antes** que `efectos.js`: el catálogo se divide en
`categoria: 'sombrero'` y `categoria: 'careta'`, y el detector de cara (face-api
en `vendor/cara/`) solo se descarga la primera vez que se elige uno.

## Repetidor TURN central

Estado actual: configurado con Metered (cuenta gratuita de 20 GB) mediante los
secretos del repo `TURN_URL`, `TURN_USERNAME` y `TURN_CREDENTIAL`, aplicados por
`turn-config.yml`. El relé solo entrega el TURN a quien llama con un `peerId`
válido (`/api/ice?peerId=...`): abrir la dirección a mano devuelve STUN y nada
más.

Lo normal es configurarlo una vez para todos: `.github/workflows/turn-config.yml`
escribe `ICE_TURN_URL`, `ICE_TURN_USERNAME` e `ICE_TURN_CREDENTIAL` en el
servicio de Render usando los secretos del repo `TURN_URL`, `TURN_USERNAME` y
`TURN_CREDENTIAL`, y pide un despliegue. El relé las publica en `/api/ice` y la
app las aplica en todos los teléfonos. El campo de Ajustes queda como excepción
para un teléfono concreto.

Mejor aún: si el proveedor emite credenciales que caducan, basta con los
secretos `TURN_API_URL` (admite `{key}`) y `TURN_API_KEY`. El relé las pide, las
cachea `ICE_TURN_API_TTL` segundos (30 minutos por defecto) y sirve credenciales
de corta vida; la clave larga nunca llega al navegador, así que copiar lo que
devuelve `/api/ice` no sirve de nada. Si el proveedor falla se sigue usando lo
último bueno. Cubierto por `test/ice-caducan.test.js`.

## Repique con la app cerrada

El relé guarda en memoria las suscripciones push (`lib/push.js`) y las exporta a
un archivo (`lib/persistencia.js`). En el plan gratuito de Render ese archivo se
borra en cada despliegue y el servicio se duerme a los 15 minutos sin tráfico:
al despertar, la lista de suscripciones está vacía y ningún teléfono puede sonar
hasta que vuelve a abrir la app. De ahí el aviso al que llama «No puedo despertar
su teléfono».

Medidas que hay en el repo:

- `.github/workflows/keep-alive.yml` late cada 10 minutos para que el relé no se
  duerma (se puede borrar si el servicio pasa a un plan de pago).
- `app.js` vuelve a registrarse en `/api/push/subscribe` al abrir la app, al
  volver a primer plano y al recuperar conexión.
- `Ajustes → DIAGNÓSTICO DE REPIQUE` consulta `/api/push/estado` y el botón
  «Probar aviso» lanza `/api/push/probar`: así se comprueba de verdad que el
  teléfono está registrado, sin suponerlo por el permiso.

## Llamadas y repetidor TURN

Las llamadas son P2P: el relé solo intercambia señalización. Sin TURN, dos
teléfonos en redes móviles o detrás de un NAT estricto no encuentran camino y la
llamada se queda en «Conectando». El relé publica TURN solo si existen
`ICE_TURN_URL`, `ICE_TURN_USERNAME` e `ICE_TURN_CREDENTIAL` en Render. Como plan
B, Ajustes → REPETIDOR TURN guarda credenciales en el propio teléfono
(`whataka.turn` en localStorage, módulo `lib/turn.js`) y las añade a los
servidores ICE antes de cada llamada. Los repetidores públicos gratuitos
(Open Relay y similares) ya no entregan candidatos `relay`: no sirven de apaño.

Ajustes → DIAGNÓSTICO incluye «Prueba de llamada», que reúne candidatos ICE
reales (`host`, `srflx`, `relay`) y los interpreta con `veredictoIce` de
`lib/llamadas.js`.

## Publicación

El repositorio se despliega en Render desde `main`. La credencial de git que da
el entorno es de solo lectura (403 al crear ramas y al empujar), así que los
cambios se entregan como parche con `git format-patch origin/main --stdout`.

## Minería WTK (estado y límites)

El relé mide la actividad (`relay` por sobre reenviado, `uptime` por minuto
conectado, `call` por llamada). `store` y `reputation` están en el contrato pero
el relé **no** los paga: valen 0 siempre, así que la app no los muestra como si
sumaran. El importe lo decide el contrato (`rewardFor`, 0,001 WTK por punto, con
halving) y el tope por vale son 5 WTK cada 10 minutos.

El vale se firma con `REPORT_SIGNER_KEY`; el firmante tiene que coincidir con
`reportSigner()` del contrato desplegado (`0xE366…B130` en Polygon). Comprobado con
`eth_call` a `claimMiningReward`: la firma se acepta y el pago pasaría.

`POST /api/wallets` exige ahora la firma de la clave del nodo (`signPub` +
`nodeSignature`) y comprueba que el Peer ID salga de esa clave. Sin eso,
cualquiera podía registrar su cartera para el Peer ID de otro y cobrar sus
unidades.

La app traía `80002` (Amoy) como red de respaldo en seis sitios: si el relé no
contestaba a `/api/mining/config` (arranque en frío del plan gratuito), pedía a
MetaMask cambiarse a la testnet y el usuario acababa en una red sin POL ni
contrato. Ahora el respaldo es `CHAIN_ID_DEFECTO = 137` y, si el cambio de red
falla, la app lo dice en vez de seguir a ciegas. Prueba real:
`node test/repro-red-wallet.mjs`.

Cobrar es una transacción en Polygon, así que la cartera necesita **POL** para
el gas: sin saldo la transacción no llega a salir y el error de la wallet es
"insufficient funds". La app mira el saldo antes de pedir el vale y lo explica.

El vale pendiente se guarda en la entrada de minería (`entry.vale`) y se
devuelve tal cual mientras no caduque (`lib/vale-pendiente.js`): reintentar el
cobro no gasta unidades. Al caducar se liberan las que había reservado. Antes
se reservaban al firmar, así que cada intento fallido perdía lo medido.

`MIN_CLAIM_WEI` marca el mínimo para firmar un vale; por debajo se responde 400
con `faltaFormatted` y las unidades siguen pendientes. El código usa **1 WTK** por
defecto, pero en producción está puesto a **0,05 WTK** (`/api/mining/config`
devuelve `minClaimFormatted: "0.05"`). Con `MIN_CLAIM_WEI=0` se desactiva (lo usan
las pruebas de vales).

La barra superior tiene el botón de cartera (`#btn-dash-cartera`) junto a la
bandera de idioma: comparte la acción de la tarjeta y un punto de color dice si
el nodo cobra ahí (gris sin cartera, dorado sin vincular, verde vinculada).

Cuidado al tocar estilos: la etiqueta `<style>` de la cabecera está mal cerrada
y su primera mitad tiene las comillas escapadas (`&#34;`), así que el navegador
no aplica nada de ahí. Lo que se ve viene de la segunda copia de la hoja. Los
estilos nuevos van al final, justo antes de `</style>`.

La tarjeta de la cartera pregunta al relé (`GET /api/wallets/:peerId`) en vez de
suponer: distingue conectada, conectada sin vincular y vinculada, y avisa si el
nodo cobra a otra dirección.

Límite conocido: si el relé arranca sin `DATA_DIR`, sin Upstash y sin S3, las
unidades sin cobrar vuelven a cero en cada arranque. En producción hay S3, así
que se conservan; con disco persistente (`render.persistente.yaml`) también.

`scripts/verificar-version.sh` corre antes de desplegar el relé y en su propio
workflow: falla si `WHATAKA_BUILD` baja, si `index.html` y `sw.js` no piden esa
misma versión, o si el commit añade un archivo de más de 2 MB. Existe porque un
"Add files via upload" con una copia vieja (v88) pisó el repositorio.
