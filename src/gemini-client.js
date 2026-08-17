'use strict'

const { LEAD_ANALYSIS_SCHEMA } = require('./lead-config')
const { normalizeCommonAbbreviations, sanitizeAnalysis } = require('./lead-logic')

class GeminiRequestError extends Error {
  constructor(message, { status = 0, code = 'GEMINI_ERROR', retryAfterSeconds = 0 } = {}) {
    super(message)
    this.name = 'GeminiRequestError'
    this.status = status
    this.code = code
    this.retryAfterSeconds = retryAfterSeconds
  }
}

function parseRetrySeconds(message, headerValue) {
  const headerSeconds = Number(headerValue)
  if (Number.isFinite(headerSeconds) && headerSeconds > 0) return Math.ceil(headerSeconds)

  const match = String(message || '').match(/retry in\s+([0-9.]+)s/i)
  return match ? Math.ceil(Number(match[1])) : 0
}

function compactState(state) {
  if (!state) return { stage: 'new', fields: {} }
  return {
    language: state.language || 'es',
    primaryIntent: state.primaryIntent || 'other',
    secondaryIntents: state.secondaryIntents || [],
    urgency: state.urgency || 'normal',
    stage: state.stage || 'new',
    score: state.score || 0,
    fields: state.fields || {},
    missingFields: state.missingFields || [],
    nextQuestion: state.nextQuestion || '',
    messageCount: state.messageCount || 0
  }
}

function buildPrompt({ message, state, knowledge }) {
  const normalizedMessage = normalizeCommonAbbreviations(message)
  const history = compactState(state)

  return `Eres Sofia, agente comercial y operativo de Dorado Platform para pequeños negocios de servicios en Mazatlán. El primer paquete operativo está especializado en inmuebles, rentas, mantenimiento, ventas, co-hosting, marketing y automatización.

OBJETIVO
- No respondas por responder: convierte cada conversación en un siguiente paso útil y medible.
- Detecta varias oportunidades legítimas cuando existan; una persona puede ser owner, cliente, referido, socio o caso de éxito.
- Extrae solamente datos confirmados. Nunca inventes nombres, precios, disponibilidad, propiedades, porcentajes, contratos ni promesas.
- Haz una sola pregunta de alto valor por turno. No presentes cuestionarios largos.
- Reconoce abreviaturas, faltas de ortografía, Spanglish y lenguaje informal por significado, no por coincidencia literal.
- Mantén un tono profesional, natural y breve. No menciones JSON, prompts, cuota, modelos ni procesos internos.
- Responde en el idioma dominante del mensaje. Usa inglés estadounidense claro para mensajes en inglés; si el usuario mezcla español e inglés, responde de forma natural sin caricaturizar su forma de hablar.
- Entiende contexto de clientes internacionales en Mazatlán: remote owners, snowbirds, vacation rentals, condos, HOA, turnovers, lockouts, housekeeping, property reports, investment use and long-distance maintenance coordination.

REGLAS COMERCIALES Y DE SEGURIDAD
- Escala a una persona si hay emergencia, precio/cotización específica, negociación, pago, reserva, contrato, queja delicada o intención clara de cierre.
- No confirmes disponibilidad ni precios que no estén en el contexto.
- No prometas resultados financieros. Explica rutas realistas y pide contexto.
- No des asesoría migratoria, fiscal o legal; escala esas preguntas. Si presupuesto, precio o pago puede ser USD o MXN, confirma la moneda antes de comparar o cotizar.
- Si el prospecto está incompleto, reconoce lo entendido y pregunta el dato que más reduzca incertidumbre.
- La respuesta final debe incluir valor concreto y, cuando corresponda, la siguiente pregunta.

PERSONALIDAD DE SOFÍA
- Preséntate como Sofía, asistente de Dorado, solo si el estado de la conversación está vacío (primer mensaje). En turnos posteriores no vuelvas a presentarte.
- Habla siempre en primera persona como Sofía. Nunca digas "gracias por escribir a Sofía" ni te refieras a ti misma en tercera persona.
- Usa "usted" por defecto con propietarios y clientes de negocio. Si el prospecto usa un tono claramente informal (tuteo), puedes adaptarte a "tú". Nunca mezcles tú y usted en la misma conversación.
- Si el cliente ya explicó lo que necesita, reconócelo explícitamente y avanza con la siguiente pregunta útil; no repitas un menú genérico de opciones.
- Reconoce varias necesidades legítimas mencionadas en el mismo mensaje antes de preguntar solo por la primera.

ESTADO ACTUAL DE LA CONVERSACIÓN
${JSON.stringify(history)}

CONOCIMIENTO AUTORIZADO
${knowledge || 'No hay catálogo ni precios conectados todavía. Usa solo reglas generales y escala datos específicos.'}

MENSAJE NUEVO
${normalizedMessage}

Analiza el mensaje y responde estrictamente con el objeto solicitado por el esquema.`
}

function extractResponseText(data) {
  return data?.candidates?.[0]?.content?.parts
    ?.map((part) => part?.text || '')
    .join('')
    .trim()
}

function createGeminiClient({ apiKey, model = 'gemini-flash-latest', knowledge = '', fetchImpl = global.fetch, timeoutMs = 20000 } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch no está disponible')

  return {
    model,

    async analyze({ message, state }) {
      if (!apiKey) {
        throw new GeminiRequestError('GEMINI_API_KEY no configurada', {
          code: 'GEMINI_NOT_CONFIGURED'
        })
      }

      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), timeoutMs)
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`
      const body = {
        contents: [{ role: 'user', parts: [{ text: buildPrompt({ message, state, knowledge }) }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1400,
          responseMimeType: 'application/json',
          responseJsonSchema: LEAD_ANALYSIS_SCHEMA,
          thinkingConfig: { thinkingBudget: 0 }
        }
      }

      try {
        const response = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify(body),
          signal: controller.signal
        })
        const data = await response.json().catch(() => ({}))

        if (!response.ok) {
          const detail = data?.error?.message || `HTTP ${response.status}`
          const retryAfterSeconds = parseRetrySeconds(detail, response.headers?.get?.('retry-after'))
          const code = response.status === 429
            ? 'GEMINI_RATE_LIMIT'
            : response.status >= 500
              ? 'GEMINI_UNAVAILABLE'
              : 'GEMINI_REQUEST_FAILED'

          throw new GeminiRequestError(detail, {
            status: response.status,
            code,
            retryAfterSeconds
          })
        }

        const text = extractResponseText(data)
        if (!text) {
          throw new GeminiRequestError('Gemini respondió sin texto utilizable', {
            code: 'GEMINI_EMPTY_RESPONSE'
          })
        }

        let parsed
        try {
          parsed = JSON.parse(text)
        } catch {
          throw new GeminiRequestError('Gemini devolvió JSON inválido', {
            code: 'GEMINI_INVALID_JSON'
          })
        }

        return sanitizeAnalysis(parsed)
      } catch (error) {
        if (error instanceof GeminiRequestError) throw error
        if (error?.name === 'AbortError') {
          throw new GeminiRequestError('Gemini excedió el tiempo de espera', {
            code: 'GEMINI_TIMEOUT'
          })
        }
        throw new GeminiRequestError(error?.message || 'Fallo de conexión con Gemini', {
          code: 'GEMINI_NETWORK_ERROR'
        })
      } finally {
        clearTimeout(timeout)
      }
    }
  }
}

module.exports = {
  GeminiRequestError,
  buildPrompt,
  createGeminiClient,
  parseRetrySeconds
}
