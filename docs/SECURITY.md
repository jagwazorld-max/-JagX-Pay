# JagX Pay Security Baseline

## Never store in JagX application databases

- Full primary account number (PAN)
- Card verification code/value (CVV/CVC)
- PIN or PIN block
- Magnetic-stripe track data
- Issuer private keys or processor secrets in source control

Use issuer-hosted capture or approved tokenization components. Minimize PCI scope and validate the design with a qualified assessor.

## API baseline

- TLS at every external boundary.
- Strong secrets from a secrets manager; rotate and scope credentials.
- OIDC sessions and MFA for customers and staff.
- Role-based access control and maker-checker approval for sensitive operations.
- Rate limits, request size limits, schema validation and abuse monitoring.
- Idempotency keys on payment and card lifecycle commands.
- Verify webhook signatures, timestamps and replay windows.
- Never log authentication headers, full identity documents or payment credentials.
- Keep audit records append-only and access-controlled.

## Financial correctness

- PostgreSQL transactions for ledger posting.
- Integer minor currency units.
- Balanced double-entry journal.
- Immutable posted entries and explicit reversals.
- Daily and event-driven reconciliation.
- Alerts for ledger imbalance, duplicate events, delayed settlement and suspicious velocity.

## Before production

- Threat model and independent penetration test.
- Nigerian regulatory/legal assessment and required approvals.
- Contracted licensed issuer, acquirer and settlement partners.
- Applicable PCI DSS validation and EMV/contactless certification.
- Fraud, AML/CFT, sanctions screening, KYC and complaints processes.
- Disaster recovery, backups, incident response and business continuity tests.
