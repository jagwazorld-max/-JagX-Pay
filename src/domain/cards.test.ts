import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CardNotFoundError, CardService, CardValidationError } from "./cards.js";

describe("CardService (sandbox)", () => {
  it("creates a virtual NGN card reference without exposing credentials", () => {
    const service = new CardService();
    const card = service.create({ holderName: "Demo User", type: "virtual", currency: "NGN" });
    assert.equal(card.environment, "sandbox");
    assert.equal(card.status, "active");
    assert.equal(card.last4, "0000");
    assert.match(card.providerCardRef, /^sandbox_/);
    assert.equal("pan" in card, false);
    assert.equal("cvv" in card, false);
  });

  it("freezes and unfreezes a card", () => {
    const service = new CardService();
    const card = service.create({ holderName: "Demo User", type: "physical", currency: "NGN" });
    assert.equal(service.setStatus(card.id, "frozen").status, "frozen");
    assert.equal(service.setStatus(card.id, "active").status, "active");
  });

  it("does not allow a closed card to be reactivated", () => {
    const service = new CardService();
    const card = service.create({ holderName: "Demo User", type: "virtual", currency: "NGN" });
    service.setStatus(card.id, "closed");
    assert.throws(() => service.setStatus(card.id, "active"), CardValidationError);
  });

  it("rejects unsupported currencies and missing cards", () => {
    const service = new CardService();
    assert.throws(
      () => service.create({ holderName: "Demo User", type: "virtual", currency: "USD" as "NGN" }),
      CardValidationError,
    );
    assert.throws(() => service.setStatus("missing", "frozen"), CardNotFoundError);
  });
});
