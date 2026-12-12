# Publicar WTK: Polygonscan, MetaMask y los agregadores

Este documento es el paquete de envío. Todo lo que hay que pegar en cada
formulario está aquí, listo para copiar, y cada enlace está comprobado.

Lo primero, para que no haya malentendidos: **MetaMask no tiene formulario de
verificación**. Su aviso amarillo desaparece cuando el token aparece en fuentes
que ella consulta, y esas fuentes solo lo indexan cuando hay un mercado. Lo que
sí se puede hacer hoy, y es lo que desbloquea el resto, es Polygonscan.

## Qué depende de qué

| Paso | Qué desbloquea | Cuesta | Tarda |
|---|---|---|---|
| 0. Desplegar la web | Que existan las URLs que piden los formularios | 0 | minutos |
| 1. Polygonscan | Logo, web y descripción en el explorador; los agregadores lo leen | 0 | 1-3 días |
| 2. MetaMask | Nada que enviar: el botón de la app ya lo añade | 0 | inmediato |
| 3. Par de liquidez | Que DexScreener y GeckoTerminal lo indexen solos | el POL que pongas | horas |
| 4. GeckoTerminal | Ficha con logo y redes en el agregador | 0 | días |
| 5. CoinGecko | La fuente que más pesa en MetaMask | 0 | 1-4 semanas |

Los pasos 3, 4 y 5 no se pueden adelantar: sin mercado, GeckoTerminal no tiene
par que mostrar y CoinGecko rechaza la solicitud.

## Paso 0 · Desplegar la web

Sin esto, los formularios fallan: piden una web accesible y un logo por URL.

1. Publicar la rama en `main` de `github.com/whataka777/Whataka`. El despliegue
   lo lanza `.github/workflows/deploy-render.yml`; no hace falta tocar Render.
2. Comprobar que responden, en este orden:

```bash
for u in \
  https://whataka.vip/token.html \
  https://whataka.vip/assets/token/logo-64.png \
  https://whataka.vip/assets/token/logo-32.svg \
  https://whataka.vip/tokenlist.json \
  https://whataka.vip/api/mining/config ; do
  printf "%-48s %s\n" "$u" "$(curl -s -o /dev/null -w '%{http_code}' "$u")"
done
```

Los cinco tienen que dar `200`. `/api/mining/config` tiene que responder
`"configured": true` y el contrato `0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130`.

3. Abrir la app y mirar **Ajustes → ACERCA DE**: tiene que decir la versión
   **131**. Si dice menos, el despliegue no llegó.

## Paso 1 · Polygonscan (gratis)

### Requisitos que ya se cumplen

- Contrato con el código verificado en Polygon. ✅
- El nombre, el símbolo y los decimales coinciden con la cadena:
  `whataka coin`, `wtk` (en minúsculas, así está en el contrato), `18`. ✅
- Web con información suficiente: `whataka.vip`, el manual y `token.html`. ✅
- Correo del dominio: `hola@whataka.vip`. ✅

### Requisitos que hay que hacer antes de enviar

1. **Verificar la propiedad de la dirección del contrato.** Ojo con esto:
   Polygonscan pide firmar con la dirección que **desplegó** el contrato, y esa
   no es la dueña. Está explicado en «Firmar la verificación de propiedad».
2. **Logo en el formato que piden.** Sus guías aceptan SVG de 32×32 o PNG de
   64×64. En el repositorio están los dos, ya generados:
   - `assets/token/logo-64.png` (6,5 KB, 64×64)
   - `assets/token/logo-32.svg` (32×32, vectorial)
3. **Redes sociales: la web no cuenta como red.** El formulario tiene un campo
   para la web y otro para redes. `whataka.vip` va en el primero, no en el
   segundo. En redes sirve el repositorio
   (`https://github.com/whataka777/Whataka`), que es una cuenta pública del
   proyecto; X o Telegram no son obligatorios y su ausencia no es motivo de
   rechazo por sí sola.

### Firmar la verificación de propiedad

