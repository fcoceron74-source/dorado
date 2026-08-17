# Cloud Run Environment Checklist

Generated: 2026-08-16 22:58 America/Tijuana
Base commit audited: 72ac3240b634ef222cb224a6365a354ebd35dfc4
Candidate branch: xprize-cloud-run-hardening-20260816 on top of base commit.

Do not copy secret values into this document. Report only PRESENT, MISSING, PENDING_PACO_SECRET, OPTIONAL, or NOT_CONFIGURED.

| Variable | Classification | Secret or normal | Consumed in code | Current state |
| --- | --- | --- | --- | --- |
| GEMINI_API_KEY | REQUIRED_FOR_JUDGE_DEMO | Secret | `index.js:createApplication` -> `createGeminiClient`; `src/gemini-client.js:analyze` | PENDING_PACO_SECRET |
| GEMINI_MODEL | OPTIONAL_WITH_DEFAULT | Normal | `index.js:createApplication`, `/api/status` | OPTIONAL, defaults to `gemini-flash-latest` |
| DEMO_API_KEY | REQUIRED_FOR_JUDGE_DEMO | Secret | `index.js:validateDemoKey`, `POST /webhook`, `/api/status` | PENDING_PACO_SECRET |
| WHAPI_WEBHOOK_SECRET | REQUIRED_FOR_SAFE_PUBLIC_DEPLOY; REQUIRED_FOR_LIVE_WHAPI | Secret | `index.js:validateWebhookSecret`, `POST /webhook/whapi`, `/api/status` | PENDING_PACO_SECRET |
| WHAPI_TOKEN | REQUIRED_FOR_LIVE_WHAPI | Secret | `index.js:sendWhapiMessage`, `/api/status`, startup warning | NOT_CONFIGURED for first judge deploy |
| WHAPI_CHANNEL_ID | OPTIONAL_HARDENING | Normal/sensitive channel id | `index.js:POST /webhook/whapi` channel filter | OPTIONAL |
| ALERT_CHAT_ID | REQUIRED_TO_CLAIM_REAL_HUMAN_ALERT_DELIVERY | Normal/sensitive chat id | `index.js:POST /webhook/whapi` human alert branch | OPTIONAL until live alert delivery is claimed |
| SPREADSHEET_ID | GOOGLE_SHEETS_ONLY | Normal/sensitive sheet id | `index.js:createStore`; `src/store.js:createStore` | NOT_CONFIGURED |
| PORT | OPTIONAL | Normal | `index.js` server listen | OPTIONAL, Cloud Run injects it |
| NODE_ENV | OPTIONAL | Normal | Dockerfile sets production; app does not branch on it | OPTIONAL |
| K_SERVICE | OPTIONAL | Cloud Run automatic normal metadata | `/api/status` runtime detection | OPTIONAL, Cloud Run sets it |

## Cloud Run Notes

- Judge demo minimum secrets for a safe public deploy: `GEMINI_API_KEY`, `DEMO_API_KEY`, `WHAPI_WEBHOOK_SECRET`.
- `WHAPI_WEBHOOK_SECRET` is required for the first deploy even when `WHAPI_TOKEN` is intentionally absent.
- `POST /webhook` is fail-closed: if `DEMO_API_KEY` is missing in Cloud Run it returns `503 demo_not_configured`; if the request key is missing/wrong it returns `401 unauthorized_demo`.
- `POST /webhook/whapi` is fail-closed: if `WHAPI_WEBHOOK_SECRET` is missing in Cloud Run it returns `503 webhook_not_configured`; if the request secret is missing/wrong it returns `401 unauthorized_webhook`.
- `/api/status` reports configuration, not verification: `manualDemoConfigured`, `webhookProtectionConfigured`, `whapiTransportConfigured`, `humanAlertConfigured`, and `deploymentHardened`.
- `/api/status` is operational only when either manual demo configuration (`GEMINI_API_KEY` + `DEMO_API_KEY`) or Whapi transport configuration (`GEMINI_API_KEY` + `WHAPI_TOKEN` + `WHAPI_WEBHOOK_SECRET`) is true.
- `deploymentHardened` requires `GEMINI_API_KEY`, `DEMO_API_KEY`, and `WHAPI_WEBHOOK_SECRET`.
- Do not claim real human alert delivery until `ALERT_CHAT_ID` is configured and an alert path is tested.
- Do not put `WHAPI_TOKEN` in the first judge deploy unless live WhatsApp transport is intentionally being tested.
- Google Sheets should use Cloud Run service identity / Application Default Credentials. Do not place credential JSON files in the image.
- Until `SPREADSHEET_ID` is configured and verified, state remains `memory_only`: no persistent CRM or Google Sheets claim.
- Cold starts may lose in-memory conversation state before Sheets/DB persistence is connected; do not claim 24/7 durable follow-up yet.
- Live Whapi and Gemini-on-Cloud-Run claims remain unverified until the smoke script is run against the deployed service and evidence is pasted back.

## Prepared Local Checks

- CI workflow: `.github/workflows/ci.yml` runs `npm ci`, `npm run check`, `npm test`, `npm audit --omit=dev --audit-level=high`, `test -x scripts/cloud-run-smoke-test.sh`, `bash -n scripts/cloud-run-smoke-test.sh`, and `docker build -t dorado-ci .`; call CI or Docker verified only for a GitHub Actions run that passes on the pushed candidate SHA.
- Cloud Run smoke script: `scripts/cloud-run-smoke-test.sh <SERVICE_URL>` verifies `/api/status`, unauthenticated `401` behavior, protected `/webhook`, duplicate detection, and emergency escalation without echoing the demo key.

## Outdated Or Removed From `.env.example`

| Name | Classification | Reason |
| --- | --- | --- |
| ANTHROPIC_API_KEY | UNUSED_OR_OUTDATED | This Node runtime does not reference Anthropic or AgentKit. |
| GOOGLE_CREDENTIALS_PATH | UNUSED_OR_OUTDATED | Cloud Run should use service identity / ADC, not a credential file inside the image. |
| WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_VERIFY_TOKEN | UNUSED_OR_OUTDATED | Meta Cloud API is not implemented in this runtime. |
| NUMERO_PACO, NOMBRE_NEGOCIO, CIUDAD | UNUSED_OR_OUTDATED | Not referenced by `index.js` or `src/*`. |
