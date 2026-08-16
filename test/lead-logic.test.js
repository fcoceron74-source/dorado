'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
  createConversationState,
  detectMessageLanguage,
  fallbackReply,
  normalizeCommonAbbreviations,
  sanitizeAnalysis
} = require('../src/lead-logic')

function analysis(overrides = {}) {
  return sanitizeAnalysis({
    language: 'es',
    primary_intent: 'maintenance',
    secondary_intents: [],
    urgency: 'normal',
    extracted: {
      name: '', role: '', zone: '', property: '', issue: '', urgency_detail: '', access: '',
      dates: '', guests: '', budget: '', units: '', objective: '', timeline: '', operation: '',
      business_type: '', current_channel: '', relationship: '', opportunity: '', consent: '',
      decision_maker: '', contact_preference: ''
    },
    next_question: '',
    reply: 'Entiendo la solicitud.',
    requires_human: false,
    human_reason: '',
    follow_up_hours: 24,
    confidence: 0.9,
    ...overrides
  })
}

test('normaliza abreviaturas antes de Gemini sin usar un diccionario de rutas', () => {
  const normalized = normalizeCommonAbbreviations('Ocupo mtto en un depa para 4 pax, presupuesto 2,000 MXN')
  assert.match(normalized, /mantenimiento/i)
  assert.match(normalized, /departamento/i)
  assert.match(normalized, /huéspedes/i)
  assert.match(normalized, /pesos mexicanos/i)
})

test('detecta inglés y Spanglish para que el fallback no cambie de idioma', () => {
  assert.equal(detectMessageLanguage('I own four condos and need property management'), 'en')
  assert.equal(detectMessageLanguage('Our guest says there are sparks in the unit'), 'en')
  assert.equal(detectMessageLanguage('Hi, busco maintenance para mi condo'), 'mixed')
})

test('fallback responde en inglés a un prospecto internacional', () => {
  const reply = fallbackReply({
    language: 'en',
    primaryIntent: 'owner_admin',
    fields: { units: '4', zone: '', objective: '', timeline: '' }
  })
  assert.match(reply, /saved your request/i)
  assert.match(reply, /area of Mazatlán/i)
})

test('conserva rutas secundarias de turnos anteriores', () => {
  const current = analysis({
    primary_intent: 'marketing_automation',
    extracted: { business_type: 'restaurante', objective: 'captar prospectos', current_channel: 'WhatsApp', timeline: 'este mes' }
  })
  const state = createConversationState({
    previous: {
      primaryIntent: 'owner_admin',
      secondaryIntents: ['maintenance'],
      fields: {},
      messageCount: 2,
      createdAt: '2026-08-09T00:00:00.000Z'
    },
    analysis: current,
    chatId: 'chat-1',
    number: '521',
    messageId: 'm-3',
    now: '2026-08-09T01:00:00.000Z'
  })

  assert.equal(state.primaryIntent, 'marketing_automation')
  assert.deepEqual(state.secondaryIntents, ['maintenance', 'owner_admin'])
  assert.equal(state.stage, 'qualified')
})

test('fallback conserva la ruta conocida y pide el siguiente dato faltante', () => {
  const reply = fallbackReply({
    primaryIntent: 'rental_guest',
    fields: { dates: '10 al 12 de agosto', guests: '', zone: '', budget: '' }
  })
  assert.match(reply, /registrada/i)
  assert.match(reply, /cuántas personas/i)
})
