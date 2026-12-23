const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const POSITIVE_INTEGER_PATTERN = /^[1-9][0-9]*$/;
const MAX_BIGINT = 9_223_372_036_854_775_807n;

export type LedgerDirection = "debit" | "credit";

export interface LedgerEntryInput {
  account_id: string;
  direction: LedgerDirection;
  /** Integer kobo represented as a decimal string to avoid JS precision loss. */
  amount_minor: string;
}

export interface LedgerPostingInput {
  idempotency_key: string;
  reference: string;
  description: string;
  currency: "NGN";
  entries: LedgerEntryInput[];
}

export class LedgerValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerValidationError";
  }
}

/**
 * Validates the same invariants enforced by post_ledger_transaction().
 * This is validation only; it does not post, reserve, or move funds.
 */
export function validateLedgerPosting(input: LedgerPostingInput): LedgerPostingInput {
  if (!input || typeof input !== "object") {
    throw new LedgerValidationError("Posting must be an object");
  }

  const idempotencyKey = input.idempotency_key?.trim();
  const reference = input.reference?.trim();
  const description = input.description?.trim();

  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 160) {
    throw new LedgerValidationError("idempotency_key must be 8–160 characters");
  }
  if (!reference || reference.length < 3 || reference.length > 160) {
    throw new LedgerValidationError("reference must be 3–160 characters");
  }
  if (!description || description.length < 3 || description.length > 240) {
    throw new LedgerValidationError("description must be 3–240 characters");
  }
  if (input.currency !== "NGN") {
    throw new LedgerValidationError("Only NGN ledger postings are enabled");
  }
  if (!Array.isArray(input.entries) || input.entries.length < 2) {
    throw new LedgerValidationError("At least two ledger entries are required");
  }

  let debits = 0n;
  let credits = 0n;

  for (const [index, entry] of input.entries.entries()) {
    if (!entry || typeof entry !== "object") {
      throw new LedgerValidationError(`entries[${index}] must be an object`);
    }
    if (!UUID_PATTERN.test(entry.account_id)) {
      throw new LedgerValidationError(`entries[${index}].account_id must be a UUID`);
    }
    if (entry.direction !== "debit" && entry.direction !== "credit") {
      throw new LedgerValidationError(`entries[${index}].direction must be debit or credit`);
    }
    if (typeof entry.amount_minor !== "string" || !POSITIVE_INTEGER_PATTERN.test(entry.amount_minor)) {
      throw new LedgerValidationError(`entries[${index}].amount_minor must be a positive integer string`);
    }

    const amount = BigInt(entry.amount_minor);
    if (amount > MAX_BIGINT) {
      throw new LedgerValidationError(`entries[${index}].amount_minor exceeds PostgreSQL BIGINT`);
    }

    if (entry.direction === "debit") debits += amount;
    else credits += amount;
  }

  if (debits === 0n || credits === 0n || debits !== credits) {
    throw new LedgerValidationError("Total debits must equal total credits exactly");
  }

  return {
    idempotency_key: idempotencyKey,
    reference,
    description,
    currency: "NGN",
    entries: input.entries.map((entry) => ({
      account_id: entry.account_id,
      direction: entry.direction,
      amount_minor: entry.amount_minor,
    })),
  };
}
