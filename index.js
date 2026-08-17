'use strict'

/**
 * DORADO PLATFORM — Sofia Lead Engine
 * WhatsApp/Whapi -> Gemini estructurado -> reglas -> memoria/Sheets -> respuesta.
 */

const crypto = require('crypto')
const express = require('express')
const dotenv = require('dotenv')

const { createGeminiClient } = require('./src/gemini-client')
const { loadKnowledge } = require('./src/knowledge')
const { cleanString } = require('./src/lead-logic')
const { createSofiaEngine } = require('./src/sofia-engine')
const { createStore } = require('./src/store')

dotenv.config({ quiet: true })

const WHAPI_SEND_URL = 'https://gate.whapi.cloud/messages/text'

function maskIdentifier(value) {
  const text = String(value || '')
  return text.length <= 4 ? '****' : `***${text.slice(-4)}`
}

function normalizeDestination(value) {
  const destination = cleanString(value, 200)
  if (!destination || destination.includes('@')) return destination
  return `${destination.replace(/\D/g, '')}@s.whatsapp.net`
}

function validateWebhookSecret(req, expectedSecret) {
  const expected = String(expectedSecret || '').trim()
  if (!expected) return false
  const received = String(req.query?.secret || req.get('x-dorado-webhook-secret') || '')
  if (!received) return false
  const expectedBuffer = Buffer.from(expected, 'utf8')
  const receivedBuffer = Buffer.from(received, 'utf8')
  if (receivedBuffer.length !== expectedBuffer.length) return false
  return crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
}

function validateDemoKey(req, expectedKey) {
  const expected = String(expectedKey || '').trim()
  if (!expected) return false
  const received = String(req.query?.demo_key || req.get('x-demo-key') || '')
  if (!received) return false
  const expectedBuffer = Buffer.from(expected, 'utf8')
  const receivedBuffer = Buffer.from(received, 'utf8')
  if (receivedBuffer.length !== expectedBuffer.length) return false
  return crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
}

function isConfiguredSecret(value) {
  return Boolean(String(value || '').trim())
}

function normalizeWhapiPayload(body) {
  const rawMessages = Array.isArray(body?.messages) ? body.messages.slice(0, 10) : []
  if (!rawMessages.length) {
    return [{ skip: true, reason: 'event_without_messages' }]
  }

  return rawMessages.map((msg) => {
    if (msg?.from_me) return { skip: true, reason: 'own_message_echo' }
    if (msg?.type !== 'text') return { skip: true, reason: 'unsupported_message_type' }
    const chatId = cleanString(msg.chat_id, 200)
    if (!chatId || chatId.endsWith('@g.us')) return { skip: true, reason: 'group_or_missing_chat' }
    const message = cleanString(msg.text?.body, 4000)
    if (!message) return { skip: true, reason: 'empty_message' }

    return {
      skip: false,
      chatId,
      number: cleanString(chatId.split('@')[0] || msg.from, 80),
      message,
      messageId: cleanString(msg.id, 200),
      fromName: cleanString(msg.from_name, 100)
    }
  })
}

async function sendWhapiMessage(chatId, body, { token = process.env.WHAPI_TOKEN, fetchImpl = global.fetch } = {}) {
  if (!token) throw Object.assign(new Error('WHAPI_TOKEN no configurada'), { code: 'WHAPI_NOT_CONFIGURED' })
  const destination = normalizeDestination(chatId)
  if (!destination) throw Object.assign(new Error('Destino de WhatsApp vacío'), { code: 'WHAPI_INVALID_DESTINATION' })

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetchImpl(WHAPI_SEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ to: destination, body: cleanString(body, 3500) }),
      signal: controller.signal
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      const error = new Error(`Whapi rechazó el envío (HTTP ${response.status})`)
      error.code = response.status === 429 ? 'WHAPI_RATE_LIMIT' : 'WHAPI_SEND_FAILED'
      error.status = response.status
      throw error
    }
    return data
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw Object.assign(new Error('Whapi excedió el tiempo de espera'), { code: 'WHAPI_TIMEOUT' })
    }
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

