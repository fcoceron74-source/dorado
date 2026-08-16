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
- Google Cloud Run;
- Google Sheets API and Application Default Credentials;
- Google Cloud Logging;
- Whapi as the third-party WhatsApp transport.

## Resilience

When Gemini returns a quota error, timeout, network failure, or invalid response, Sofia sends a safe language-matched fallback, preserves the lead, records the failure, and creates a recovery task. A model failure should not become a silent customer failure.

## Local setup

```bash
npm ci
npm run check
npm test
node index.js
```

Copy the variable names in `dorado.env.additions.example` into a local `.env`; never commit real values. Google Sheets is optional in local development but required for the XPRIZE production demonstration.

## Judge access

The submission provides a Cloud Run URL, protected demo key, request example, and expected result through Devpost testing instructions. No payment or account is required for testing.

## Prior-work disclosure

The team brought pre-existing operational experience and generic software boilerplate. The Dorado business, Sofia operating workflow, Gemini structured decision layer, bilingual qualification logic, resilience behavior, CRM structure, tests, and deployment were developed during the official submission period. See the Devpost narrative and evidence index for dated details.

## Third-party integrations

Whapi is used under its applicable terms as a WhatsApp transport. Google and open-source dependencies retain their respective trademarks and licenses. No credentials, customer PII, payment evidence, or private production records belong in the public repository.
