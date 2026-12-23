import type { LedgerPostingInput } from "./ledger.js";

/** Persisted transaction returned only after the database commits successfully. */
export interface PostedLedgerTransaction {
  id: string;
  idempotency_key: string;
  reference: string;
  description: string;
  currency: "NGN";
  status: "posted";
  created_at: string;
}

/** A derived balance. Amounts are integer kobo encoded as decimal strings. */
export interface LedgerAccountBalance {
  account_id: string;
  currency: "NGN";
  /** Positive is net credit; negative is net debit. */
  balance_minor: string;
  as_of: string;
}

export interface LedgerRepository {
  /**
   * Atomically persists a balanced posting.
   * Implementations must enforce database-level idempotency and must not
   * report success until the database transaction has committed.
   */
  post(input: LedgerPostingInput): Promise<PostedLedgerTransaction>;

  /** Reads the balance derived from posted ledger entries only. */
  getAccountBalance(accountId: string): Promise<LedgerAccountBalance | null>;
}

export class LedgerRepositoryError extends Error {
  constructor(
    message: string,
    readonly code: "ACCOUNT_NOT_FOUND" | "ACCOUNT_INACTIVE" | "REFERENCE_CONFLICT" | "IDEMPOTENCY_CONFLICT" | "STORAGE_UNAVAILABLE",
  ) {
    super(message);
    this.name = "LedgerRepositoryError";
  }
}
