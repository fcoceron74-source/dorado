'use strict'

const fs = require('fs')
const path = require('path')

const SHEETS = {
  leads: {
    title: 'LEADS',
    headers: ['updated_at', 'chat_id', 'phone', 'language', 'stage', 'score', 'primary_intent', 'secondary_intents', 'urgency', 'requires_human', 'human_reason', 'fields_json', 'missing_fields', 'message_count']
  },
  conversations: {
    title: 'CONVERSACIONES',
    headers: ['updated_at', 'chat_id', 'state_json']
  },
  interactions: {
    title: 'INTERACCIONES',
    headers: ['timestamp', 'message_id', 'chat_id', 'phone', 'direction', 'message', 'reply', 'mode', 'intent', 'stage', 'score', 'ok', 'error_code']
  },
  followUps: {
    title: 'SEGUIMIENTO',
    headers: ['created_at', 'due_at', 'chat_id', 'phone', 'reason', 'status', 'message_id']
  },
  errors: {
    title: 'ERRORES_BOT',
    headers: ['timestamp', 'chat_id', 'phone', 'message_id', 'component', 'code', 'retry_after_seconds', 'detail']
  }
}

function safeJson(value) {
  try {
    return JSON.stringify(value ?? {})
  } catch {
    return '{}'
  }
}

function cell(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean' || typeof value === 'number') return value
  return String(value).slice(0, 45000)
}