Este es el paso que se atasca, y el motivo es una confusión muy común: hay dos
direcciones distintas y hay que firmar con la primera.

| | Dirección | Qué hizo |
|---|---|---|
| **Creador** (con esta se firma) | `0x9e62361d0afb3be451705c1786708382f2b18fe2` | desplegó el contrato el 8/12/2026 |
| Dueño actual | `0xb8AE095350e8B141204b4bD61894be08EFed54fc` | recibió la propiedad un minuto después |

Si firmas con la dueña, el mensaje no verifica y el formulario rechaza el envío.
Está comprobado en la cadena: la dueña envió 2 POL a la creadora, la creadora
desplegó, puso el tope de emisión a cero y traspasó la propiedad, y devolvió el
POL sobrante a la dueña.

**Dónde está esa clave.** Es la cartera temporal del despliegue: el
`DEPLOYER_KEY` del `.env.mainnet` que se usó ese día. No está en el repositorio,
y no debe estarlo. Búscala en ese archivo, en la máquina desde la que se lanzó,
o en el historial de comandos. Si usas MetaMask, impórtala como cuenta nueva con
su clave privada y ya puedes firmar desde ahí.

**Los pasos** (10 minutos, sin gas):

1. Abre <https://polygonscan.com/verifyaddress> con la sesión iniciada.
2. Conecta MetaMask con la cuenta `0x9e62…8fe2`, no con la dueña.
3. Comprueba el mensaje antes de firmar: dirá tu usuario de Polygonscan, la
   fecha y la dirección del contrato. Si la dirección que aparece no es
   `0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130`, no firmes.
4. Pulsa **Sign**. Firmar un mensaje no cuesta gas y no da permiso para mover
   fondos.
5. **Click to Proceed** → **Verify Ownership**.
6. La dirección aparece ya en tu perfil, en **Verified Addresses**. Desde ahí
   está **Update Token Information**, que es el mismo formulario del paso
   siguiente.

**Si la clave de la creadora no aparece por ningún lado.** Sin ella no hay
verificación por la vía normal, y sin verificación no se puede enviar el
formulario. Quedan dos caminos, ninguno garantizado:

- Escribir al soporte de Polygonscan contando el caso tal cual: desplegador
  temporal, financiado desde la dueña y con la propiedad traspasada al minuto,
  y adjuntar una firma del dueño. Su documentación solo contempla esta excepción
  para tokens puente, así que pueden decir que no.
- Quedarse sin ficha en el explorador. El token funciona igual, MetaMask lo
  añade igual y el triángulo no depende de esto. Es cosmético, no es un fallo
  del token.

### El formulario

<https://polygonscan.com/tokenupdate> — o, en la página del token, el enlace
**Update Token Info**.

- Tipo de solicitud: **New / First Time Token Update**.
- Contrato: `0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130`
- Web oficial: `https://whataka.vip`
- Correo: `hola@whataka.vip`
- Logo: el PNG de 64×64 (o el SVG de 32×32)
- Redes: las que tengas (X, Telegram, GitHub `https://github.com/whataka777/Whataka`)

**Descripción en español** (pegar tal cual):

```
whataka coin (wtk) es el token de Whataka, una aplicación de mensajería cifrada
de punto a punto en español, con llamadas y avisos push. Los 100.000.000 de wtk
se acuñaron al desplegar el contrato y no se puede acuñar más: el tope de emisión
está a cero. El contrato reparte wtk entre quienes usan la app —mensajes
reenviados, minutos conectados y llamadas— mediante vales firmados por el relé y
verificados on-chain. El token no cobra comisión por transferencia, no tiene
lista negra y no permite congelar saldos. Código y documentación:
https://github.com/whataka777/Whataka
```

**Descripción en inglés** (si el formulario o el revisor la piden):

```
whataka coin (wtk) is the token of Whataka, a Spanish-language peer-to-peer
encrypted messaging app with calls and push notifications. All 100,000,000 wtk
were minted at contract deployment and no more can ever be minted: the minting
cap is zero. The contract distributes wtk to people who use the app — forwarded
messages, connected minutes and calls — through vouchers signed by the relay and
verified on-chain. The token charges no transfer fee, has no blacklist and cannot
freeze balances. Source and documentation:
https://github.com/whataka777/Whataka
```

