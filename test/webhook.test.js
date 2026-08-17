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

async function postJson(url, body, headers = {}) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  })
}

test('si Gemini responde 429, el webhook todavia envia fallback por Whapi', async (t) => {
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

  const response = await postJson(`${baseUrl}/webhook/whapi?secret=test-secret`, {
    channel_id: 'channel-1',
    messages: [{
      id: 'incoming-429',
      from_me: false,
      type: 'text',
      chat_id: '5216690000000@s.whatsapp.net',
      from: '5216690000000',
      from_name: 'Prospecto',
      text: { body: 'Necesito informacion' }
    }]
  })
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.equal(body.results[0].sent, true)
  assert.equal(body.results[0].mode, 'fallback')
  assert.equal(outbound.length, 1)
  assert.match(outbound[0].body, /registrado/i)
})

test('rechaza llamadas al webhook Whapi que no traen el secreto configurado', async (t) => {
  const { app } = createApplication({
    env: { WHAPI_WEBHOOK_SECRET: 'required-secret' },
    fetchImpl: async () => { throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook/whapi`, { messages: [] })
  const body = await response.json()

  assert.equal(response.status, 401)
  assert.deepEqual(body, { received: false, error: 'unauthorized_webhook' })
})

test('protege el endpoint manual de jueces cuando DEMO_API_KEY esta configurada', async (t) => {
  const { app } = createApplication({
    env: { DEMO_API_KEY: 'judge-key' },
    fetchImpl: async () => { throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook`, { numero: 'test', mensaje: 'hello' })
  const body = await response.json()

  assert.equal(response.status, 401)
  assert.deepEqual(body, { received: false, error: 'unauthorized_demo' })
})

test('falla cerrado si el endpoint manual no tiene DEMO_API_KEY en servidor', async (t) => {
  let fetchCalls = 0
  const { app } = createApplication({
    env: {},
    fetchImpl: async () => { fetchCalls += 1; throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook`, {
    numero: 'demo-missing-server-key',
    mensaje: 'Necesito mantenimiento',
    message_id: 'missing-demo-key-001'
  })
  const body = await response.json()

  assert.equal(response.status, 503)
  assert.deepEqual(body, { received: false, error: 'demo_not_configured' })
  assert.equal(fetchCalls, 0)
})

test('rechaza llave demo incorrecta sin llamar Gemini', async (t) => {
  let fetchCalls = 0
  const { app } = createApplication({
    env: { DEMO_API_KEY: 'judge-key' },
    fetchImpl: async () => { fetchCalls += 1; throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook`, {
    numero: 'demo-wrong-key',
    mensaje: 'Necesito mantenimiento',
    message_id: 'wrong-demo-key-001'
  }, { 'x-demo-key': 'wrong-key' })
  const body = await response.json()

  assert.equal(response.status, 401)
  assert.deepEqual(body, { received: false, error: 'unauthorized_demo' })
  assert.equal(fetchCalls, 0)
})

test('rechaza demo key con misma longitud de caracteres y distinta longitud UTF-8 sin 500', async (t) => {
  let fetchCalls = 0
  const expected = 'a'.repeat(32)
  const received = `é${'a'.repeat(31)}`
  const { app } = createApplication({
    env: { DEMO_API_KEY: expected },
    fetchImpl: async () => { fetchCalls += 1; throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook?demo_key=${encodeURIComponent(received)}`, {
    numero: 'demo-unicode-byte-mismatch',
    mensaje: 'Necesito mantenimiento',
    message_id: 'unicode-byte-mismatch-demo-001'
  })
  const body = await response.json()

  assert.equal(response.status, 401)
  assert.deepEqual(body, { received: false, error: 'unauthorized_demo' })
  assert.equal(fetchCalls, 0)
})

test('acepta demo key Unicode exacta', async (t) => {
  let fetchCalls = 0
  const unicodeSecret = `é${'a'.repeat(31)}`
  const { app } = createApplication({
    env: { DEMO_API_KEY: unicodeSecret },
    fetchImpl: async () => { fetchCalls += 1; throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook?demo_key=${encodeURIComponent(unicodeSecret)}`, {
    numero: 'demo-unicode-exact',
    mensaje: 'Necesito mantenimiento preventivo',
    message_id: 'unicode-exact-demo-001'
  })
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.equal(body.received, true)
  assert.equal(fetchCalls, 0)
})

test('falla cerrado si Whapi no tiene WHAPI_WEBHOOK_SECRET en servidor', async (t) => {
  let fetchCalls = 0
  const { app } = createApplication({
    env: { GEMINI_API_KEY: 'fake-gemini', WHAPI_TOKEN: 'fake-whapi' },
    fetchImpl: async () => { fetchCalls += 1; throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook/whapi`, { messages: [] })
  const body = await response.json()

  assert.equal(response.status, 503)
  assert.deepEqual(body, { received: false, error: 'webhook_not_configured' })
  assert.equal(fetchCalls, 0)
})

test('rechaza secreto Whapi incorrecto sin llamar Gemini ni Whapi', async (t) => {
  let fetchCalls = 0
  const { app } = createApplication({
    env: { GEMINI_API_KEY: 'fake-gemini', WHAPI_TOKEN: 'fake-whapi', WHAPI_WEBHOOK_SECRET: 'required-secret' },
    fetchImpl: async () => { fetchCalls += 1; throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook/whapi`, { messages: [] }, {
    'x-dorado-webhook-secret': 'wrong-secret'
  })
  const body = await response.json()

  assert.equal(response.status, 401)
  assert.deepEqual(body, { received: false, error: 'unauthorized_webhook' })
  assert.equal(fetchCalls, 0)
})

test('rechaza secreto Whapi con misma longitud de caracteres y distinta longitud UTF-8 sin 500', async (t) => {
  let fetchCalls = 0
  const expected = 'a'.repeat(32)
  const received = `é${'a'.repeat(31)}`
  const { app } = createApplication({
    env: { GEMINI_API_KEY: 'fake-gemini', WHAPI_TOKEN: 'fake-whapi', WHAPI_WEBHOOK_SECRET: expected },
    fetchImpl: async () => { fetchCalls += 1; throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook/whapi?secret=${encodeURIComponent(received)}`, { messages: [] })
  const body = await response.json()

  assert.equal(response.status, 401)
  assert.deepEqual(body, { received: false, error: 'unauthorized_webhook' })
  assert.equal(fetchCalls, 0)
})

test('acepta secreto Whapi Unicode exacto', async (t) => {
  let fetchCalls = 0
  const unicodeSecret = `é${'a'.repeat(31)}`
  const { app } = createApplication({
    env: { WHAPI_WEBHOOK_SECRET: unicodeSecret },
    fetchImpl: async () => { fetchCalls += 1; throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const response = await postJson(`${baseUrl}/webhook/whapi?secret=${encodeURIComponent(unicodeSecret)}`, { messages: [] })
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.equal(body.received, true)
  assert.equal(body.results[0].ignored, true)
  assert.equal(fetchCalls, 0)
})

test('status no marca operativo solo con WHAPI_TOKEN', async (t) => {
  const { app } = createApplication({
    env: { GEMINI_API_KEY: 'fake-gemini', WHAPI_TOKEN: 'fake-whapi' },
    fetchImpl: async () => { throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const body = await fetch(`${baseUrl}/api/status`).then((response) => response.json())

  assert.equal(body.components.whatsapp, 'TOKEN_PRESENT')
  assert.equal(body.components.webhookSecret, 'NOT_CONFIGURED')
  assert.equal(body.configuration.manualDemoConfigured, false)
  assert.equal(body.configuration.webhookProtectionConfigured, false)
  assert.equal(body.configuration.whapiTransportConfigured, false)
  assert.equal(body.configuration.deploymentHardened, false)
  assert.equal(body.operational, false)
})

test('status marca listo judge demo con Gemini y DEMO_API_KEY', async (t) => {
  const { app } = createApplication({
    env: { GEMINI_API_KEY: 'fake-gemini', DEMO_API_KEY: 'judge-key' },
    fetchImpl: async () => { throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const body = await fetch(`${baseUrl}/api/status`).then((response) => response.json())

  assert.equal(body.components.demoAccess, 'PROTECTED')
  assert.equal(body.configuration.manualDemoConfigured, true)
  assert.equal(body.configuration.webhookProtectionConfigured, false)
  assert.equal(body.configuration.whapiTransportConfigured, false)
  assert.equal(body.configuration.deploymentHardened, false)
  assert.equal(body.operational, true)
})

test('status marca listo Whapi solo con Gemini, token y webhook secret', async (t) => {
  const { app } = createApplication({
    env: {
      GEMINI_API_KEY: 'fake-gemini',
      WHAPI_TOKEN: 'fake-whapi',
      WHAPI_WEBHOOK_SECRET: 'required-secret'
    },
    fetchImpl: async () => { throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const body = await fetch(`${baseUrl}/api/status`).then((response) => response.json())

  assert.equal(body.components.whatsapp, 'TOKEN_PRESENT')
  assert.equal(body.components.webhookSecret, 'CONFIGURED')
  assert.equal(body.configuration.manualDemoConfigured, false)
  assert.equal(body.configuration.webhookProtectionConfigured, true)
  assert.equal(body.configuration.whapiTransportConfigured, true)
  assert.equal(body.configuration.deploymentHardened, false)
  assert.equal(body.operational, true)
})

test('status marca deploymentHardened solo con Gemini, DEMO_API_KEY y WHAPI_WEBHOOK_SECRET', async (t) => {
  const { app } = createApplication({
    env: {
      GEMINI_API_KEY: 'fake-gemini',
      DEMO_API_KEY: 'judge-key',
      WHAPI_WEBHOOK_SECRET: 'required-secret'
    },
    fetchImpl: async () => { throw new Error('no deberia llamarse') },
    logger: { info() {}, warn() {}, error() {} }
  })
  const { server, baseUrl } = await listen(app)
  t.after(() => server.close())

  const body = await fetch(`${baseUrl}/api/status`).then((response) => response.json())

  assert.equal(body.configuration.manualDemoConfigured, true)
  assert.equal(body.configuration.webhookProtectionConfigured, true)
  assert.equal(body.configuration.whapiTransportConfigured, false)
  assert.equal(body.configuration.humanAlertConfigured, false)
  assert.equal(body.configuration.deploymentHardened, true)
  assert.equal(body.operational, true)
})
