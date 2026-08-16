'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { sanitizeAnalysis } = require('../src/lead-logic')
const { createSofiaEngine } = require('../src/sofia-engine')

function createMemoryStore() {
  const states = new Map()
  const interactions = []
  const followUps = []
  const errors = []
  return {
    states,
    interactions,
    followUps,
    errors,
    async getConversation(chatId) { return states.get(chatId) || null },
    async saveConversation(state) { states.set(state.chatId, state) },
    async appendInteraction(item) { interactions.push(item) },
    async appendFollowUp(item) { followUps.push(item) },
    async appendError(item) { errors.push(item) }
  }
}

function validAnalysis() {
  return sanitizeAnalysis({
    language: 'es',
    primary_intent: 'owner_admin',
    secondary_intents: ['maintenance'],
    urgency: 'normal',
    extracted: {
      name: '', role: 'propietario', zone: 'Cerritos', property: '', issue: '', urgency_detail: '', access: '',
      dates: '', guests: '', budget: '', units: '4', objective: 'delegar operación', timeline: 'este mes', operation: '',
      business_type: '', current_channel: '', relationship: '', opportunity: '', consent: '',
      decision_maker: 'dueño', contact_preference: 'WhatsApp'
    },
    next_question: '¿Qué parte de la operación te consume más tiempo hoy?',
    reply: 'Con cuatro unidades ya vale la pena ordenar atención, mantenimiento y reportes. ¿Qué parte de la operación te consume más tiempo hoy?',
    requires_human: true,
    human_reason: 'Propietario con cuatro unidades y plazo definido',
    follow_up_hours: 4,
    confidence: 0.95
  })
}

test('califica, guarda, agenda seguimiento y produce alerta humana', async () => {
  const store = createMemoryStore()
  const engine = createSofiaEngine({
    gemini: { async analyze() { return validAnalysis() } },
    store,
    clock: () => new Date('2026-08-09T12:00:00.000Z')
  })

  const result = await engine.processMessage({
    chatId: '5211@s.whatsapp.net',
    number: '5211',
    message: 'Tengo 4 departamentos en Cerritos y quiero delegar este mes',
    messageId: 'msg-1',
    fromName: 'Ana'
  })

  assert.equal(result.mode, 'gemini')
  assert.equal(result.state.fields.name, 'Ana')
  assert.equal(result.state.primaryIntent, 'owner_admin')
  assert.equal(result.requiresHuman, true)
  assert.match(result.alertSummary, /DORADO/)
  assert.equal(store.interactions.length, 1)
  assert.equal(store.followUps.length, 1)
})

test('un 429 de Gemini siempre genera respuesta fallback y registro de recuperación', async () => {
  const store = createMemoryStore()
  const quotaError = Object.assign(new Error('Quota exceeded; retry in 58s'), {
    code: 'GEMINI_RATE_LIMIT',
    retryAfterSeconds: 58
  })
  const engine = createSofiaEngine({
    gemini: { async analyze() { throw quotaError } },
    store,
    clock: () => new Date('2026-08-09T12:00:00.000Z')
  })

  const result = await engine.processMessage({
    chatId: '5212@s.whatsapp.net',
    number: '5212',
    message: 'Necesito ayuda',
    messageId: 'msg-2'
  })

  assert.equal(result.mode, 'fallback')
  assert.match(result.reply, /registrado/i)
  assert.equal(result.state.pendingAi, true)
  assert.equal(store.errors[0].code, 'GEMINI_RATE_LIMIT')
  assert.equal(store.followUps.length, 1)
})

test('deduplica reintentos del mismo mensaje de Whapi', async () => {
  const store = createMemoryStore()
  let calls = 0
  const engine = createSofiaEngine({
    gemini: { async analyze() { calls += 1; return validAnalysis() } },
    store,
    clock: () => new Date('2026-08-09T12:00:00.000Z')
  })
  const inbound = {
    chatId: '5213@s.whatsapp.net',
    number: '5213',
    message: 'Administro propiedades',
    messageId: 'same-id'
  }

  await engine.processMessage(inbound)
  const duplicate = await engine.processMessage(inbound)

  assert.equal(duplicate.duplicate, true)
  assert.equal(calls, 1)
})

test('emergencia de gas se detecta en fallback aunque Gemini no esté disponible', async () => {
  const store = createMemoryStore()
  const outageError = Object.assign(new Error('Gemini unavailable'), { code: 'GEMINI_REQUEST_FAILED' })
  const engine = createSofiaEngine({
    gemini: { async analyze() { throw outageError } },
    store,
    clock: () => new Date('2026-08-15T20:00:00.000Z')
  })

  const result = await engine.processMessage({
    chatId: '5214@s.whatsapp.net',
    number: '5214',
    message: 'Hay olor fuerte a gas dentro del departamento y todavía hay huéspedes adentro.',
    messageId: 'msg-emergency-1'
  })

  assert.equal(result.mode, 'fallback')
  assert.equal(result.requiresHuman, true)
  assert.equal(result.state.stage, 'ready_for_handoff')
  assert.ok(result.state.score >= 70)
  assert.match(result.reply, /911/)
  assert.doesNotMatch(result.reply, /Busca una renta|resolver un mantenimiento|automatizar su negocio/i)
  assert.match(result.alertSummary, /DORADO/)
  assert.equal(store.followUps.length, 1)
  assert.equal(store.errors[0].code, 'GEMINI_REQUEST_FAILED')
})
