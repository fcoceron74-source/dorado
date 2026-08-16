'use strict'

const {
  buildAlertSummary,
  cleanString,
  createConversationState,
  detectMessageLanguage,
  fallbackReply,
  getMissingFields,
  hasEmergencySignal
} = require('./lead-logic')

function createSofiaEngine({ gemini, store, clock = () => new Date(), dedupeTtlMs = 6 * 60 * 60 * 1000 } = {}) {
  if (!gemini?.analyze) throw new Error('Se requiere un cliente Gemini')
  if (!store?.getConversation || !store?.saveConversation) throw new Error('Se requiere un store')

  const processed = new Map()

  function pruneDedupe(nowMs) {
    for (const [messageId, timestamp] of processed) {
      if (nowMs - timestamp > dedupeTtlMs) processed.delete(messageId)
    }
  }

  function composeReply(analysis, state) {
    let reply = cleanString(analysis.reply, 900) || fallbackReply(state, state.language)
    if (!state.requiresHuman && state.nextQuestion && !reply.includes('?')) {
      reply = `${reply} ${state.nextQuestion}`.trim().slice(0, 900)
    }
    return reply
  }

  async function persistSafely(action, label) {
    try {
      await action()
    } catch (error) {
      // Persistencia nunca debe silenciar WhatsApp. El store deja evidencia
      // local y el siguiente turno volverá a intentar.
      console.error(`[SOFIA] No se pudo guardar ${label}: ${error.message}`)
    }
  }

  async function processMessage({ chatId, number, message, messageId, fromName = '' }) {
    const now = clock()
    const nowIso = now.toISOString()
    const safeMessageId = cleanString(messageId, 200) || `${chatId}:${now.getTime()}`
    const nowMs = now.getTime()

    pruneDedupe(nowMs)
    if (processed.has(safeMessageId)) {
      return { duplicate: true, messageId: safeMessageId }
    }
    processed.set(safeMessageId, nowMs)

    const previous = await store.getConversation(chatId)

    try {
      const analysis = await gemini.analyze({ message, state: previous })
      if (!analysis.extracted.name && fromName) {
        analysis.extracted.name = cleanString(fromName, 100)
      }
      const state = createConversationState({
        previous,
        analysis,
        chatId,
        number,
        messageId: safeMessageId,
        now: nowIso
      })
      const reply = composeReply(analysis, state)

      await persistSafely(() => store.saveConversation(state), 'la conversación')
      await persistSafely(() => store.appendInteraction({
        timestamp: nowIso,
        messageId: safeMessageId,
        chatId,
        number,
        direction: 'inbound',
        message,
        reply,
        mode: 'gemini',
        intent: state.primaryIntent,
        stage: state.stage,
        score: state.score,
        ok: true
      }), 'la interacción')

      if (state.followUpHours > 0) {
        const dueAt = new Date(nowMs + state.followUpHours * 60 * 60 * 1000).toISOString()
        await persistSafely(() => store.appendFollowUp({
          createdAt: nowIso,
          dueAt,
          chatId,
          number,
          reason: state.nextQuestion || 'Continuar calificación',
          status: 'pending',
          messageId: safeMessageId
        }), 'el seguimiento')
      }

      return {
        duplicate: false,
        reply,
        mode: 'gemini',
        state,
        requiresHuman: state.requiresHuman,
        alertSummary: state.requiresHuman ? buildAlertSummary(state, message) : ''
      }
    } catch (error) {
      const emergency = hasEmergencySignal(message)
      const detectedLanguage = previous?.language || detectMessageLanguage(message)
      const primaryIntent = previous?.primaryIntent || 'other'
      const fields = previous?.fields || {}
      const state = {
        chatId,
        number,
        language: detectedLanguage,
        primaryIntent,
        secondaryIntents: previous?.secondaryIntents || [],
        urgency: emergency ? 'emergency' : (previous?.urgency || 'normal'),
        stage: emergency ? 'ready_for_handoff' : (previous?.stage || 'new'),
        score: emergency ? Math.max(previous?.score || 0, 70) : (previous?.score || 0),
        fields,
        missingFields: getMissingFields(primaryIntent, fields),
        nextQuestion: previous?.nextQuestion || '',
        requiresHuman: emergency || Boolean(previous?.requiresHuman),
        humanReason: emergency ? 'Posible riesgo inmediato detectado durante fallback' : (previous?.humanReason || ''),
        followUpHours: 0,
        messageCount: (previous?.messageCount || 0) + 1,
        lastMessageId: safeMessageId,
        pendingAi: true,
        createdAt: previous?.createdAt || nowIso,
        updatedAt: nowIso
      }
      if (!state.fields.name && fromName) state.fields.name = cleanString(fromName, 100)

      const emergencyReply = detectedLanguage === 'en'
        ? 'Thanks for reporting this. If anyone is in immediate danger, call 911 and the appropriate emergency service. I flagged the case for human attention; confirm the property or location without putting yourself at risk.'
        : 'Gracias por avisar. Si existe riesgo inmediato para una persona, llama al 911 y al servicio de emergencia correspondiente. Ya marqué el caso para atención humana; confirma la propiedad o ubicación sin exponerte al peligro.'
      const reply = emergency ? emergencyReply : fallbackReply(state, detectedLanguage)
      const errorCode = cleanString(error.code || error.name || 'AI_ERROR', 80)
      const retryAfterSeconds = Number(error.retryAfterSeconds) || 0

      await persistSafely(() => store.saveConversation(state), 'el fallback')
      await persistSafely(() => store.appendInteraction({
        timestamp: nowIso,
        messageId: safeMessageId,
        chatId,
        number,
        direction: 'inbound',
        message,
        reply,
        mode: 'fallback',
        intent: state.primaryIntent,
        stage: state.stage,
        score: state.score,
        ok: false,
        errorCode
      }), 'la interacción fallback')
      await persistSafely(() => store.appendError({
        timestamp: nowIso,
        chatId,
        number,
        messageId: safeMessageId,
        component: 'gemini',
        code: errorCode,
        retryAfterSeconds,
        detail: cleanString(error.message, 500)
      }), 'el error')

      const retryDelaySeconds = Math.max(retryAfterSeconds, 60)
      await persistSafely(() => store.appendFollowUp({
        createdAt: nowIso,
        dueAt: new Date(nowMs + retryDelaySeconds * 1000).toISOString(),
        chatId,
        number,
        reason: emergency ? 'Atención humana urgente' : 'Revisar conversación procesada en fallback',
        status: 'pending',
        messageId: safeMessageId
      }), 'el seguimiento de recuperación')

      return {
        duplicate: false,
        reply,
        mode: 'fallback',
        errorCode,
        retryAfterSeconds,
        state,
        requiresHuman: state.requiresHuman,
        alertSummary: state.requiresHuman ? buildAlertSummary(state, message) : ''
      }
    }
  }

  return {
    processMessage
  }
}

module.exports = {
  createSofiaEngine
}
