# Autoalojar el relé de Whataka

El relé solo transporta sobres cifrados y señalización de llamadas. Puedes
tenerlo en un VPS con Docker, en Render con un disco persistente o en cualquier
máquina con Node 18 o superior.

## Opción rápida: Docker Compose + Caddy

1. Copia el proyecto al servidor y entra en la carpeta.
2. Crea el archivo de entorno:

   ```bash
   cp .env.example .env
   ```

3. Edita `.env` como mínimo:
   - `WHATAKA_DOMAIN`: el dominio que apunta al servidor, por ejemplo
     `relay.midominio.com`.
   - `CANONICAL_HOST`: ese mismo dominio.
   - `VAPID_SEED`: una cadena larga y aleatoria. **No la cambies después**, o
     todos los móviles tendrán que volver a activar los avisos.
4. Abre los puertos 80 y 443 del cortafuegos y levanta los servicios:

   ```bash
   docker compose up -d --build
   ```

Caddy pide el certificado TLS automáticamente y hace de proxy del relé. La
configuración está en `deploy/Caddyfile` y ya soporta WebSocket.

## Qué se conserva

El relé guarda el estado fuera del disco si defines `UPSTASH_REDIS_REST_URL` y
`UPSTASH_REDIS_REST_TOKEN`, o un almacén compatible con S3 (`R2_ACCOUNT_ID`,
`S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`). Es lo recomendado en
Render, donde el disco es efímero. Si no hay ninguno de los dos, cae a
`DATA_DIR/relay-state.json`. En todos los casos se conserva:

- El directorio de contactos: nombre, clave pública de identidad y clave ECDH.
- `ledger`: reportes de minería firmados.
- `wallets`: carteras vinculadas a cada Peer ID.
- `referrals`: invitaciones aceptadas.
- `mining`: unidades medidas por el relé y vales ya reclamados.
- Suscripciones push, para no pedir a cada móvil que las active otra vez.

**No** se guardan el buzón de mensajes ni las llamadas en curso: el buzón sigue
cifrado y las llamadas son efímeras. Si el proceso se cae, esos sobres se
pierden; el emisor recibe `undelivered` y puede reintentar.

El archivo se escribe de forma atómica (`relay-state.json.tmp` y luego
`rename`) cada pocos segundos y al recibir `SIGTERM`.

## Copia de seguridad

Con el volumen de Docker:

```bash
docker run --rm \
  -v whataka-data:/data \
  -v "$PWD":/backup \
  alpine tar czf /backup/whataka-data-$(date +%F).tgz -C /data .
```

Para restaurar, descomprime el archivo dentro del volumen antes de arrancar el
relé.

## Render con disco persistente

El plan gratuito borra el disco en cada despliegue. Si quieres persistencia en
Render:

1. Usa `render.persistente.yaml` como blueprint, o añade un disco de 1 GB en el
   panel con punto de montaje `/var/data`.
2. Define `DATA_DIR=/var/data`.
3. Vuelve a desplegar. `/health` debe responder `persistencia: true` después del
   primer guardado.

## Relés de respaldo en la app

En **Ajustes → DATOS Y RED** puedes escribir varias direcciones, una por línea:

```text
https://relay1.midominio.com
https://relay2.midominio.com
```

La app usa la primera y, si no responde, prueba la siguiente. La casilla
**Usar el relé oficial si fallan los míos** decide si el relé de Whataka queda
como último recurso.

Cada relé tiene su propio directorio y su propio ledger. Un contacto que solo
existe en el relé A no aparecerá en el relé B hasta que ambos se conecten allí.
Los mensajes siguen cifrados de extremo a extremo en cualquier relé.

## Validación de identidad

Desde esta versión el relé comprueba que el Peer ID del `hello` sea
`sha256(SPKI)` en base58 de `signPub`, y que `agreePub` sea un punto P-256
válido. Si no coincide, cierra el socket con código 1008.

`REQUIRE_IDENTITY=0` desactiva la comprobación y solo debe usarse para pruebas
antiguas. En producción déjala activa (es el valor por defecto).

## Métricas

- `GET /health`: estado mínimo y si hay archivo persistido.
- `GET /api/status`: contadores y tamaños del estado en JSON.
- `GET /metrics`: formato Prometheus.

Si defines `METRICS_TOKEN`, `/metrics` exige
`Authorization: Bearer <token>` o `?token=<token>`. Ejemplo de scrape:

```yaml
scrape_configs:
  - job_name: whataka
    authorization:
      credentials: cambia-este-token
    static_configs:
      - targets: ["relay.midominio.com"]
```

Métricas útiles:

- `whataka_peers_connected` y `whataka_peers_directory`.
- `whataka_messages_relayed_total`, `queued_total` y `undelivered_total`.
- `whataka_identity_rejected_total`.
- `whataka_push_sent_total` y `whataka_push_failed_total`.
- `whataka_mining_reports_total` y `whataka_mining_claims_total`.
- `whataka_state_persisted`.

## Variables de entorno

| Variable | Para qué |
|---|---|
| `PORT` | Puerto HTTP del relé. Por defecto `10000`. |
| `DATA_DIR` | Carpeta del archivo de estado. En Docker, `/data`. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Estado fuera del disco (plan gratuito de Upstash). Sobrevive a despliegues y reinicios. |
| `STATE_KEY` | Clave de Redis donde se guarda el estado. `whataka:relay-state` por defecto. |
| `R2_ACCOUNT_ID`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Alternativa a Upstash: Cloudflare R2 u otro almacén S3. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_KEY` | Solo si el almacén no es R2: URL, región y ruta del objeto (`whataka/relay-state.json` por defecto). |
| `STATE_REMOTE_MIN_MS` | Cada cuánto se vuelca al remoto como mucho. 30 s por defecto, para no agotar el plan gratuito. |
| `CANONICAL_HOST` | Dominio único; el subdominio `.onrender.com` redirige a él. |
| `CORS_ORIGIN` | Origen permitido; `*` por defecto. |
| `VAPID_SEED` | Semilla fija de las claves push. **Imprescindible.** |
| `VAPID_SUBJECT` | Contacto para los servicios push. |
| `ICE_STUN_URLS` | Servidores STUN separados por comas. |
| `ICE_TURN_URL`, `ICE_TURN_USERNAME`, `ICE_TURN_CREDENTIAL` | TURN fijo para llamadas con NAT estricto. |
| `ICE_TURN_API_URL`, `ICE_TURN_API_KEY` | Credenciales TURN que caducan, pedidas a Metered (o similar). La URL puede llevar `{key}`. |
| `CHAIN_ID`, `MINING_CONTRACT`, `REPORT_SIGNER_KEY` | Minería on-chain. Sin la clave, los vales responden 503. |
| `METRICS_TOKEN` | Protege `/metrics`. Opcional. |
| `REQUIRE_IDENTITY` | `1` por defecto; `0` solo para pruebas antiguas. |
