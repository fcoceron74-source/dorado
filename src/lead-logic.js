'use strict'

const {
  EXTRACTED_FIELD_NAMES,
  FIELD_LABELS,
  INTENTS,
  LANGUAGES,
  ROUTE_REQUIREMENTS,
  URGENCIES
} = require('./lead-config')

function cleanString(value, maxLength = 500) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

function normalizeCommonAbbreviations(message) {
  const replacements = [
    [/\bmtto\b/gi, 'mantenimiento'],
    [/\bmantto\b/gi, 'mantenimiento'],
    [/\bdepa\b/gi, 'departamento'],
    [/\bdepto\b/gi, 'departamento'],
    [/\bhab\b/gi, 'habitación'],
    [/\bpax\b/gi, 'huéspedes'],
    [/\bmxn\b/gi, 'pesos mexicanos']
  ]

  return replacements.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    cleanString(message, 4000)
  )
}

function detectMessageLanguage(message) {
  const text = cleanString(message, 4000).toLowerCase()
  const spanishSignals = (text.match(/[áéíóúñ¿¡]|\b(que|para|con|hay|tengo|quiero|busco|necesito|depa|renta|mantenimiento|huésped)\b/g) || []).length
  const englishSignals = (text.match(/\b(i|my|our|we|the|and|with|have|want|looking|need|is|are|there|guest|condo|rental|maintenance|owner|property)\b/g) || []).length
  if (spanishSignals > 0 && englishSignals > 0) return 'mixed'
  if (englishSignals > spanishSignals) return 'en'
  return 'es'
}

function sanitizeAnalysis(raw = {}) {
  const language = LANGUAGES.includes(raw.language) ? raw.language : 'es'
  const primaryIntent = INTENTS.includes(raw.primary_intent) ? raw.primary_intent : 'other'
  const secondaryIntents = Array.isArray(raw.secondary_intents)
    ? [...new Set(raw.secondary_intents.filter((item) => INTENTS.includes(item) && item !== primaryIntent))].slice(0, 3)
    : []
  const urgency = URGENCIES.includes(raw.urgency) ? raw.urgency : 'normal'
  const rawExtracted = raw.extracted && typeof raw.extracted === 'object' ? raw.extracted : {}
  const extracted = Object.fromEntries(
    EXTRACTED_FIELD_NAMES.map((field) => [field, cleanString(rawExtracted[field], 300)])
  )

  return {
    language,
    primaryIntent,
    secondaryIntents,
    urgency,
    extracted,
    nextQuestion: cleanString(raw.next_question, 300),
    reply: cleanString(raw.reply, 900),
    requiresHuman: Boolean(raw.requires_human),
    humanReason: cleanString(raw.human_reason, 250),
    followUpHours: Number.isInteger(raw.follow_up_hours)
      ? Math.max(0, Math.min(raw.follow_up_hours, 168))
      : 0,
    confidence: Number.isFinite(raw.confidence)
      ? Math.max(0, Math.min(raw.confidence, 1))
      : 0
  }
}

function mergeFields(previous = {}, incoming = {}) {
  const result = {}
  for (const field of EXTRACTED_FIELD_NAMES) {
    result[field] = cleanString(incoming[field]) || cleanString(previous[field])
  }
  return result
}

function getMissingFields(intent, fields) {
  const required = ROUTE_REQUIREMENTS[intent] || ROUTE_REQUIREMENTS.other
  return required.filter((field) => !cleanString(fields[field]))
}

function calculateScore({ intent, fields, urgency, missingFields, confidence }) {
  const required = ROUTE_REQUIREMENTS[intent] || ROUTE_REQUIREMENTS.other
  const completedRequired = required.length - missingFields.length
  const completionRatio = required.length ? completedRequired / required.length : 0
  let score = intent === 'other' ? 5 : 15

  score += Math.round(completionRatio * 35)
  if (fields.name) score += 5
  if (fields.budget) score += 10
  if (fields.timeline) score += 10
  if (/^(si|sí|yes|yo|dueño|propietario|director|gerente|owner|founder|manager)$/i.test(fields.decision_maker)) score += 10
  if (urgency === 'high') score += 8
  if (urgency === 'emergency') score += 15
  score += Math.round(Math.max(0, Math.min(confidence, 1)) * 5)

  return Math.max(0, Math.min(score, 100))
}

