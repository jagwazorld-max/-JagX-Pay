# JagX Pay Architecture

## Design principles

1. Sandbox-first: no live card credentials or real-money movement in this milestone.
2. Ledger correctness before payment features.
3. Issuer abstraction: JagX stores opaque issuer references, never raw card credentials.
4. Idempotent writes and auditable state transitions.
5. Least privilege, explicit environment separation, and fail-closed security.
6. Scheme ownership is a long-term programme involving regulation, participants, rules, certification, clearing and settlement—not just a card design.

## Logical components

- Client applications: customer app, merchant portal, operations console.
- Identity: OIDC authentication, MFA, customer identity and access policy.
- Card lifecycle: create, activate, freeze, unfreeze, close, replace; delegates credential issuance to a licensed issuer/processor.
- Ledger: double-entry journal in integer minor units, idempotency, reversals and reconciliation.
- Payment orchestration: payment intents, routing, provider adapters and webhook verification.
- Risk: velocity controls, device/session risk, sanctions/AML workflows, case management.
- Network switch (future): scheme message contracts, participant directory, routing, stand-in policy, clearing files and settlement reporting.
- Operations: immutable audit events, monitoring, alerting, incident response and customer support.

## Card issuance boundary

The future issuer adapter must use an approved partner API and its hosted/secure cardholder-data controls. JagX should receive a card token/reference and display-safe metadata only. Card creation in the current API is a local sandbox simulation and is not a usable card.

## Ledger rules

- Store amounts as integer kobo.
- Every posted transaction has at least two entries.
- Debits and credits balance per transaction and currency.
- Posted entries are immutable; corrections use linked reversal transactions.
- Enforce idempotency keys for every client-initiated financial command.
- Reconcile internal ledger totals against issuer, bank and processor statements.
- Never derive available balance from an untrusted client value.

## Deployment evolution

Start as a modular monolith. Extract services only when independent scaling, security boundaries or team ownership justify it. Keep database migrations versioned and reviewed. Separate sandbox and production credentials, databases and callback URLs.
