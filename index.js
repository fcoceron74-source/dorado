/**
 * DORADO PLATFORM — Servidor Principal
 * =====================================
 * Entry point del servidor Express.
 *
 * NOTA: /api/propiedades devuelve datos vacíos hasta que Google Sheets esté
 * conectado. No hay datos hardcodeados — todo viene de la fuente real.
 *
 * Iniciar: node index.js
 * Producción: Cloud Run usa PORT=8080 automáticamente
 */

const express = require('express')
const dotenv = require('dotenv')
const path = require('path')
const fs = require('fs')

dotenv.config()

const app = express()
const PORT = process.env.PORT || 3000
// gemini-2.0-flash y variantes fijas dieron "quota exceeded, limit 0" con esta
// key (probado directamente contra la API, no es bug de este código) —
// gemini-flash-latest sí respondió real. Es un alias que Google mantiene
// apuntando al modelo flash vigente, así que no se rompe cada vez que
// retiran una versión específica. Verificado end-to-end el 2026-07-26.
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest'
const LOG_DIR = path.join(__dirname, 'logs')
const LOG_FILE = path.join(LOG_DIR, 'gemini_calls.log')

app.use(express.json())

// ─── GEMINI — llamada real, mínima, sin SDK (fetch nativo de Node 18+) ───
// Contexto fijo: asistente de preguntas básicas sobre propiedades.
// No conecta a Google Sheets todavía (SPREADSHEET_ID pendiente) — responde
// con lo que Gemini sabe de forma general, no inventa datos de propiedades
// reales que no existen en el sistema.
const SYSTEM_CONTEXT = `Eres el asistente de Dorado Platform, un sistema de gestión inmobiliaria en Mazatlán, México.
Respondes preguntas básicas sobre el servicio de gestión de propiedades (mantenimiento, dudas generales de renta/administración).
No inventes direcciones, precios ni disponibilidad de propiedades específicas — ese catálogo real todavía no está conectado.
Si preguntan por una propiedad específica, responde que un miembro del equipo la confirmará directamente.
Responde en español, breve y claro (máximo 3-4 líneas).`