function createApplication({ env = process.env, fetchImpl = global.fetch, logger = console } = {}) {
  const app = express()
  app.use(express.json({ limit: '256kb' }))

  const knowledge = loadKnowledge()
  const store = createStore({ spreadsheetId: env.SPREADSHEET_ID, logger })
  const gemini = createGeminiClient({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL || 'gemini-flash-latest',
    knowledge,
    fetchImpl
  })
  const engine = createSofiaEngine({ gemini, store })

  app.get('/', (req, res) => {
    res.json({
      platform: 'Dorado Platform',
      service: 'Sofia Lead Engine',
      version: '2.1.0',
      status: 'active',
      timestamp: new Date().toISOString()
    })
  })

  app.get('/api/status', (req, res) => {
    const storage = store.status()
    const geminiConfigured = isConfiguredSecret(env.GEMINI_API_KEY)
    const manualDemoConfigured = Boolean(geminiConfigured && isConfiguredSecret(env.DEMO_API_KEY))
    const webhookProtectionConfigured = isConfiguredSecret(env.WHAPI_WEBHOOK_SECRET)
    const whapiTransportConfigured = Boolean(geminiConfigured && isConfiguredSecret(env.WHAPI_TOKEN) && webhookProtectionConfigured)
    const humanAlertConfigured = Boolean(whapiTransportConfigured && isConfiguredSecret(env.ALERT_CHAT_ID))
    const deploymentHardened = Boolean(geminiConfigured && isConfiguredSecret(env.DEMO_API_KEY) && webhookProtectionConfigured)
    res.json({
      timestamp: new Date().toISOString(),
      components: {
        server: 'OK',
        whatsapp: isConfiguredSecret(env.WHAPI_TOKEN) ? 'TOKEN_PRESENT' : 'NOT_CONFIGURED',
        webhookSecret: isConfiguredSecret(env.WHAPI_WEBHOOK_SECRET) ? 'CONFIGURED' : 'NOT_CONFIGURED',
        demoAccess: isConfiguredSecret(env.DEMO_API_KEY) ? 'PROTECTED' : 'NOT_CONFIGURED',
        gemini: isConfiguredSecret(env.GEMINI_API_KEY) ? 'KEY_PRESENT' : 'FALLBACK_ONLY',
        geminiModel: env.GEMINI_MODEL || 'gemini-flash-latest',
        persistence: storage,
        runtime: env.K_SERVICE ? 'CLOUD_RUN' : 'LOCAL'
      },
      configuration: {
        geminiConfigured,
        manualDemoConfigured,
        webhookProtectionConfigured,
        whapiTransportConfigured,
        humanAlertConfigured,
        deploymentHardened
      },
      webhookPath: '/webhook/whapi (POST)',
      operational: manualDemoConfigured || whapiTransportConfigured
    })
  })

  app.get('/api/propiedades', (req, res) => {
    res.json({
      status: 'CATALOG_NOT_CONNECTED',
      total: 0,
      properties: [],
      message: 'No se publican precios ni disponibilidad hasta conectar una fuente autorizada.'
    })
  })

  // Prueba del motor sin enviar WhatsApp. También entrega fallback HTTP 200
  // si Gemini falla, para que sea fácil validar resiliencia desde PowerShell.
  app.post('/webhook', async (req, res) => {
    if (!isConfiguredSecret(env.DEMO_API_KEY)) {
      return res.status(503).json({ received: false, error: 'demo_not_configured' })
    }
    if (!validateDemoKey(req, env.DEMO_API_KEY)) {
      return res.status(401).json({ received: false, error: 'unauthorized_demo' })
    }
    const message = cleanString(req.body?.mensaje, 4000)
    const number = cleanString(req.body?.numero, 80)
    if (!message || !number) {
      return res.status(400).json({ error: 'Faltan campos: mensaje, numero' })
    }

    const result = await engine.processMessage({
      chatId: `manual:${number}`,
      number,
      message,
      messageId: cleanString(req.body?.message_id, 200),
      fromName: cleanString(req.body?.nombre, 100)
    })

    return res.json({
      received: true,
      duplicate: Boolean(result.duplicate),
      reply: result.reply || '',
      mode: result.mode || 'duplicate',
      stage: result.state?.stage || '',
      score: result.state?.score ?? null,
      requiresHuman: Boolean(result.requiresHuman)
    })
  })

  app.post('/webhook/whapi', async (req, res) => {
    if (!isConfiguredSecret(env.WHAPI_WEBHOOK_SECRET)) {
      return res.status(503).json({ received: false, error: 'webhook_not_configured' })
    }
    if (!validateWebhookSecret(req, env.WHAPI_WEBHOOK_SECRET)) {
      return res.status(401).json({ received: false, error: 'unauthorized_webhook' })
    }

    const expectedChannel = cleanString(env.WHAPI_CHANNEL_ID, 100)
    if (expectedChannel && req.body?.channel_id && req.body.channel_id !== expectedChannel) {
      return res.status(200).json({ received: true, ignored: true, reason: 'unexpected_channel' })
    }

    const normalizedMessages = normalizeWhapiPayload(req.body)
    const results = []

    for (const inbound of normalizedMessages) {
      if (inbound.skip) {
        results.push({ ignored: true, reason: inbound.reason })
        continue
      }

      logger.info?.(`[WHAPI] Mensaje recibido de ${maskIdentifier(inbound.number)}`)
      try {
        const result = await engine.processMessage(inbound)
        if (result.duplicate) {
          results.push({ messageId: inbound.messageId, duplicate: true })
          continue
        }

        await sendWhapiMessage(inbound.chatId, result.reply, {
          token: env.WHAPI_TOKEN,
          fetchImpl
        })

        if (result.requiresHuman && result.alertSummary && env.ALERT_CHAT_ID) {
          try {
            await sendWhapiMessage(env.ALERT_CHAT_ID, result.alertSummary, {
              token: env.WHAPI_TOKEN,
              fetchImpl
            })
          } catch (alertError) {
            await store.appendError({
              timestamp: new Date().toISOString(),
              chatId: inbound.chatId,
              number: inbound.number,
              messageId: inbound.messageId,
              component: 'human_alert',
              code: alertError.code || 'ALERT_SEND_FAILED',
              retryAfterSeconds: 0,
              detail: alertError.message
            })
          }
        }

        logger.info?.(`[WHAPI] Respuesta ${result.mode} enviada a ${maskIdentifier(inbound.number)}`)
        results.push({
          messageId: inbound.messageId,
          sent: true,
          mode: result.mode,
          stage: result.state.stage,
          score: result.state.score,
          requiresHuman: result.requiresHuman
        })
      } catch (error) {
        logger.error?.(`[WHAPI] No se pudo enviar respuesta a ${maskIdentifier(inbound.number)}: ${error.code || error.message}`)
        await store.appendError({
          timestamp: new Date().toISOString(),
          chatId: inbound.chatId,
          number: inbound.number,
          messageId: inbound.messageId,
          component: 'whapi',
          code: error.code || 'WHAPI_ERROR',
          retryAfterSeconds: 0,
          detail: error.message
        })
        results.push({ messageId: inbound.messageId, sent: false, error: error.code || 'WHAPI_ERROR' })
      }
    }

    // Siempre 200 después de autenticar: evita reintentos que dupliquen
    // respuestas. El resultado operativo queda en Sheets y logs.
    return res.status(200).json({ received: true, results })
  })

  app.use((error, req, res, next) => {
    if (error instanceof SyntaxError && 'body' in error) {
      return res.status(400).json({ error: 'invalid_json' })
    }
    logger.error?.(`[SERVER] ${error.message}`)
    return res.status(500).json({ error: 'internal_error' })
  })

  return { app, engine, store }
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000
  const { app, store } = createApplication()
  app.listen(port, () => {
    console.log(`DORADO Sofia Lead Engine activo en puerto ${port}`)
    console.log(`Status: http://localhost:${port}/api/status`)
    if (!process.env.WHAPI_TOKEN) console.warn('WHAPI_TOKEN no configurada')
    if (!process.env.GEMINI_API_KEY) console.warn('GEMINI_API_KEY no configurada: se usará fallback')
  })
  store.initialize().catch(() => {})
}

module.exports = {
  createApplication,
  isConfiguredSecret,
  normalizeWhapiPayload,
  sendWhapiMessage,
  validateDemoKey,
  validateWebhookSecret
}