function determineStage({ intent, missingFields, score, requiresHuman, urgency }) {
  if (requiresHuman || urgency === 'emergency' || score >= 70) return 'ready_for_handoff'
  if (intent === 'other') return 'new'
  if (missingFields.length === 0 || score >= 55) return 'qualified'
  return 'discovery'
}

function defaultQuestion(intent, missingFields, language = 'es') {
  const field = missingFields[0]
  if (!field) return ''

  const questionsEs = {
    property: '¿En qué propiedad o unidad sucede?',
    issue: '¿Qué problema necesitas resolver?',
    urgency_detail: '¿Existe riesgo para una persona o para la propiedad en este momento?',
    access: '¿Cómo puede ingresar el técnico y en qué horario?',
    dates: '¿Qué fechas necesitas?',
    guests: '¿Para cuántas personas sería?',
    zone: '¿Qué zona de Mazatlán prefieres?',
    budget: '¿Qué presupuesto aproximado tienes?',
    units: '¿Cuántas unidades administras o quieres administrar?',
    objective: '¿Cuál es el resultado principal que quieres conseguir?',
    timeline: '¿En qué plazo quieres resolverlo?',
    operation: '¿Buscas comprar o vender?',
    business_type: '¿Qué tipo de negocio operas?',
    current_channel: '¿Por qué canal recibes hoy la mayoría de tus prospectos?',
    relationship: '¿Qué relación tienes con la persona o empresa que podrías referir?',
    opportunity: '¿Qué tipo de servicio u oportunidad necesita?',
    consent: '¿Tienes autorización para que nuestro equipo la contacte?'
  }

  const questionsEn = {
    property: 'Which property or unit is affected?',
    issue: 'What problem do you need to resolve?',
    urgency_detail: 'Is anyone or the property at immediate risk?',
    access: 'How can the technician enter, and during what hours?',
    dates: 'What dates do you need?',
    guests: 'How many guests will be staying?',
    zone: 'Which area of Mazatlán do you prefer?',
    budget: 'What approximate budget and currency are you working with?',
    units: 'How many units do you own or manage?',
    objective: 'What is the main result you want to achieve?',
    timeline: 'When would you like this resolved?',
    operation: 'Are you looking to buy or sell?',
    business_type: 'What type of business do you operate?',
    current_channel: 'Where do most of your leads contact you today?',
    relationship: 'What is your relationship with the person or company you would refer?',
    opportunity: 'What type of service or opportunity do they need?',
    consent: 'Do you have permission for our team to contact them?'
  }

  if (language === 'en' || language === 'mixed') {
    return questionsEn[field] || 'Could you share one more detail so I can route this correctly?'
  }
  return questionsEs[field] || `¿Me compartes ${FIELD_LABELS[field] || 'un poco más de contexto'}?`
}

function fallbackReply(state = {}, language = state.language || 'es') {
  const intent = state.primaryIntent || 'other'
  const fields = state.fields || {}
  const missing = getMissingFields(intent, fields)
  const question = defaultQuestion(intent, missing, language)

  if (language === 'en') {
    if (intent !== 'other') {
      return `Thanks for the information. I saved your request so it is not lost. ${question || 'A team member will review the case and continue with you.'}`.trim()
    }
    return "I'm Sofia, Dorado's assistant. I saved your message so we can follow up properly. Are you looking for a rental, maintenance, property management, a purchase or sale, business automation, or a partnership?"
  }

  if (language === 'mixed') {
    if (intent !== 'other') {
      return `Gracias—thanks. Dejé tu solicitud registrada. ${question || 'A team member will continue with you.'}`.trim()
    }
    return "Soy Sofía, asistente de Dorado—I'll make sure we follow up. Dejé tu mensaje registrado. Are you looking for a rental, maintenance, property management, business automation, or a partnership?"
  }

  if (intent !== 'other') {
    return `Gracias por la información. Dejé registrada su solicitud para que no se pierda. ${question || 'Un miembro del equipo revisará el caso y continuará con usted.'}`.trim()
  }

  return 'Soy Sofía, asistente de Dorado. Dejé registrado su mensaje para darle seguimiento. ¿Busca una renta, resolver un mantenimiento, administrar o vender una propiedad, automatizar su negocio o proponer una alianza?'
}

