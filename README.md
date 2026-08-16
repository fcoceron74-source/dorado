# Dorado

**Bilingual AI operations for cross-border small service businesses.**

Dorado is a new AI-operated service business created during the Build with Gemini XPRIZE submission period. Its operating agent, Sofia, turns Spanish, U.S. English, or Spanglish customer conversations into structured opportunities, next-best questions, CRM records, and human handoffs.

## Small Business Services

Dorado first serves property, hospitality, and local service businesses in Mazatlán, Mexico. It supports local customers as well as international travelers, snowbirds, investors, and remote owners who need bilingual communication and reliable local coordination.

Supported routes:

- maintenance;
- rental and guest requests;
- owner/property administration;
- buying and selling;
- marketing and lead automation;
- referrals and partnerships.

## AI-native operations

Gemini performs semantic classification, multi-opportunity detection, confirmed-fact extraction, urgency analysis, bilingual response generation, and next-question selection. Deterministic Node.js rules validate the structured output, calculate lead priority, persist state, deduplicate webhook retries, and trigger human escalation.

Humans approve safety-sensitive, financial, contractual, availability, pricing, and negotiation decisions. Dorado does not invent property, price, legal, tax, availability, or return information.

## Stack

- Gemini API structured output;
- Node.js and Express;
- Google Cloud Run-ready container and deployment target (public URL pending independent verification);
- Google Sheets API path and Application Default Credentials support (implemented, but not configured in the verified local run);
- Google Cloud Logging for deployed runtime observability;
- Whapi integration as the third-party WhatsApp transport (included, but judge end-to-end transport is not yet independently verified).

## Resilience

When Gemini returns a quota error, timeout, network failure, or invalid response, Sofia sends a safe language-matched fallback, preserves the lead, records the failure, and creates a recovery task. A model failure should not become a silent customer failure.

## Local setup

```bash
npm ci
npm run check
npm test
node index.js
```

Copy `.env.example` to `.env` and provide local values; never commit `.env`. The currently verified demo run uses memory-only persistence — Google Sheets integration exists in code but is not configured in the verified local run.

## Judge access

A protected Cloud Run demonstration URL, demo key, request example, and expected result will be published through Devpost testing instructions once the deployment is independently verified. Until then, the system can be verified locally with the steps above; the automated test suite (`npm test`) and the resilience behavior described here are already verified. No payment or account is required for testing.

## Prior-work disclosure

The team brought pre-existing operational experience and generic software boilerplate. The Dorado business, Sofia operating workflow, Gemini structured decision layer, bilingual qualification logic, resilience behavior, CRM structure, tests, and deployment preparation were developed during the official submission period. See the Devpost narrative and evidence index for dated details.

## Third-party integrations

Whapi is used under its applicable terms as a WhatsApp transport. Google and open-source dependencies retain their respective trademarks and licenses. No credentials, customer PII, payment evidence, or private production records belong in the public repository.
