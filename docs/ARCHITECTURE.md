# Arquitectura de Sofia Lead Engine

## Flujo por mensaje

1. Whapi envía `messages.post` a `/webhook/whapi`.
2. Node valida secreto, canal, tipo, chat directo, eco y duplicados.
3. Gemini recibe el mensaje normalizado, conocimiento autorizado y estado previo.
4. Gemini devuelve JSON bajo un esquema fijo: rutas, urgencia, datos, respuesta, siguiente pregunta y escalamiento.
5. Node sanea campos, combina turnos, calcula score y etapa con reglas deterministas.
6. El estado se guarda en memoria y, si existe `SPREADSHEET_ID`, también en Sheets.
7. Whapi envía la respuesta. Los casos listos o urgentes generan una alerta separada a `ALERT_CHAT_ID`.

## Separación de responsabilidades

| Capa | Decide |
|---|---|
| Gemini | significado, intención, extracción semántica y redacción; entiende variantes como `mtto`, errores y lenguaje informal; |
| Node | validación, score, etapa, deduplicación, límites, fallback, persistencia y escalamiento; |
| Knowledge | información autorizada que puede usar Sofia; |
| Google Sheets | estado, evidencia y cola operativa; |
| Humano | precios, disponibilidad, pagos, contratos, negociación y decisiones sensibles. |

## Archivos

| Archivo | Función |
|---|---|
| `index.js` | HTTP, Whapi, seguridad, status y alertas. |
| `src/gemini-client.js` | prompt maestro y salida JSON estructurada. |
| `src/lead-config.js` | rutas, campos requeridos y esquema. |
| `src/lead-logic.js` | saneamiento, score, etapas, fallback y alertas. |
| `src/sofia-engine.js` | ciclo completo de una conversación. |
| `src/store.js` | memoria, Google Sheets y evidencia local. |
| `knowledge/*.md` | verdad de negocio autorizada; no guardar secretos. |

## Score actual

El score no es una predicción de compra. Es una prioridad operativa explicable basada en:

- ruta identificada;
- porcentaje de campos requeridos confirmados;
- presupuesto y plazo;
- autoridad para decidir;
- urgencia;
- confianza de la extracción.

Score alto, emergencia o `requires_human` mueve el caso a `ready_for_handoff`. Los umbrales se ajustan en `src/lead-logic.js` después de observar conversaciones reales.

## Privacidad

Sheets contiene datos operativos y mensajes. Limita acceso al equipo, define retención y no publiques esos registros en GitHub o Devpost. Para evidencia pública usa conversaciones anonimizadas y consentimiento cuando aparezcan terceros.
