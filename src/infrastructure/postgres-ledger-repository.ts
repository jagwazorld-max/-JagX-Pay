import type { LedgerPostingInput } from "../domain/ledger.js";
import {
  LedgerRepositoryError,
  type LedgerAccountBalance,
  type LedgerRepository,
  type PostedLedgerTransaction,
} from "../domain/ledger-repository.js";

/** Minimal pg-compatible query surface; no driver is coupled to the domain. */
export interface SqlQueryResult<Row> {
  rows: Row[];
}

export interface SqlExecutor {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<SqlQueryResult<Row>>;
}

interface TransactionRow {
  id: string;
  idempotency_key: string;
  reference: string;
  description: string;
  currency: string;
  status: string;
  created_at: Date | string;
}

interface BalanceRow {
  account_id: string;
  currency: string;
  balance_minor: string | number | bigint;
  as_of: Date | string;
}

function asPostedTransaction(row: TransactionRow): PostedLedgerTransaction {
  if (row.currency !== "NGN" || row.status !== "posted") {
    throw new LedgerRepositoryError("Database returned a transaction that is not posted NGN", "STORAGE_UNAVAILABLE");
  }
  return {
    id: row.id,
    idempotency_key: row.idempotency_key,
    reference: row.reference,
    description: row.description,
    currency: "NGN",
    status: "posted",
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
  };
}

function mapDatabaseError(error: unknown): LedgerRepositoryError {
  const candidate = error as { code?: string; constraint?: string };
  if (candidate?.code === "23503") {
    return new LedgerRepositoryError("Ledger account is missing or inactive", "ACCOUNT_NOT_FOUND");
  }
  if (candidate?.code === "23505" && candidate.constraint?.includes("idempotency")) {
    return new LedgerRepositoryError("Idempotency key conflicts with an existing request", "IDEMPOTENCY_CONFLICT");
  }
  if (candidate?.code === "23505") {
    return new LedgerRepositoryError("Transaction reference already exists", "REFERENCE_CONFLICT");
  }
  return new LedgerRepositoryError("Ledger storage operation failed", "STORAGE_UNAVAILABLE");
}

/**
 * PostgreSQL adapter for the controlled posting function and derived balance view.
 * The database function performs posting atomically; this adapter never writes
 * ledger tables directly.
 */
export class PostgresLedgerRepository implements LedgerRepository {
  constructor(private readonly db: SqlExecutor) {}

  async post(input: LedgerPostingInput): Promise<PostedLedgerTransaction> {
    try {
      const posted = await this.db.query<{ id: string }>(
        "SELECT post_ledger_transaction($1, $2, $3, $4, $5::jsonb) AS id",
        [
          input.idempotency_key,
          input.reference,
          input.description,
          input.currency,
          JSON.stringify(input.entries),
        ],
      );
      const transactionId = posted.rows[0]?.id;
      if (!transactionId) {
        throw new LedgerRepositoryError("Posting function returned no transaction ID", "STORAGE_UNAVAILABLE");
      }

      const result = await this.db.query<TransactionRow>(
        `SELECT id, idempotency_key, reference, description, currency, status, created_at
         FROM ledger_transactions WHERE id = $1`,
        [transactionId],
      );
      const row = result.rows[0];
      if (!row) {
        throw new LedgerRepositoryError("Committed ledger transaction could not be read back", "STORAGE_UNAVAILABLE");
      }
      return asPostedTransaction(row);
    } catch (error) {
      if (error instanceof LedgerRepositoryError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async getAccountBalance(accountId: string): Promise<LedgerAccountBalance | null> {
    try {
      const result = await this.db.query<BalanceRow>(
        `SELECT account_id, currency, balance_minor::text AS balance_minor, now() AS as_of
         FROM ledger_account_balances WHERE account_id = $1`,
        [accountId],
      );
      const row = result.rows[0];
      if (!row) return null;
      if (row.currency !== "NGN") {
        throw new LedgerRepositoryError("Database returned an unsupported ledger currency", "STORAGE_UNAVAILABLE");
      }
      return {
        account_id: row.account_id,
        currency: "NGN",
        balance_minor: String(row.balance_minor),
        as_of: row.as_of instanceof Date ? row.as_of.toISOString() : new Date(row.as_of).toISOString(),
      };
    } catch (error) {
      if (error instanceof LedgerRepositoryError) throw error;
      throw mapDatabaseError(error);
    }
  }
}
