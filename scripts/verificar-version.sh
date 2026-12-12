#!/usr/bin/env bash
# Falla si el commit actual parece una copia vieja del repositorio: la versión
# no puede bajar, index.html y sw.js tienen que pedir esa misma versión, y no
# deben colarse archivos enormes (un zip de diseño tumbó el repo una vez).

set -euo pipefail
cd "$(dirname "$0")/.."

actual=$(grep -oE "WHATAKA_BUILD = '[0-9]+'" app.js | grep -oE '[0-9]+' || true)
if [ -z "$actual" ]; then
  echo "::error::No encontré WHATAKA_BUILD en app.js."
  exit 1
fi
echo "Versión en este commit: $actual"

hay_padre=0
if git rev-parse HEAD^ >/dev/null 2>&1; then
  hay_padre=1
  previa=$(git show HEAD^:app.js | grep -oE "WHATAKA_BUILD = '[0-9]+'" | grep -oE '[0-9]+' || true)
  echo "Versión en el commit anterior: ${previa:-ninguna}"
  if [ -n "$previa" ] && [ "$actual" -lt "$previa" ]; then
    echo "::error::La versión bajó de $previa a $actual. Parece una copia vieja del repositorio."
    exit 1
  fi
else
  echo "Sin commit anterior; no hay con qué comparar."
fi

fallos=0
if ! grep -q "?v=$actual" index.html; then
  echo "::error::index.html no pide los archivos con ?v=$actual (la caché no se refresca)."
  fallos=1
fi
if ! grep -q "whataka-v$actual" sw.js; then
  echo "::error::sw.js no usa la caché whataka-v$actual (el service worker no se renueva)."
  fallos=1
fi

if [ "$hay_padre" = 1 ]; then
  limite=2000000
  while IFS= read -r archivo; do
    [ -z "$archivo" ] && continue
    tamano=$(git cat-file -s "HEAD:$archivo" 2>/dev/null || echo 0)
    if [ "$tamano" -gt "$limite" ]; then
      echo "::error::$archivo pesa $((tamano / 1024)) KB; no debe entrar en el repositorio."
      fallos=1
    fi
  done < <(git diff --name-only --diff-filter=A HEAD^ HEAD)
fi

if [ "$fallos" = 0 ]; then echo "Todo en orden."; fi
exit $fallos
