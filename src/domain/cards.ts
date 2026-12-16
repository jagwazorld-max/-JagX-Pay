import { randomUUID } from "node:crypto";

export type CardType = "virtual" | "physical";
export type CardStatus = "active" | "frozen" | "closed";
export type Currency = "NGN";

export interface Card {
  id: string;
  holderName: string;
  type: CardType;
  status: CardStatus;
  currency: Currency;
  /** Opaque reference only; PAN/CVV/PIN are never held by this service. */
  providerCardRef: string;
  last4: string;
  createdAt: string;
  updatedAt: string;
  environment: "sandbox";
}

export interface CreateCardInput {
  holderName: string;
  type: CardType;
  currency: Currency;
}

export class CardValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardValidationError";
  }
}

export class CardNotFoundError extends Error {
  constructor() {
    super("Card not found");
    this.name = "CardNotFoundError";
  }
}

export class CardService {
  private readonly cards = new Map<string, Card>();

  create(input: CreateCardInput): Card {
    const holderName = input.holderName.trim();
    if (holderName.length < 2 || holderName.length > 80) {
      throw new CardValidationError("holderName must be between 2 and 80 characters");
    }
    if (input.type !== "virtual" && input.type !== "physical") {
      throw new CardValidationError("type must be virtual or physical");
    }
    if (input.currency !== "NGN") {
      throw new CardValidationError("Only NGN is enabled in this sandbox milestone");
    }

    const now = new Date().toISOString();
    const card: Card = {
      id: randomUUID(),
      holderName,
      type: input.type,
      status: "active",
      currency: input.currency,
      providerCardRef: `sandbox_${randomUUID().replaceAll("-", "")}`,
      // Clearly fictional display suffix; it is not a payment credential.
      last4: "0000",
      createdAt: now,
      updatedAt: now,
      environment: "sandbox",
    };
    this.cards.set(card.id, card);
    return card;
  }

  list(): Card[] {
    return [...this.cards.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  setStatus(id: string, status: CardStatus): Card {
    const existing = this.cards.get(id);
    if (!existing) throw new CardNotFoundError();
    if (!["active", "frozen", "closed"].includes(status)) {
      throw new CardValidationError("status must be active, frozen, or closed");
    }
    if (existing.status === "closed" && status !== "closed") {
      throw new CardValidationError("Closed cards cannot be reactivated");
    }
    const updated: Card = { ...existing, status, updatedAt: new Date().toISOString() };
    this.cards.set(id, updated);
    return updated;
  }
}