function hasEmergencySignal(message) {
  return /\b(fuego|incendio|hay gas|se siente gas|hay fuga de gas|fuga de gas|(olor|huele)\s+(fuerte\s+)?a\s+gas|inundaci[oó]n|electrocuci[oó]n|chispas|persona herida|no puede respirar|fire|smells?\s+(strongly\s+)?like\s+gas|smell(s)?\s+of\s+gas|gas leak|flooding|electrocution|sparks|person injured|can't breathe|cannot breathe)\b/i.test(message)
}

function createConversationState({ previous, analysis, chatId, number, messageId, now }) {
  const fields = mergeFields(previous?.fields, analysis.extracted)
  const secondaryIntents = [...new Set([
    ...(analysis.secondaryIntents || []),
    ...(previous?.secondaryIntents || []),
    ...(previous?.primaryIntent && previous.primaryIntent !== analysis.primaryIntent
      ? [previous.primaryIntent]
      : [])
  ])].filter((intent) => intent !== analysis.primaryIntent).slice(0, 3)
  const missingFields = getMissingFields(analysis.primaryIntent, fields)
  const score = calculateScore({
    intent: analysis.primaryIntent,
    fields,
    urgency: analysis.urgency,
    missingFields,
    confidence: analysis.confidence
  })
  const requiresHuman = analysis.requiresHuman || analysis.urgency === 'emergency' || score >= 70
  const stage = determineStage({
    intent: analysis.primaryIntent,
    missingFields,
    score,
    requiresHuman,
    urgency: analysis.urgency
  })

  return {
    chatId,
    number,
    language: analysis.language || previous?.language || 'es',
    primaryIntent: analysis.primaryIntent,
    secondaryIntents,
    urgency: analysis.urgency,
    stage,
    score,
    fields,
    missingFields,
    nextQuestion: analysis.nextQuestion || defaultQuestion(analysis.primaryIntent, missingFields, analysis.language),
    requiresHuman,
    humanReason: analysis.humanReason || (analysis.urgency === 'emergency'
      ? 'Posible emergencia'
      : score >= 70 ? 'Prospecto con score alto' : ''),
    followUpHours: analysis.followUpHours,
    messageCount: (previous?.messageCount || 0) + 1,
    lastMessageId: messageId,
    pendingAi: false,
    createdAt: previous?.createdAt || now,
    updatedAt: now
  }
}

function buildAlertSummary(state, message) {
  const name = state.fields?.name || 'Sin nombre'
  return [
    '🔥 DORADO — requiere atención humana',
    `Ruta: ${state.primaryIntent}`,
    `Score: ${state.score}/100 | Urgencia: ${state.urgency}`,
    `Nombre: ${name}`,
    `Motivo: ${state.humanReason || 'Prospecto listo para seguimiento'}`,
    `Mensaje: ${cleanString(message, 300)}`
  ].join('\n')
}

module.exports = {
  buildAlertSummary,
  calculateScore,
  cleanString,
  createConversationState,
  defaultQuestion,
  detectMessageLanguage,
  fallbackReply,
  getMissingFields,
  hasEmergencySignal,
  mergeFields,
  normalizeCommonAbbreviations,
  sanitizeAnalysis
}
