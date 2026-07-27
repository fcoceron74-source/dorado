# Dorado Platform

**AI-Powered Property Management for Mazatlán, México**
*XPRIZE Google AI Submission — 2026*

---

## ¿Qué es esto?

Dorado es un sistema de gestión inmobiliaria impulsado por **Gemini AI** que opera a través de WhatsApp. Permite a propietarios y gestores de propiedades en México automatizar: respuesta a clientes, cotizaciones de mantenimiento, calificación de leads y reportes mensuales.

**Stack:** Python 3.11 + Node.js + Gemini 1.5 Flash + WhatsApp + Google Sheets + Cloud Run

---

## Estructura del proyecto

```
airbnb-agent/
├── index.js              ← Servidor Express (entry point)
├── start_all.sh          ← Levanta todos los servicios
├── .env.example          ← Plantilla de variables de entorno
├── .gitignore
├── package.json
└── dorado_platform/
    ├── bot/
    │   └── bot_flow.py           ← Sofia: lógica de conversación WhatsApp
    ├── gemini/
    │   ├── gemini_module.py      ← 5 funciones de Gemini API (requisito XPRIZE)
    │   └── logs/
    │       └── gemini_calls.log  ← Evidencia de uso de API
    ├── reports/
    │   └── generar_reporte.py    ← Generador de reportes Excel
    ├── outreach/
    │   └── outreach.js           ← Templates de mensajes WhatsApp
    ├── sheets_setup/
    │   └── setup_sheets.js       ← Conexión con Google Sheets CRM
    ├── baileys/
    │   └── baileys_monitor.js    ← Monitor de grupos WhatsApp
    ├── knowledge/                ← Base de conocimiento del bot
    └── integration/
        └── test_completo.py      ← Tests de integración
```

---

## Setup en 5 pasos

### 1. Clonar el repo
```bash
git clone https://github.com/[tu-usuario]/dorado-platform.git
cd dorado-platform
```

### 2. Instalar dependencias
```bash
# Node.js
npm install

# Python
pip install -r dorado_platform/requirements.txt --break-system-packages
```

### 3. Configurar variables de entorno
```bash
cp .env.example .env
# Editar .env y llenar los valores:
# - GEMINI_API_KEY (gratis en aistudio.google.com)
# - ANTHROPIC_API_KEY (console.anthropic.com)
# - SPREADSHEET_ID (ID de tu Google Sheet)
# - GOOGLE_CREDENTIALS_PATH (credenciales de Google Cloud)
```

### 4. Verificar Gemini
```bash
python3 dorado_platform/gemini/gemini_module.py
# Debe clasificar mensajes y generar cotizaciones.
# Log guardado en: dorado_platform/gemini/logs/gemini_calls.log
```

### 5. Iniciar el servidor
```bash
# Opción A: Un solo comando
bash start_all.sh

# Opción B: Solo el servidor
node index.js
# → http://localhost:3000/api/status
```

---

## Funciones de Gemini API

| Función | Descripción | Output |
|---|---|---|
| `clasificar_mensaje()` | Clasifica mensajes WhatsApp entrantes | tipo, urgencia, idioma, es_lead_real |
| `generar_cotizacion()` | Estima costo de mantenimiento | precio_min, precio_max, tiempo, mensaje_cliente |
| `calificar_lead()` | Score 1-10 de intención de compra/renta | score, razón, siguiente_acción |
| `generar_resumen_reporte()` | Narrativa mensual para propietarios | mensaje de WhatsApp personalizado |
| `generar_descripcion_propiedad()` | Copy para portales y redes | título, descripción ES/EN, hashtags |

Cada llamada queda logueada en `gemini_calls.log` con timestamp y resultado.

---

## Endpoints

| Endpoint | Método | Descripción |
|---|---|---|
| `/` | GET | Health check + estado de variables |
| `/api/status` | GET | Estado de todos los componentes |
| `/api/propiedades` | GET | Lista de propiedades (requiere Google Sheets) |
| `/webhook` | POST | Recibe mensajes de WhatsApp |

---

## Variables de entorno requeridas

Ver `.env.example` para la lista completa. Las críticas:

| Variable | Dónde obtenerla | Requerida para |
|---|---|---|
| `GEMINI_API_KEY` | aistudio.google.com | Gemini / XPRIZE |
| `ANTHROPIC_API_KEY` | console.anthropic.com | WhatsApp AgentKit |
| `SPREADSHEET_ID` | URL de tu Google Sheet | CRM / Reportes |
| `GOOGLE_CREDENTIALS_PATH` | Google Cloud Console | Google Sheets API |

---

## Deploy en Cloud Run

```bash
# Requiere gcloud CLI instalado y proyecto en Google Cloud
gcloud run deploy dorado-platform \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=$GEMINI_API_KEY
```

El servidor escucha automáticamente en `PORT=8080` cuando está en Cloud Run.

---

## Tests

```bash
python3 dorado_platform/integration/test_completo.py
```

Prueba: bot_flow, reporte Excel, Gemini API, Google Sheets (si está configurado).

---

## XPRIZE — Evidencia

- **Logs de Gemini API:** `dorado_platform/gemini/logs/gemini_calls.log`
- **Reporte real:** `reporte_Cristal_Bay_1301_mayo_2026.xlsx`
- **Narrativa Devpost:** `XPRIZE_DEVPOST_DRAFT.md`

---

## Equipo

- **Paco C.** — Fundador, estrategia, negocio
- **Jacke** — Desarrollo, deployment
- **Omar / Luis** — Operaciones de campo

---

*Mazatlán, Sinaloa, México | 2026*
