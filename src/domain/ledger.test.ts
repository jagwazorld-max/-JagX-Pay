import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LedgerValidationError, validateLedgerPosting } from "./ledger.js";

const wallet = "11111111-1111-4111-8111-111111111111";
const clearing = "22222222-2222-4222-8222-222222222222";

const validPosting = {
  idempotency_key: "topup-request-001",
  reference: "JXP-TOPUP-001",
  description: "Sandbox test funding",
  currency: "NGN" as const,
  entries: [
    { account_id: wallet, direction: "credit" as const, amount_minor: "125000" },
    { account_id: clearing, direction: "debit" as const, amount_minor: "125000" },
  ],
};

describe("ledger posting validation (no funds moved)", () => {
  it("accepts balanced integer-kobo entries and preserves decimal strings", () => {
    const result = validateLedgerPosting(validPosting);
    assert.equal(result.entries[0]?.amount_minor, "125000");
    assert.equal(result.currency, "NGN");
  });

  it("rejects unbalanced postings", () => {
    assert.throws(
      () => validateLedgerPosting({
        ...validPosting,
        entries: [
          { ...validPosting.entries[0]!, amount_minor: "100" },
          { ...validPosting.entries[1]!, amount_minor: "99" },
        ],
      }),
      LedgerValidationError,
    );
  });

  it("rejects fractional, zero, negative, and unsafe amounts", () => {
    for (const amount_minor of ["0", "-1", "1.5", "01", "9223372036854775808"]) {
      assert.throws(
        () => validateLedgerPosting({
          ...validPosting,
          entries: [
            { ...validPosting.entries[0]!, amount_minor },
            { ...validPosting.entries[1]!, amount_minor },
          ],
        }),
        LedgerValidationError,
      );
    }
  });

  it("rejects malformed account IDs and unsupported currencies", () => {
    assert.throws(
      () => validateLedgerPosting({
        ...validPosting,
        entries: [
          { ...validPosting.entries[0]!, account_id: "not-a-uuid" },
          validPosting.entries[1]!,
        ],
      }),
      LedgerValidationError,
    );
    assert.throws(
      () => validateLedgerPosting({ ...validPosting, currency: "USD" as "NGN" }),
      LedgerValidationError,
    );
  });

  it("normalizes surrounding whitespace in request identifiers", () => {
    const result = validateLedgerPosting({
      ...validPosting,
      idempotency_key: "  topup-request-001  ",
    });
    assert.equal(result.idempotency_key, "topup-request-001");
  });
});