Una vez enviado no se puede editar: revisa el logo y el correo antes de pulsar
enviar. No envíes dos solicitudes para la misma dirección, se retrasa todo.

## Paso 2 · MetaMask

Aquí no hay nada que enviar. Lo que hay que hacer es que añadir el token sea
fácil y que el aviso se explique:

- En la app: **Minería → Añadir WTK a la cartera**. Usa `wallet_watchAsset`, así
  que el token entra con nombre y logo, sin escribir nada.
- Sin abrir la app: <https://whataka.vip/token.html> tiene el mismo botón.
- Dentro de MetaMask en el móvil:
  <https://metamask.app.link/dapp/whataka.vip/token.html>
- A mano: red Polygon (137), dirección
  `0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130`, símbolo `wtk`, decimales `18`.

Lo que verá el usuario: el token con su logo, el símbolo **en minúsculas**
(`wtk`, porque así está en el contrato) y el triángulo amarillo mientras no haya
mercado. El aviso es correcto: significa «no puedo confirmar que este sea el
oficial». La app y `token.html` lo explican en vez de prometer que no sale.

## Paso 3 · Par de liquidez

Es lo que convierte el token en algo que los agregadores pueden ver. Sin esto,
los pasos 4 y 5 no existen.

Antes de poner dinero, decide cuánto y asúmelo: serás el único proveedor de
liquidez, el precio lo pones tú y cualquiera puede moverlo con poco. Un par con
200-500 $ de POL basta para que DexScreener lo indexe en menos de una hora, pero
no crea un mercado de verdad. La app ya trae el panel **Liquidez wtk / POL** en
la pestaña Minería para crear el par y meter la liquidez en una sola operación.

## Paso 4 · GeckoTerminal (gratis, cuando exista el par)

1. Abre el par en <https://www.geckoterminal.com/polygon_pos>.
2. En la sección **Token Info** del token, pulsa **Update Token Info**.
3. Alternativa: el formulario de <https://www.geckoterminal.com/request-form>.

Rellena logo, web, descripción y redes. Es gratis y no requiere cuenta.

## Paso 5 · CoinGecko (gratis, 1-4 semanas)

