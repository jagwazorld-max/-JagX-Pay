import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { LedgerValidationError, validateLedgerPosting, type LedgerPostingInput } from "./domain/ledger.js";
import {
  CardNotFoundError,
  CardService,
  CardValidationError,
  type CardStatus,
  type CardType,
  type Currency,
} from "./domain/cards.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const apiKey = process.env.JAGXPAY_API_KEY;
const isProduction = process.env.NODE_ENV === "production";

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port");
}
if (!apiKey || (isProduction && apiKey === "local-jagx-pay-dev-key")) {
  throw new Error("Set a strong JAGXPAY_API_KEY; the local example key is not allowed in production");
}

const cards = new CardService();
const dashboardPath = resolve(process.cwd(), "public/index.html");

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 8_192) throw new CardValidationError("Request body exceeds 8 KB");
    chunks.push(buffer);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new CardValidationError("Request body must be valid JSON");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CardValidationError("Request body must be a JSON object");
  }
  return value as Record<string, unknown>;
}

function authenticated(req: IncomingMessage): boolean {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(apiKey!);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

const server = createServer(async (req, res) => {
  const method = req.method ?? "GET";
  const pathname = new URL(req.url ?? "/", "http://localhost").pathname;

  if (method === "GET" && (pathname === "/" || pathname === "/dashboard")) {
    try {
      const html = await readFile(dashboardPath);
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:",
      });
      return res.end(html);
    } catch {
      return send(res, 503, { error: "DASHBOARD_UNAVAILABLE", message: "Dashboard file is not installed" });
    }
  }

  if (method === "GET" && pathname === "/health") {
    return send(res, 200, { ok: true, service: "JagX Pay Card API", environment: "sandbox" });
  }

  if (!pathname.startsWith("/v1/")) {
    return send(res, 404, { error: "NOT_FOUND", message: "Route not found" });
  }
  if (!authenticated(req)) {
    return send(res, 401, { error: "UNAUTHORIZED", message: "A valid bearer API key is required" });
  }

  try {
    if (method === "POST" && pathname === "/v1/ledger/validate") {
      const body = await readJson(req);
      const posting = validateLedgerPosting(body as unknown as LedgerPostingInput);
      const totalMinor = posting.entries
        .filter((entry) => entry.direction === "debit")
        .reduce((total, entry) => total + BigInt(entry.amount_minor), 0n);
      return send(res, 200, {
        data: {
          valid: true,
          reference: posting.reference,
          currency: posting.currency,
          total_minor: totalMinor.toString(),
          entry_count: posting.entries.length,
          entries: posting.entries,
        },
        environment: "sandbox",
        note: "Validation only. No ledger transaction was created and no funds were moved.",
      });
    }

    if (method === "GET" && pathname === "/v1/cards") {
      return send(res, 200, { data: cards.list(), environment: "sandbox" });
    }

    if (method === "POST" && pathname === "/v1/cards") {
      const body = await readJson(req);
      const card = cards.create({
        holderName: String(body.holderName ?? ""),
        type: body.type as CardType,
        currency: body.currency as Currency,
      });
      return send(res, 201, { data: card, environment: "sandbox" });
    }

    const match = pathname.match(/^\/v1\/cards\/([0-9a-f-]+)\/status$/i);
    if (method === "PATCH" && match) {
      const body = await readJson(req);
      const card = cards.setStatus(match[1]!, body.status as CardStatus);
      return send(res, 200, { data: card, environment: "sandbox" });
    }

    return send(res, 404, { error: "NOT_FOUND", message: "Route not found" });
  } catch (error) {
    if (error instanceof LedgerValidationError) {
      return send(res, 400, { error: "LEDGER_VALIDATION_ERROR", message: error.message });
    }
    if (error instanceof CardValidationError) {
      return send(res, 400, { error: "VALIDATION_ERROR", message: error.message });
    }
    if (error instanceof CardNotFoundError) {
      return send(res, 404, { error: "CARD_NOT_FOUND", message: error.message });
    }
    return send(res, 500, { error: "INTERNAL_ERROR", message: "An unexpected error occurred" });
  }
});

server.listen(port, host, () => {
  console.log(`JagX Pay sandbox dashboard and API listening on http://${host}:${port}`);
});

function shutdown(): void {
  server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
