'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { createGeminiClient } = require('../src/gemini-client')

const responseObject = {
  language: 'en',
  primary_intent: 'maintenance',
  secondary_intents: [],
  urgency: 'normal',
  extracted: {
    name: '', role: '', zone: '', property: 'Unidad 4', issue: 'fuga', urgency_detail: 'sin riesgo inmediato', access: '',
    dates: '', guests: '', budget: '', units: '', objective: '', timeline: '', operation: '', business_type: '',
    current_channel: '', relationship: '', opportunity: '', consent: '', decision_maker: '', contact_preference: ''
  },
  next_question: '¿Cómo puede ingresar el técnico?',
  reply: 'Entiendo: hay una fuga en la Unidad 4. ¿Cómo puede ingresar el técnico?',
  requires_human: false,
  human_reason: '',
  follow_up_hours: 1,
  confidence: 0.96
}

test('envía API key en header y exige salida JSON estructurada', async () => {
  let captured
  const fetchImpl = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) }
    return {
      ok: true,
      status: 200,
      headers: { get() { return null } },
      async json() {
        return { candidates: [{ content: { parts: [{ text: JSON.stringify(responseObject) }] } }] }
      }
    }
  }
  const client = createGeminiClient({ apiKey: 'test-key', fetchImpl, knowledge: 'Sin precios conectados.' })
  const analysis = await client.analyze({ message: 'Hay fuga en unidad 4', state: null })

  assert.equal(captured.options.headers['x-goog-api-key'], 'test-key')
  assert.doesNotMatch(captured.url, /test-key/)
  assert.equal(captured.body.generationConfig.responseMimeType, 'application/json')
  assert.equal(captured.body.generationConfig.responseJsonSchema.type, 'object')
  assert.deepEqual(captured.body.generationConfig.responseJsonSchema.properties.language.enum, ['es', 'en', 'mixed'])
  assert.equal(analysis.primaryIntent, 'maintenance')
  assert.equal(analysis.language, 'en')
})

test('convierte 429 en error recuperable con tiempo de reintento', async () => {
  const client = createGeminiClient({
    apiKey: 'test-key',
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      headers: { get() { return null } },
      async json() { return { error: { message: 'Please retry in 19.8s.' } } }
    })
  })

  await assert.rejects(
    () => client.analyze({ message: 'hola', state: null }),
    (error) => error.code === 'GEMINI_RATE_LIMIT' && error.retryAfterSeconds === 20
  )
})