function createStore({
  spreadsheetId = process.env.SPREADSHEET_ID,
  logDir = path.join(process.cwd(), 'logs'),
  logger = console,
  authFactory
} = {}) {
  const conversations = new Map()
  let sheetsClient = null
  let initialization = null
  let sheetsHealthy = false
  let lastSheetsError = ''

  function writeEvidence(type, payload) {
    try {
      if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true })
      fs.appendFileSync(
        path.join(logDir, 'dorado_events.log'),
        `${safeJson({ timestamp: new Date().toISOString(), type, ...payload })}\n`
      )
    } catch (error) {
      logger.warn?.(`[STORE] No se pudo escribir evidencia local: ${error.message}`)
    }
  }

  async function getAuthClient() {
    if (authFactory) return authFactory()
    // Se carga solo cuando SPREADSHEET_ID existe. Así el fallback local sigue
    // funcionando aun si Sheets no está configurado.
    const { GoogleAuth } = require('google-auth-library')
    const auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/spreadsheets']
    })
    return auth.getClient()
  }

  function sheetsUrl(suffix = '') {
    return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}${suffix}`
  }

  function valueRangeUrl(range, action = '') {
    return sheetsUrl(`/values/${encodeURIComponent(range)}${action}`)
  }

  async function sheetsRequest({ method = 'GET', url, data }) {
    const response = await sheetsClient.request({ method, url, data })
    return response.data || {}
  }

  async function initializeSheets() {
    if (!spreadsheetId) return null
    if (initialization) return initialization

    initialization = (async () => {
      try {
        sheetsClient = await getAuthClient()
        const metadata = await sheetsRequest({
          url: `${sheetsUrl()}?fields=sheets.properties.title`
        })
        const existing = new Set(
          (metadata.sheets || []).map((sheet) => sheet.properties?.title).filter(Boolean)
        )
        const requests = Object.values(SHEETS)
          .filter(({ title }) => !existing.has(title))
          .map(({ title }) => ({ addSheet: { properties: { title } } }))

        if (requests.length) {
          await sheetsRequest({
            method: 'POST',
            url: sheetsUrl(':batchUpdate'),
            data: { requests }
          })
        }

        for (const definition of Object.values(SHEETS)) {
          const header = await sheetsRequest({
            url: valueRangeUrl(`'${definition.title}'!1:1`)
          })
          if (!(header.values || []).length) {
            await sheetsRequest({
              method: 'PUT',
              url: `${valueRangeUrl(`'${definition.title}'!A1`)}?valueInputOption=RAW`,
              data: { values: [definition.headers] }
            })
          }
        }

        const savedStates = await sheetsRequest({
          url: valueRangeUrl(`'${SHEETS.conversations.title}'!A2:C`)
        })
        for (const row of savedStates.values || []) {
          const chatId = row[1]
          if (!chatId || !row[2]) continue
          try {
            conversations.set(chatId, JSON.parse(row[2]))
          } catch {
            // Una fila dañada no debe impedir que el bot atienda.
          }
        }

        sheetsHealthy = true
        lastSheetsError = ''
        logger.info?.('[STORE] Google Sheets conectado')
        return sheetsClient
      } catch (error) {
        sheetsHealthy = false
        lastSheetsError = error.message
        initialization = null
        logger.error?.(`[STORE] Sheets no disponible; se mantiene memoria local: ${error.message}`)
        throw error
      }
    })()

    return initialization
  }

  async function appendRows(definition, rows) {
    if (!spreadsheetId || !rows.length) return false
    try {
      await initializeSheets()
      await sheetsRequest({
        method: 'POST',
        url: `${valueRangeUrl(`'${definition.title}'!A:A`, ':append')}?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        data: { values: rows.map((row) => row.map(cell)) }
      })
      sheetsHealthy = true
      lastSheetsError = ''
      return true
    } catch (error) {
      sheetsHealthy = false
      lastSheetsError = error.message
      writeEvidence('sheets_write_error', { sheet: definition.title, error: error.message })
      return false
    }
  }

  async function getConversation(chatId) {
    if (!conversations.has(chatId) && spreadsheetId) {
      try {
        await initializeSheets()
      } catch {
        // La conversación continuará en memoria y el motor enviará fallback.
      }
    }
    return conversations.get(chatId) || null
  }

  async function saveConversation(state) {
    conversations.set(state.chatId, state)
    writeEvidence('conversation', {
      chatId: state.chatId,
      stage: state.stage,
      score: state.score,
      intent: state.primaryIntent,
      mode: state.pendingAi ? 'fallback' : 'gemini'
    })

    await Promise.all([
      appendRows(SHEETS.conversations, [[state.updatedAt, state.chatId, safeJson(state)]]),
      appendRows(SHEETS.leads, [[
        state.updatedAt,
        state.chatId,
        state.number,
        state.language,
        state.stage,
        state.score,
        state.primaryIntent,
        (state.secondaryIntents || []).join(','),
        state.urgency,
        state.requiresHuman,
        state.humanReason,
        safeJson(state.fields),
        (state.missingFields || []).join(','),
        state.messageCount
      ]])
    ])
  }

  async function appendInteraction(event) {
    writeEvidence('interaction', {
      messageId: event.messageId,
      chatId: event.chatId,
      mode: event.mode,
      intent: event.intent,
      stage: event.stage,
      score: event.score,
      ok: event.ok,
      errorCode: event.errorCode || ''
    })
    await appendRows(SHEETS.interactions, [[
      event.timestamp,
      event.messageId,
      event.chatId,
      event.number,
      event.direction || 'inbound',
      event.message,
      event.reply,
      event.mode,
      event.intent,
      event.stage,
      event.score,
      event.ok,
      event.errorCode || ''
    ]])
  }

  async function appendFollowUp(item) {
    await appendRows(SHEETS.followUps, [[
      item.createdAt,
      item.dueAt,
      item.chatId,
      item.number,
      item.reason,
      item.status || 'pending',
      item.messageId
    ]])
  }

  async function appendError(item) {
    writeEvidence('bot_error', {
      chatId: item.chatId,
      messageId: item.messageId,
      component: item.component,
      code: item.code,
      retryAfterSeconds: item.retryAfterSeconds,
      detail: item.detail
    })
    await appendRows(SHEETS.errors, [[
      item.timestamp,
      item.chatId,
      item.number,
      item.messageId,
      item.component,
      item.code,
      item.retryAfterSeconds,
      item.detail
    ]])
  }

  function status() {
    return {
      mode: spreadsheetId ? 'memory+google_sheets' : 'memory_only',
      spreadsheetConfigured: Boolean(spreadsheetId),
      sheetsHealthy: spreadsheetId ? sheetsHealthy : null,
      cachedConversations: conversations.size,
      lastError: lastSheetsError ? lastSheetsError.slice(0, 180) : ''
    }
  }

  return {
    appendError,
    appendFollowUp,
    appendInteraction,
    getConversation,
    initialize: initializeSheets,
    saveConversation,
    status
  }
}

module.exports = {
  SHEETS,
  createStore
}
