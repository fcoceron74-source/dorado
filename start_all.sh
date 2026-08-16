#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")"

echo "DORADO PLATFORM — inicio local"

if [[ ! -f .env ]]; then
  echo "ERROR: falta .env. Copia las variables del archivo dorado.env.additions.example."
  exit 1
fi

if [[ ! -d node_modules ]]; then
  echo "Instalando dependencias..."
  npm install
fi

if ! grep -Eq '^GEMINI_API_KEY=.+$' .env; then
  echo "AVISO: GEMINI_API_KEY vacía; Sofia responderá con fallback."
fi

if ! grep -Eq '^WHAPI_TOKEN=.+$' .env; then
  echo "AVISO: WHAPI_TOKEN vacía; no se podrán enviar respuestas por WhatsApp."
fi

cleanup() {
  [[ -n "${NODE_PID:-}" ]] && kill "$NODE_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

node index.js &
NODE_PID=$!

echo "Servidor: http://localhost:${PORT:-3000}"
echo "Status:   http://localhost:${PORT:-3000}/api/status"
echo "Logs:     logs/dorado_events.log"
echo "Detener:  Ctrl+C"

wait "$NODE_PID"
