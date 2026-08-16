'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { createApplication } = require('../index')

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` })
    })
  })
}

test('si Gemini responde 429, el webhook todavía envía fallback por Whapi', async (t) => {
  const outbound = []
  const fetchImpl = async (url, options) => {
    if (url.includes('generativelanguage.googleapis.com')) {
      return {
        ok: false,
        status: 429,
        headers: { get() { return null } },
        async json() { return { error: { message: 'Please retry in 58s.' } } }
      }
    }
    if (url.includes('gate.whapi.cloud')) {
      outbound.push(JSON.parse(options.body))
      return { ok: true, status: 200, async json() { return { sent: true } } }
    }
    throw new Error(`URL inesperada: ${url}`)
  }
  const env = {
    GEMINI_API_KEY: 'fake-gemini',
    WHAPI_TOKEN: 'fake-whapi',
    WHAPI_CHANNEL_ID: 'channel-1',
    WHAPI_WEBHOOK_SECRET: 'test-secret'
  }
  const { app } = createApplication({ env, fetchImpl, logger: { info() {}, warn() {}, error() {} } })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await fetch(`${baseUrl}/webhook/whapi?secret=test-secret`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      channel_id: 'channel-1',
      messages: [{
        id: 'incoming-429',
        from_me: false,
        type: 'text',
        chat_id: '5216690000000@s.whatsapp.net',
        from: '5216690000000',
        from_name: 'Prospecto',
        text: { body: 'Necesito información' }
      }]
    })
  })
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.equal(body.results[0].sent, true)
  assert.equal(body.results[0].mode, 'fallback')
  assert.equal(outbound.length, 1)
  assert.match(outbound[0].body, /registrado/i)
})

test('rechaza llamadas al webhook que no traen el secreto configurado', async (t) => {
  const { app } = createApplication({
    env: { WHAPI_WEBHOOK_SECRET: 'required-secret' },
    fetchImpl: async () => { throw new Error('no debería llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await fetch(`${baseUrl}/webhook/whapi`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [] })
  })

  assert.equal(response.status, 401)
})

test('protege el endpoint manual de jueces cuando DEMO_API_KEY está configurada', async (t) => {
  const { app } = createApplication({
    env: { DEMO_API_KEY: 'judge-key' },
    fetchImpl: async () => { throw new Error('no debería llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await fetch(`${baseUrl}/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ numero: 'test', mensaje: 'hello' })
  })

  assert.equal(response.status, 401)
})
