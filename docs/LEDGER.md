# JagX Pay ledger foundation

This is a database foundation, not a live wallet or a payment rail.

## Apply order

1. Review and apply `db/schema.sql` to a disposable PostgreSQL database.
2. Review and apply `db/migrations/0002_atomic_ledger.sql`.
3. Confirm the migration and the tests in a non-production environment before considering any deployment.

The migration creates a separate ledger-account layer and links each existing wallet to its customer-wallet ledger account. It also creates a derived balance view and a single database function for balanced postings.

## Posting contract

Call `post_ledger_transaction` inside a database session with:
- a stable idempotency key (8–160 characters),
- a unique business reference,
- a description,
- currency `NGN`,
- at least two entry lines.

Every line must contain an existing active ledger account, a direction (`debit` or `credit`), and a positive integer amount in kobo. Debits must equal credits exactly. The function writes the transaction and entries and marks it posted in one PostgreSQL transaction. A retry with the same idempotency key and same request returns the original transaction; reusing the key for a different payload is rejected.

## Important limits

- Balances are derived from posted ledger entries; they are not independently mutable.
- The migration does not create a public transfer endpoint, top-up flow, payout flow, overdraft policy, reversal workflow, reconciliation job, or issuer integration.
- Provisioning operational/system ledger accounts requires an approved accounting design.
- The posting function is `SECURITY DEFINER`, has a fixed search path, and revokes execution from `PUBLIC`. A database administrator must grant `EXECUTE` only to the trusted application role and restrict direct table writes. This migration does not configure production roles or row-level security.
- No real customer funds should be accepted or moved until independent accounting, security, legal and regulatory reviews are complete.

## Application storage boundary

The TypeScript contract in `src/domain/ledger-repository.ts` defines the persistence boundary:

- `post(input)` must return only after an atomic database commit and must preserve database-enforced idempotency.
- `getAccountBalance(accountId)` reads the derived balance; it must never update a cached balance as the source of truth.
- Amounts remain integer-kobo decimal strings across the application boundary to avoid JavaScript floating-point precision loss.
- Repository implementations must map missing/inactive accounts, reference conflicts, idempotency conflicts, and storage failures to the declared repository error codes.

This is an interface only. No PostgreSQL driver, connection string, repository implementation, or database has been configured. The API currently exposes validation only; it does not call this repository or post ledger entries.

## PostgreSQL adapter

`src/infrastructure/postgres-ledger-repository.ts` implements the repository contract against a small parameterized SQL executor interface compatible with common PostgreSQL clients. It invokes only the controlled `post_ledger_transaction` function for writes and reads balances from `ledger_account_balances`. It does not write directly to ledger tables or introduce a database-driver dependency.

The adapter tests use a fake SQL executor. They verify query routing, decimal-string balance handling, missing balance behavior, and safe error mapping. These tests do not prove that the SQL migration runs successfully on PostgreSQL.

## Optional connection configuration

`src/infrastructure/database-config.ts` validates an optional `JAGXPAY_DATABASE_URL` without opening a network connection. It accepts PostgreSQL URLs only, requires `sslmode=require` or `sslmode=verify-full`, and bounds the future pool size and connection timeout. It never logs or returns the URL in error messages.

The connection URL remains unset in `.env.example`. The application does not load a PostgreSQL driver, create a pool, connect to a database, or invoke the ledger repository. Do not add a real URL until a dedicated JagX Pay database has been approved and the schema has been reviewed.

The test command includes both domain and infrastructure test files. These tests check TypeScript behavior only; they do not prove that the SQL migration runs successfully on PostgreSQL. Before integration, run both schema files against a disposable dedicated database, review the migration, and test concurrent idempotent requests and rollback behavior.
