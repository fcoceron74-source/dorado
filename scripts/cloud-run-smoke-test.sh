#!/usr/bin/env bash
set -Eeuo pipefail

WORK_DIR=""
DEMO_TEST_KEY=""
DEMO_HEADER_FILE=""
cleanup() {
  unset DEMO_TEST_KEY
  if [[ -n "${WORK_DIR:-}" && -d "$WORK_DIR" ]]; then
    rm -rf "$WORK_DIR"
  fi
}
trap cleanup EXIT INT TERM

require_command() {
  local command_name="$1"
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "ERROR: required command not found: $command_name" >&2
    exit 69
  fi
}

require_command curl
require_command node

SERVICE_URL="${1:-}"
if [[ -z "$SERVICE_URL" ]]; then
  echo "ERROR: SERVICE_URL argument is required" >&2
  exit 64
fi

SERVICE_URL="${SERVICE_URL%/}"
if [[ "$SERVICE_URL" != https://* ]]; then
  echo "ERROR: SERVICE_URL must use https" >&2
  exit 64
fi

node - "$SERVICE_URL" <<'NODE'
try {
  const url = new URL(process.argv[2])
  if (url.protocol !== 'https:') throw new Error('SERVICE_URL must use https')
} catch (error) {
  console.error(`ERROR: invalid SERVICE_URL: ${error.message}`)
  process.exit(64)
}
NODE

WORK_DIR="$(mktemp -d)"
CURL_ARGS=(--connect-timeout 10 --max-time 60 -sS)
RUN_ID="$(node -e "console.log(require('crypto').randomUUID())")"

require_json_field() {
  local file="$1"
  local expression="$2"
  node - "$file" "$expression" <<'NODE'
const fs = require('fs')
const file = process.argv[2]
const expression = process.argv[3]
const data = JSON.parse(fs.readFileSync(file, 'utf8'))
const ok = Function('data', `return (${expression})`)(data)
if (!ok) {
  console.error(`JSON assertion failed: ${expression}`)
  process.exit(1)
}
NODE
}

json_field() {
  local file="$1"
  local expression="$2"
  node - "$file" "$expression" <<'NODE'
const fs = require('fs')
const file = process.argv[2]
const expression = process.argv[3]
const data = JSON.parse(fs.readFileSync(file, 'utf8'))
const value = Function('data', `return (${expression})`)(data)
if (typeof value === 'object') {
  console.log(JSON.stringify(value))
} else {
  console.log(String(value))
}
NODE
}

request_json() {
  local method="$1"
  local url="$2"
  local output="$3"
  shift 3
  curl "${CURL_ARGS[@]}" -X "$method" "$url" "$@" -o "$output" -w "%{http_code}"
}

STATUS_JSON="$WORK_DIR/status.json"
STATUS_CODE="$(curl "${CURL_ARGS[@]}" "$SERVICE_URL/api/status" -o "$STATUS_JSON" -w "%{http_code}")"
if [[ "$STATUS_CODE" != "200" ]]; then
  echo "ERROR: expected /api/status to return HTTP 200, got $STATUS_CODE" >&2
  exit 1
fi
require_json_field "$STATUS_JSON" "data.components?.runtime === 'CLOUD_RUN'"
require_json_field "$STATUS_JSON" "data.operational === true"
require_json_field "$STATUS_JSON" "data.configuration?.deploymentHardened === true"
echo "CLOUD_RUN_TRANSPORT_PASS"

UNAUTH_DEMO_JSON="$WORK_DIR/unauth-demo.json"
UNAUTH_DEMO_CODE="$(request_json POST "$SERVICE_URL/webhook" "$UNAUTH_DEMO_JSON" \
  -H 'Content-Type: application/json' \
  --data "{\"numero\":\"demo-cloud-run\",\"mensaje\":\"Prueba sin llave\",\"message_id\":\"smoke-unauth-demo-${RUN_ID}\"}")"
if [[ "$UNAUTH_DEMO_CODE" != "401" ]]; then
  echo "ERROR: expected /webhook without demo key to return HTTP 401, got $UNAUTH_DEMO_CODE" >&2
  exit 1
fi
require_json_field "$UNAUTH_DEMO_JSON" "data.error === 'unauthorized_demo'"

UNAUTH_WHAPI_JSON="$WORK_DIR/unauth-whapi.json"
UNAUTH_WHAPI_CODE="$(request_json POST "$SERVICE_URL/webhook/whapi" "$UNAUTH_WHAPI_JSON" \
  -H 'Content-Type: application/json' \
  --data '{"messages":[]}')"
if [[ "$UNAUTH_WHAPI_CODE" != "401" ]]; then
  echo "ERROR: expected /webhook/whapi without secret to return HTTP 401, got $UNAUTH_WHAPI_CODE" >&2
  exit 1
fi
require_json_field "$UNAUTH_WHAPI_JSON" "data.error === 'unauthorized_webhook'"
echo "SECURITY_PASS"

read -rsp "DEMO_API_KEY: " DEMO_TEST_KEY
echo
if [[ -z "$DEMO_TEST_KEY" ]]; then
  echo "ERROR: DEMO_API_KEY cannot be empty" >&2
  exit 64
fi
DEMO_HEADER_FILE="$WORK_DIR/demo-header"
umask 077
printf 'x-demo-key: %s\n' "$DEMO_TEST_KEY" > "$DEMO_HEADER_FILE"
chmod 600 "$DEMO_HEADER_FILE"
unset DEMO_TEST_KEY

DEMO_JSON="$WORK_DIR/demo.json"
DEMO_MESSAGE_ID="smoke-demo-${RUN_ID}"
DEMO_CODE="$(request_json POST "$SERVICE_URL/webhook" "$DEMO_JSON" \
  -H 'Content-Type: application/json' \
  -H "@${DEMO_HEADER_FILE}" \
  --data "{\"numero\":\"demo-cloud-smoke\",\"mensaje\":\"Necesito coordinar mantenimiento preventivo para una unidad demo en Mazatlan.\",\"message_id\":\"${DEMO_MESSAGE_ID}\"}")"
if [[ "$DEMO_CODE" != "200" ]]; then
  echo "ERROR: protected /webhook returned HTTP $DEMO_CODE" >&2
  exit 1
fi
require_json_field "$DEMO_JSON" "data.received === true"
MODE="$(json_field "$DEMO_JSON" "data.mode")"
if [[ "$MODE" != "gemini" ]]; then
  echo "ERROR: expected protected /webhook mode gemini" >&2
  exit 1
fi
echo "GEMINI_LIVE_PASS"

DUPLICATE_JSON="$WORK_DIR/duplicate.json"
DUPLICATE_CODE="$(request_json POST "$SERVICE_URL/webhook" "$DUPLICATE_JSON" \
  -H 'Content-Type: application/json' \
  -H "@${DEMO_HEADER_FILE}" \
  --data "{\"numero\":\"demo-cloud-smoke\",\"mensaje\":\"Necesito coordinar mantenimiento preventivo para una unidad demo en Mazatlan.\",\"message_id\":\"${DEMO_MESSAGE_ID}\"}")"
if [[ "$DUPLICATE_CODE" != "200" ]]; then
  echo "ERROR: duplicate /webhook returned HTTP $DUPLICATE_CODE" >&2
  exit 1
fi
require_json_field "$DUPLICATE_JSON" "data.duplicate === true"
echo "DEDUP_PASS"

EMERGENCY_JSON="$WORK_DIR/emergency.json"
EMERGENCY_CODE="$(request_json POST "$SERVICE_URL/webhook" "$EMERGENCY_JSON" \
  -H 'Content-Type: application/json' \
  -H "@${DEMO_HEADER_FILE}" \
  --data "{\"numero\":\"demo-cloud-emergency\",\"mensaje\":\"Hay olor fuerte a gas dentro de una unidad demo y todavia hay huespedes adentro.\",\"message_id\":\"smoke-emergency-${RUN_ID}\"}")"
if [[ "$EMERGENCY_CODE" != "200" ]]; then
  echo "ERROR: emergency /webhook returned HTTP $EMERGENCY_CODE" >&2
  exit 1
fi
require_json_field "$EMERGENCY_JSON" "data.requiresHuman === true"
echo "EMERGENCY_PASS"
