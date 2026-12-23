# JagX Pay

**A Nigeria-first payment technology and card-network project.**

JagX Pay is being built in stages: wallet and ledger foundations, issuer-partner card issuing, merchant acceptance, and eventually an independently governed payment scheme. The current application remains a **sandbox-only card lifecycle API**. It does not move real money, issue live cards, or connect to a payment network.

## Current milestone

- TypeScript HTTP API using Node.js built-ins.
- Sandbox card creation with opaque provider references.
- Card listing and freeze/unfreeze controls.
- Responsive sandbox card dashboard.
- Strict request validation and API-key gate.
- PostgreSQL baseline schema plus a controlled double-entry ledger migration.
- Derived ledger balances and idempotent balanced posting function.
- No storage or generation of real PAN, CVV, PIN, or track data.

## Dashboard

The responsive sandbox card console is served at `/` or `/dashboard` by the API process. Enter the server's `JAGXPAY_API_KEY` in the page to connect. The key is held only in page memory and is not persisted by the browser. The dashboard is sandbox-only.

## Run locally

Requires Node.js 20+.

```bash
npm install
cp .env.example .env
npm run dev
```

The development API key in `.env.example` is for local testing only. Set a long random `JAGXPAY_API_KEY` before running outside localhost. The server refuses to start in production without an explicitly configured key.

Open `http://localhost:3000/` in your browser for the card console.

```bash
curl http://localhost:3000/health
curl -H "Authorization: Bearer local-jagx-pay-dev-key" http://localhost:3000/v1/cards
```

Create a sandbox card:

```bash
curl -X POST http://localhost:3000/v1/cards \
  -H "Authorization: Bearer local-jagx-pay-dev-key" \
  -H "Content-Type: application/json" \
  -d '{"holderName":"Demo Customer","type":"virtual","currency":"NGN"}'
```

Freeze a sandbox card:

```bash
curl -X PATCH http://localhost:3000/v1/cards/CARD_ID/status \
  -H "Authorization: Bearer local-jagx-pay-dev-key" \
  -H "Content-Type: application/json" \
  -d '{"status":"frozen"}'
```

## API

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | Liveness check |
| POST | `/v1/ledger/validate` | Validate a balanced NGN ledger posting (no funds moved) |\n| GET | `/v1/cards` | List sandbox cards |
| POST | `/v1/cards` | Create a sandbox card reference |
| PATCH | `/v1/cards/:id/status` | Freeze or unfreeze a sandbox card |

All `/v1/*` routes require a bearer API key. Card creation is explicitly sandbox-only. The ledger validation route checks posting structure and balance only; it does not write to PostgreSQL or move money.

## Database

- Apply `db/schema.sql` first.
- Then review and apply `db/migrations/0002_atomic_ledger.sql` to a disposable PostgreSQL database.
- Read `docs/LEDGER.md` for the posting contract and current limitations.

The ledger function accepts only balanced NGN debit/credit entries and uses an idempotency key to prevent duplicate postings. It is a database foundation only; no transfer or payout endpoint is enabled.

## Architecture direction

```
Mobile / Web apps
       |
API gateway + identity
       |
Card lifecycle API ---- Issuer processor adapter (future, licensed partner)
       |
Ledger service -------- PostgreSQL double-entry ledger
       |
Risk / compliance ----- KYC, AML, sanctions, fraud controls
       |
Network switch -------- Scheme participants, certification, settlement
```

## Security and launch boundaries

- Never collect or persist raw card numbers, CVV, PIN, magnetic-stripe data, or card PIN blocks in JagX Pay application databases.
- Production card issuance must be performed through an appropriately licensed issuer/processor partner and its approved, PCI-scoped integration.
- Do not represent sandbox cards as usable payment cards.
- Production money movement requires balanced immutable ledger postings, idempotency, controlled reversals, reconciliation, audit trails, role separation and independent review.
- Secrets belong in a secrets manager, never in Git.
- Complete a threat model, independent security review, applicable PCI DSS/EMV work, and Nigerian regulatory assessment before production.

## Roadmap

1. **Sandbox foundation:** card lifecycle API, dashboard, schema, CI.
2. **Ledger foundation:** database posting function, idempotency and derived balances (migration authored; database execution and verification still pending).
3. **Wallet workflows:** authenticated customer wallets, funding/transfer/payout state machines, reversals and reconciliation.
4. **Issuer integration:** partner sandbox, tokenized card references, authorization webhooks.
5. **Merchant acceptance:** checkout, refunds, settlement reporting and dispute operations.
6. **JagX Network:** scheme rules, message specifications, issuer/acquirer certification and settlement interfaces.
7. **International:** licensed partners, local regulatory approvals and cross-border settlement.

See `docs/ARCHITECTURE.md`, `docs/SECURITY.md` and `docs/LEDGER.md`.
