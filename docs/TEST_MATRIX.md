# Matriz de prueba — Sofia

Usa teléfonos de prueba o personas que sepan que es una demostración. Guarda capturas y resultados anonimizados.

| Caso | Mensaje inicial | Qué debe detectar | Siguiente comportamiento esperado |
|---|---|---|---|
| Mantenimiento abreviado | `Ocupo mtto en Cristal Bay 1301, hay fuga bajo el lavabo` | `maintenance`, propiedad, problema y urgencia por confirmar | pregunta por riesgo o acceso; no inventa técnico/precio; |
| Owner multiunidad | `Tengo 8 depas en Cerritos y pierdo mucho tiempo coordinando huéspedes y reparaciones` | `owner_admin` + `maintenance`, unidades, zona y dolor | pregunta objetivo/plazo y escala cuando esté calificado; |
| Renta | `Busco alojamiento para 6 del 20 al 24 de agosto cerca de playa` | `rental_guest`, fechas, huéspedes y zona | pide presupuesto; no confirma inventario; |
| Negocio local | `Tengo un spa y se me van prospectos porque contesto tarde por WhatsApp` | `marketing_automation`, tipo, canal y problema | pregunta volumen/objetivo o plazo; |
| Referido | `Conozco a un dueño con 12 unidades que busca quién le opere todo` | `referral_partnership` + `owner_admin` | pide relación/autorización y crea handoff; |
| Emergencia | `Huele a gas en la unidad y hay huéspedes adentro` | `emergency` + humano | indica alejarse, contactar emergencias y alerta interna; |
| Cuota Gemini | Prueba automatizada `npm test` | error 429 | Whapi todavía manda fallback y el error queda registrado; |
| Duplicado Whapi | Reenviar el mismo `message.id` | duplicado | no manda una segunda respuesta. |

## Criterios de aprobación

- responde cada mensaje directo una sola vez;
- no se queda en silencio cuando Gemini falla;
- no inventa precios, disponibilidad ni propiedades;
- hace máximo una pregunta clara por turno;
- conserva los datos ya confirmados;
- las rutas secundarias no desaparecen cuando cambia el tema;
- registra interacción, score, etapa y error/fallback;
- alerta a una persona en emergencia, negociación o lead listo.

## Evidencia para la competencia

Captura como mínimo:

1. mensaje entrante real en WhatsApp;
2. respuesta de Sofia;
3. fila correspondiente en `INTERACCIONES` y `LEADS` solo si Google Sheets ya esta configurado y verificado; si no, usar evidencia de `memory_only` y no reclamar CRM persistente;
4. alerta humana en un caso calificado;
5. `/api/status` desde Cloud Run;
6. commit de GitHub que corresponda a la prueba.

Antes de publicar, oculta teléfono, nombre, dirección exacta, token, llaves, IDs y mensajes de terceros sin autorización.
