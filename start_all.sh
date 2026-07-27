#!/bin/bash
# ═══════════════════════════════════════════════════════════════
# DORADO PLATFORM — start_all.sh
# Levanta todos los servicios del proyecto
# Uso: bash start_all.sh
# ═══════════════════════════════════════════════════════════════

set -e  # Detener si algo falla

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║       DORADO PLATFORM — INICIO           ║"
echo "╚══════════════════════════════════════════╝"
echo ""

# ─── Verificar .env ───────────────────────────────────────────
if [ ! -f ".env" ]; then
  echo "❌ ERROR: .env no encontrado"
  echo "   Copia .env.example → .env y llena los valores"
  exit 1
fi

# ─── Cargar variables ─────────────────────────────────────────
export $(cat .env | grep -v '#' | grep -v '^$' | xargs)
echo "✅ Variables de entorno cargadas"

# ─── Verificar dependencias Node ──────────────────────────────
if [ ! -d "node_modules" ]; then
  echo "📦 Instalando dependencias Node.js..."
  npm install
fi

# ─── Verificar dependencias Python ────────────────────────────
if ! python3 -c "import google.generativeai" 2>/dev/null; then
  echo "📦 Instalando dependencias Python..."
  pip install -r dorado_platform/requirements.txt --break-system-packages --quiet
fi

# ─── Verificar GEMINI_API_KEY ─────────────────────────────────
if [ -z "$GEMINI_API_KEY" ]; then
  echo "⚠  ADVERTENCIA: GEMINI_API_KEY no configurada"
  echo "   Gemini no funcionará. Ver .env.example"
fi

echo ""
echo "─────────────────────────────────────────────"
echo " Iniciando servicios..."
echo "─────────────────────────────────────────────"

# ─── Servidor Express (en background) ────────────────────────
echo "▶ Servidor Express → http://localhost:${PORT:-3000}"
node index.js &
NODE_PID=$!

# ─── Test rápido de Gemini (si hay API key) ──────────────────
if [ -n "$GEMINI_API_KEY" ]; then
  echo "▶ Test Gemini API..."
  python3 dorado_platform/gemini/gemini_module.py || echo "⚠  Gemini test falló — revisar API key"
fi

# ─── Baileys (solo si node_modules de baileys existe) ─────────
BAILEYS_DIR="dorado_platform/baileys"
if [ -d "$BAILEYS_DIR/node_modules" ]; then
  echo "▶ Baileys WhatsApp monitor..."
  node $BAILEYS_DIR/baileys_monitor.js &
  BAILEYS_PID=$!
else
  echo "⚠  Baileys no instalado. Ejecutar: cd $BAILEYS_DIR && npm install"
fi

echo ""
echo "═══════════════════════════════════════════════"
echo "✅ Dorado Platform corriendo"
echo "   Health:    http://localhost:${PORT:-3000}/"
echo "   Status:    http://localhost:${PORT:-3000}/api/status"
echo "   Logs:      dorado_platform/gemini/logs/gemini_calls.log"
echo ""
echo "   Para detener: Ctrl+C"
echo "═══════════════════════════════════════════════"

# Esperar a que todos los procesos terminen
wait $NODE_PID
