import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PostgresLedgerRepository,
  type SqlExecutor,
} from "./postgres-ledger-repository.js";

const transaction = {
  id: "33333333-3333-4333-8333-333333333333",
  idempotency_key: "topup-request-001",
  reference: "JXP-TOPUP-001",
  description: "Sandbox test funding",
  currency: "NGN",
  status: "posted",
  created_at: "2026-12-23T12:00:00.000Z",
};

class FakeExecutor implements SqlExecutor {
  calls: Array<{ text: string; values: readonly unknown[] }> = [];

  constructor(private readonly responses: unknown[][]) {}

  async query<Row>(text: string, values: readonly unknown[] = []) {
    this.calls.push({ text, values });
    const rows = this.responses.shift() ?? [];
    return { rows: rows as Row[] };
  }
}

describe("PostgresLedgerRepository adapter", () => {
  it("calls the controlled posting function and reads back the committed transaction", async () => {
    const db = new FakeExecutor([[{ id: transaction.id }], [transaction]]);
    const repository = new PostgresLedgerRepository(db);
    const result = await repository.post({
      idempotency_key: transaction.idempotency_key,
      reference: transaction.reference,
      description: transaction.description,
      currency: "NGN",
      entries: [
        { account_id: "11111111-1111-4111-8111-111111111111", direction: "debit", amount_minor: "500" },
        { account_id: "22222222-2222-4222-8222-222222222222", direction: "credit", amount_minor: "500" },
      ],
    });

    assert.equal(result.id, transaction.id);
    assert.equal(result.status, "posted");
    assert.match(db.calls[0]!.text, /post_ledger_transaction/);
    assert.match(db.calls[1]!.text, /FROM ledger_transactions/);
    assert.equal(typeof db.calls[0]!.values[4], "string");
  });

  it("returns the derived account balance as a decimal string", async () => {
    const db = new FakeExecutor([[
      { account_id: "11111111-1111-4111-8111-111111111111", currency: "NGN", balance_minor: "9007199254740993", as_of: "2026-12-23T12:00:00.000Z" },
    ]]);
    const repository = new PostgresLedgerRepository(db);
    const result = await repository.getAccountBalance("11111111-1111-4111-8111-111111111111");

    assert.equal(result?.balance_minor, "9007199254740993");
    assert.equal(result?.currency, "NGN");
    assert.match(db.calls[0]!.text, /ledger_account_balances/);
  });

  it("returns null when the account has no visible balance row", async () => {
    const repository = new PostgresLedgerRepository(new FakeExecutor([[]]));
    assert.equal(await repository.getAccountBalance("11111111-1111-4111-8111-111111111111"), null);
  });

  it("maps database errors without leaking SQL details", async () => {
    const db: SqlExecutor = {
      async query<Row>() {
        throw Object.assign(new Error("private database detail"), { code: "23503" });
      },
    };
    const repository = new PostgresLedgerRepository(db);
    await assert.rejects(
      () => repository.getAccountBalance("11111111-1111-4111-8111-111111111111"),
      (error: unknown) => {
        assert.equal((error as Error).message, "Ledger account is missing or inactive");
        return true;
      },
    );
  });
});