async function askGemini(mensaje) {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no configurada')
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`
  const body = {
    contents: [{ parts: [{ text: `${SYSTEM_CONTEXT}\n\nPregunta del cliente: ${mensaje}` }] }]
  }
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) {
    const detalle = data?.error?.message || `HTTP ${resp.status}`
    throw new Error(`Gemini API error: ${detalle}`)
  }
  const texto = data?.candidates?.[0]?.content?.parts?.[0]?.text
  if (!texto) {
    throw new Error('Gemini respondió sin texto utilizable')
  }
  return texto.trim()
}

// Log real en disco — evidencia de uso de la API (timestamp + resultado),
// una línea JSON por llamada para que sea fácil de leer o parsear después.
function logGeminiCall(entry) {
  try {
    if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true })
    fs.appendFileSync(LOG_FILE, JSON.stringify({ timestamp: new Date().toISOString(), ...entry }) + '\n')
  } catch (err) {
    console.error('[LOG] No se pudo escribir gemini_calls.log:', err.message)
  }
}

// ─── HEALTH CHECK ───────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    plataforma: 'Dorado Platform',
    version: '1.0.0',
    status: 'activo',
    timestamp: new Date().toISOString(),
    env: {
      gemini_key_presente: !!process.env.GEMINI_API_KEY,
      sheets_id_presente: !!process.env.SPREADSHEET_ID,
      anthropic_key_presente: !!process.env.ANTHROPIC_API_KEY,
    },
    aviso: 'Datos reales pendientes de conexión con Google Sheets'
  })
})

// ─── PROPIEDADES — Datos reales desde Sheets (pendiente de conexión) ───
// BUG-001 FIX: No hay datos hardcodeados. La lista viene de Google Sheets.
// Mientras Sheets no esté conectado, retorna lista vacía con status claro.
app.get('/api/propiedades', (req, res) => {
  // TODO: Conectar con Google Sheets via setup_sheets.js
  // Una vez conectado, reemplazar este bloque con la llamada real al Sheet
  res.json({
    status: 'PENDIENTE_CONFIGURACION',
    mensaje: 'Lista de propiedades pendiente de conexión con Google Sheets (SPREADSHEET_ID en .env)',
    total: 0,
    propiedades: [],
    siguiente_paso: 'Ejecutar dorado_platform/sheets_setup/setup_sheets.js con GOOGLE_CREDENTIALS_PATH configurado'
  })
})

// ─── WEBHOOK — recibe mensaje, llama a Gemini de verdad, responde y loguea ───
// MVP explícito: solo preguntas básicas de propiedades vía Gemini. No hay
// bot_flow.py ni gemini_module.py — esta es la versión mínima end-to-end,
// no la reconstrucción completa del README viejo. Entrega/recepción real de
// WhatsApp (Whapi) todavía no está conectada — este endpoint ya funciona
// solo, listo para que Whapi lo llame cuando esté integrado.
app.post('/webhook', async (req, res) => {
  const { mensaje, numero } = req.body || {}
  if (!mensaje || !numero) {
    return res.status(400).json({ error: 'Faltan campos: mensaje, numero' })
  }
  console.log(`[WEBHOOK] Mensaje de ${numero}: ${mensaje}`)
  try {
    const respuesta = await askGemini(mensaje)
    logGeminiCall({ numero, mensaje, respuesta, ok: true })
    res.json({ recibido: true, numero, mensaje, respuesta, estado: 'OK' })
  } catch (err) {
    logGeminiCall({ numero, mensaje, error: err.message, ok: false })
    console.error('[GEMINI] Error:', err.message)
    res.status(502).json({ recibido: true, numero, mensaje, error: err.message, estado: 'ERROR_GEMINI' })
  }
})

// ─── STATUS DEL SISTEMA ─────────────────────────────
app.get('/api/status', (req, res) => {
  res.json({
    timestamp: new Date().toISOString(),
    componentes: {
      servidor: 'OK',
      whatsapp: 'PENDIENTE — Baileys/AgentKit no instalado',
      gemini: process.env.GEMINI_API_KEY ? 'KEY_PRESENTE' : 'SIN_KEY — Ver aistudio.google.com',
      google_sheets: process.env.SPREADSHEET_ID ? 'ID_PRESENTE — Faltan credentials' : 'SIN_CONFIGURAR',
      cloud_run: process.env.PORT === '8080' ? 'CLOUD_RUN' : 'LOCAL',
    },
    pasos_para_activar: [
      '1. Agregar GEMINI_API_KEY al .env (gratis en aistudio.google.com)',
      '2. Agregar ANTHROPIC_API_KEY al .env (console.anthropic.com)',
      '3. Descargar google-credentials.json desde Google Cloud Console',
      '4. Ejecutar: node dorado_platform/sheets_setup/setup_sheets.js',
      '5. Instalar WhatsApp AgentKit: git clone https://github.com/Hainrixz/whatsapp-agentkit.git',
      '6. Registrar en Devpost: devpost.com → proyecto XPRIZE'
    ]
  })
})

app.listen(PORT, () => {
  console.log(`\n╔══════════════════════════════════════════╗`)
  console.log(`║  DORADO PLATFORM — Puerto ${PORT}           ║`)
  console.log(`║  http://localhost:${PORT}                   ║`)
  console.log(`╚══════════════════════════════════════════╝\n`)
  console.log(`Health check: http://localhost:${PORT}/`)
  console.log(`Status:       http://localhost:${PORT}/api/status`)
  console.log(`Propiedades:  http://localhost:${PORT}/api/propiedades`)
  if (!process.env.GEMINI_API_KEY) {
    console.warn(`\n⚠  GEMINI_API_KEY no configurada. Ver .env.example\n`)
  }
})