1. Crea una cuenta en <https://www.coingecko.com> con `hola@whataka.vip`.
2. Abre el formulario de solicitud de la plataforma de partners
   (<https://partner.coingecko.com/request-form>) y elige **New Coin/Token
   Listing**. Si no lo encuentras, el enlace «Request Form» del pie de
   coingecko.com lleva al mismo sitio.
3. Datos que hay que tener listos: contrato y cadena, web, redes, descripción de
   200-500 palabras, URL del par en el DEX y prueba del suministro (el contrato
   verificado sirve).
4. Existe un pago opcional por respuesta en 24 horas. **No hace falta**: no
   cambia la decisión, solo la velocidad.

Sin mercado vivo, la solicitud se rechaza. Por eso este paso va después del 3.

## Anexo · Todos los enlaces

| Qué | Enlace |
|---|---|
| App | https://whataka.vip |
| Página del token (dirección oficial) | https://whataka.vip/token.html |
| App dentro de MetaMask (móvil) | https://metamask.app.link/dapp/whataka.vip |
| Página del token dentro de MetaMask (móvil) | https://metamask.app.link/dapp/whataka.vip/token.html |
| Manual | https://whataka.vip/manual.html |
| Token en Polygonscan | https://polygonscan.com/token/0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130 |
| Dueño del contrato | https://polygonscan.com/address/0xb8AE095350e8B141204b4bD61894be08EFed54fc |
| Creador del contrato (con esta se firma) | https://polygonscan.com/address/0x9e62361d0afb3be451705c1786708382f2b18fe2 |
| Verificar propiedad del contrato | https://polygonscan.com/verifyaddress |
| Verificar una firma (Verified Signatures) | https://polygonscan.com/verifiedSignatures |
| Formulario de datos del token | https://polygonscan.com/tokenupdate |
| Token list | https://whataka.vip/tokenlist.json |
| Validador de token lists | https://tokenlists.org/token-list?url=https%3A%2F%2Fwhataka.vip%2Ftokenlist.json |
| Añadir la red Polygon | https://chainlist.org/chain/137 |
| Repositorio | https://github.com/whataka777/Whataka |
| Informe de validación | https://github.com/whataka777/Whataka/blob/main/docs/VALIDACION-TOKEN.md |
| Logo 64×64 (para formularios) | https://whataka.vip/assets/token/logo-64.png |
| Logo 32×32 vectorial | https://whataka.vip/assets/token/logo-32.svg |
| GeckoTerminal (Polygon) | https://www.geckoterminal.com/polygon_pos |
| CoinGecko | https://partner.coingecko.com/request-form |

## Anexo · Lo que no se hace

- **No pagar a nadie por «verificar» el token.** Polygonscan y CoinGecko no
  cobran por esto; quien lo ofrece está vendiendo humo o buscando la frase
  semilla.
- **No firmar mensajes que no se entiendan.** El único que hace falta es el de
  verificar la propiedad del contrato, y no cuesta gas.
- **No crear un par con 20 $ solo para forzar el índice.** Te deja como único
  proveedor con un precio que mueve cualquiera, y los agregadores no lo toman
  por un mercado.
- **No prometer que el triángulo desaparece.** Depende de MetaMask, no de
  nosotros, y mientras no haya mercado el aviso es la respuesta correcta.

## Anexo · Mensaje para el soporte de Polygonscan

Solo hace falta si la clave de la creadora se perdió. Se envía por
<https://polygonscan.com/contactus>, en inglés, porque el soporte trabaja en
inglés. Antes de enviarlo, hay que firmar el mensaje del final con la dirección
dueña y verificar la firma en <https://polygonscan.com/verifiedSignatures>; sin
esa prueba, el correo es una promesa.

La herramienta se llama **Verified Signatures** y vive en `/verifiedSignatures`,
no en `/verifySig`: esa ruta solo funciona con un número detrás
(`/verifySig/5603`), porque es el enlace de una firma ya publicada. Si la página
no carga —va detrás de Cloudflare y a veces pide una comprobación—, la firma se
puede comprobar igual desde el repositorio, que hace exactamente lo mismo:

```bash
node scripts/verificar-firma.js "<el mensaje firmado>" <la firma> 0xb8AE095350e8B141204b4bD61894be08EFed54fc
```

Devuelve la dirección del firmante y dice si coincide. El mensaje tiene que ser
el mismo, carácter por carácter: un espacio de más y la comprobación falla, que
es justo lo que hay que detectar antes de enviar el correo.

**Asunto**

```
Token ownership verification - 0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130 (Polygon PoS)
```

**Cuerpo**

```
Hello,

I am the current owner of the token contract 0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130
("whataka coin", symbol "wtk") on Polygon PoS. I would like to update the token
information (logo, website, description), but I cannot complete "Verify Address
Ownership" because the contract was deployed by a temporary address whose private
key I no longer have. I can prove control of the contract as follows.

What happened, on chain (2026-12-08, UTC):

1. 14:25 - my address 0xb8AE095350e8B141204b4bD61894be08EFed54fc funded the
   temporary deployer 0x9e62361d0afb3be451705c1786708382f2b18fe2 with 2 POL.
   Tx: 0x6678f1cc87cfbed0192b99c1ef693e47e59420ed0f3a392f31f1f9dcf9de1029
2. 14:26 - the deployer created the contract at block 98689657.
   Tx: 0xadd4c1e377dc77bf8bfb66beea28c2c8bef8d2254a99dd56f787dea21b20ca82
3. 14:26 - the deployer set annualMintCap to 0 (block 98689673) and
   autoMintTopUp to false (block 98689670), and unpaused the contract
   (block 98689676).
4. 14:27 - the deployer called transferOwnership(0xb8AE...) at block 98689679.
   Tx: 0xedb5519b9e24467ea2e75736058ff3c4ff0e2dcb9061990915ae6ef83a7fb397
5. 14:27 - the deployer returned the remaining 1.327615907770835 POL to my
   address. Tx: 0x82505b3c10caffef6be38f63bfa1c3a676b2bc6d305aee9dcff0626521f434d0

Current on-chain state, readable by anyone:

- owner() = 0xb8AE095350e8B141204b4bD61894be08EFed54fc
- annualMintCap() = 0, autoMintTopUp() = false, paused() = false
- totalSupply() = 100000000000000000000000000 (100,000,000)
- rewardPool() = 99989997841000000000000000 (99,989,997.841 WTK still in the
  contract; 10,002.159 WTK already distributed to users)

Proof of control of the owner address. I signed the message below with
0xb8AE095350e8B141204b4bD61894be08EFed54fc. It can be verified at
https://polygonscan.com/verifiedSignatures

Message signed:
"[polygonscan.com 12/12/2026 09:15:00] I, <your Polygonscan username>, hereby
verify that I am the owner/creator of the address
[0xb8AE095350e8B141204b4bD61894be08EFed54fc]. This address is the current owner
of the token contract 0xE3664CE4A9e2919c830E626C4D090cb6EF4AB130, which was
deployed on my behalf by the temporary address
0x9e62361d0afb3be451705c1786708382f2b18fe2 and transferred to me at block
98689679."

Signature: 0x<la firma que devuelve la cartera>

Project information:

- Website: https://whataka.vip
- Token page: https://whataka.vip/token.html
- Source code and documentation: https://github.com/whataka777/Whataka
- Contact: hola@whataka.vip
- Logo (64x64 PNG): https://whataka.vip/assets/token/logo-64.png
- Logo (32x32 SVG): https://whataka.vip/assets/token/logo-32.svg

Could you either mark 0xb8AE095350e8B141204b4bD61894be08EFed54fc as the verified
owner of this contract, or accept the token information update with this proof?

Thank you.
```

Dos cosas que no se hacen en ese correo: **no mandar la clave privada** de
ninguna cartera, y no prometer que la creadora sigue existiendo si no es verdad.
El correo cuenta lo que hay, con hashes que cualquiera puede mirar, y deja la
decisión a ellos.

### Cómo se firma, y cómo se ve cuando está bien

1. **En la propia web**: <https://polygonscan.com/verifiedSignatures> → *Sign
   Message*. Se pega el mensaje, se firma con la cartera dueña y se elige
   *publish* si quieres que quede público.
2. **En MetaMask**, sin pasar por la web: la cuenta → *Sign message* (no
   *Send*), se pega el texto y se confirma. La firma sale en pantalla.
3. **Comprobación**: `node scripts/verificar-firma.js "<mensaje>" <firma>
   0xb8AE…54fc`, o la herramienta de la web con los tres campos.

Una firma verificada se ve así (el ejemplo real es la #5603):

```
Message Signature Verified.
Address         0xc382c89cfb1e349b37bca93cedd8b13225987c2f
Message         [polygonscan.com 05/12/2024 05:05:24] I, hereby verify that I am
                the owner/creator of the address [0x2F5e3684cb1F318ec51b00Edba38d79Ac2c0aA9d]
Signature Hash  0x8071f23da7d77951559d9b758152549edee0df0518b716fa911947e16ea240575c58f24e148a3e473b957d25eef302bede55c06028ff99fb9df56640ae7f6c811b
```

Si en tu caso pone *Message Signature Verified* y la dirección que aparece es
`0xb8AE…54fc`, la prueba está hecha y el enlace se puede pegar en el correo.

Publicar deja el mensaje y la firma a la vista de cualquiera para siempre. Aquí
no hay nada sensible —una dirección pública y una frase—, así que publicar es lo
que conviene: el soporte abre el enlace y lo ve, sin tener que creerse el correo.
Lo que **nunca** se publica ni se manda es la clave privada.


