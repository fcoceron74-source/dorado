'use strict'

const INTENTS = [
  'maintenance',
  'rental_guest',
  'owner_admin',
  'buy_sell',
  'marketing_automation',
  'referral_partnership',
  'other'
]

const URGENCIES = ['emergency', 'high', 'normal', 'low']
const LANGUAGES = ['es', 'en', 'mixed']

const ROUTE_REQUIREMENTS = {
  maintenance: ['property', 'issue', 'urgency_detail', 'access'],
  rental_guest: ['dates', 'guests', 'zone', 'budget'],
  owner_admin: ['units', 'zone', 'objective', 'timeline'],
  buy_sell: ['operation', 'zone', 'budget', 'timeline'],
  marketing_automation: ['business_type', 'objective', 'current_channel', 'timeline'],
  referral_partnership: ['relationship', 'opportunity', 'consent'],
  other: ['objective']
}

const FIELD_LABELS = {
  name: 'nombre',
  role: 'rol',
  zone: 'zona',
  property: 'propiedad o unidad',
  issue: 'problema',
  urgency_detail: 'nivel de urgencia',
  access: 'forma de acceso',
  dates: 'fechas',
  guests: 'número de huéspedes',
  budget: 'presupuesto aproximado',
  units: 'número de unidades',
  objective: 'objetivo principal',
  timeline: 'plazo',
  operation: 'si desea comprar o vender',
  business_type: 'tipo de negocio',
  current_channel: 'canal actual de prospectos',
  relationship: 'relación con el posible referido',
  opportunity: 'tipo de oportunidad',
  consent: 'autorización para contacto',
  decision_maker: 'persona que toma la decisión',
  contact_preference: 'forma de contacto preferida',
  currency: 'moneda del presupuesto',
  location_or_origin: 'ubicación u origen del prospecto',
  property_use: 'uso previsto de la propiedad',
  remote_owner: 'si administra a distancia',
  special_requirements: 'necesidades especiales',
  timezone: 'zona horaria'
}

const EXTRACTED_FIELD_NAMES = Object.keys(FIELD_LABELS)

const extractedProperties = Object.fromEntries(
  EXTRACTED_FIELD_NAMES.map((name) => [
    name,
    {
      type: 'string',
      description: `Dato confirmado de ${FIELD_LABELS[name]}. Usa cadena vacía si aún no se conoce.`
    }
  ])
)

const LEAD_ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    language: {
      type: 'string',
      enum: LANGUAGES,
      description: 'Idioma dominante del prospecto: español, inglés o conversación mixta.'
    },
    primary_intent: {
      type: 'string',
      enum: INTENTS,
      description: 'Ruta comercial principal del mensaje actual considerando el historial.'
    },
    secondary_intents: {
      type: 'array',
      items: { type: 'string', enum: INTENTS },
      maxItems: 3,
      description: 'Otras rutas legítimas detectadas; no repitas la intención principal.'
    },
    urgency: {
      type: 'string',
      enum: URGENCIES,
      description: 'Emergency solo para riesgo inmediato a personas o propiedad.'
    },
    extracted: {
      type: 'object',
      additionalProperties: false,
      properties: extractedProperties,
      required: EXTRACTED_FIELD_NAMES,
      description: 'Datos confirmados por el usuario. Nunca inventes información.'
    },
    next_question: {
      type: 'string',
      description: 'Una sola pregunta de alto valor que avance la calificación; vacía si ya debe intervenir una persona.'
    },
    reply: {
      type: 'string',
      description: 'Respuesta para WhatsApp: útil, concreta, sin inventar precios ni disponibilidad y con máximo 700 caracteres.'
    },
    requires_human: {
      type: 'boolean',
      description: 'Verdadero para emergencia, negociación, pago, precio específico, reserva/cierre o prospecto listo.'
    },
    human_reason: {
      type: 'string',
      description: 'Motivo breve de escalamiento; vacío si no requiere humano.'
    },
    follow_up_hours: {
      type: 'integer',
      minimum: 0,
      maximum: 168,
      description: 'Horas recomendadas para seguimiento; 0 si no corresponde todavía.'
    },
    confidence: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      description: 'Confianza en la clasificación y extracción.'
    }
  },
  required: [
    'language',
    'primary_intent',
    'secondary_intents',
    'urgency',
    'extracted',
    'next_question',
    'reply',
    'requires_human',
    'human_reason',
    'follow_up_hours',
    'confidence'
  ]
}

module.exports = {
  EXTRACTED_FIELD_NAMES,
  FIELD_LABELS,
  INTENTS,
  LANGUAGES,
  LEAD_ANALYSIS_SCHEMA,
  ROUTE_REQUIREMENTS,
  URGENCIES
}
