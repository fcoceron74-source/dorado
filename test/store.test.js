'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const { createStore, SHEETS } = require('../src/store')

test('crea estructura de Sheets y conserva la conversación en memoria', async (t) => {
  const requests = []
  const authClient = {
    async request(options) {
      requests.push(options)
      if (options.url.includes('?fields=sheets.properties.title')) return { data: { sheets: [] } }
      if (options.url.includes("CONVERSACIONES") && options.url.includes('A2%3AC')) {
        return { data: { values: [] } }
      }
      if (options.method === 'GET') return { data: { values: [] } }
      return { data: {} }
    }
  }
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dorado-store-'))
  t.after(() => fs.rmSync(logDir, { recursive: true, force: true }))
  const store = createStore({
    spreadsheetId: 'sheet-test',
    logDir,
    authFactory: async () => authClient,
    logger: { info() {}, warn() {}, error() {} }
  })

  await store.initialize()
  const state = {
    updatedAt: '2026-08-09T12:00:00.000Z',
    chatId: 'chat-test',
    number: '521',
    stage: 'discovery',
    score: 30,
    primaryIntent: 'maintenance',
    secondaryIntents: [],
    urgency: 'normal',
    requiresHuman: false,
    humanReason: '',
    fields: {},
    missingFields: ['property'],
    messageCount: 1,
    pendingAi: false
  }
  await store.saveConversation(state)

  assert.deepEqual(await store.getConversation('chat-test'), state)
  const batchCreate = requests.find((request) => request.url.endsWith(':batchUpdate'))
  assert.equal(batchCreate.data.requests.length, Object.keys(SHEETS).length)
  assert.equal(requests.filter((request) => request.url.includes(':append')).length, 2)
  assert.equal(store.status().sheetsHealthy, true)
})
