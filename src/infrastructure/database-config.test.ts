import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DatabaseConfigError,
  readDatabaseConfig,
} from "./database-config.js";

const validEnvironment = {
  JAGXPAY_DATABASE_URL: "postgresql://jagx_user:secret@db.example.test:5432/jagx_pay?sslmode=require",
};

describe("readDatabaseConfig", () => {
  it("keeps the database optional until a dedicated target is configured", () => {
    assert.equal(readDatabaseConfig({}), null);
    assert.equal(readDatabaseConfig({ JAGXPAY_DATABASE_URL: "  " }), null);
  });

  it("accepts a PostgreSQL URL with TLS and safe defaults", () => {
    const config = readDatabaseConfig(validEnvironment);
    assert.ok(config);
    assert.equal(config.maxConnections, 5);
    assert.equal(config.connectionTimeoutMs, 5_000);
    assert.equal(config.connectionString, validEnvironment.JAGXPAY_DATABASE_URL);
  });

  it("accepts stricter TLS and bounded pool settings", () => {
    const config = readDatabaseConfig({
      JAGXPAY_DATABASE_URL: "postgres://user:pass@db.example.test:5432/jagx_pay?sslmode=verify-full",
      JAGXPAY_DB_MAX_CONNECTIONS: "10",
      JAGXPAY_DB_CONNECTION_TIMEOUT_MS: "12000",
    });
    assert.equal(config?.maxConnections, 10);
    assert.equal(config?.connectionTimeoutMs, 12_000);
  });

  it("rejects malformed URLs and non-PostgreSQL protocols without echoing secrets", () => {
    assert.throws(() => readDatabaseConfig({
      JAGXPAY_DATABASE_URL: "not a url",
    }), DatabaseConfigError);
    assert.throws(() => readDatabaseConfig({
      JAGXPAY_DATABASE_URL: "https://user:secret@db.example.test/jagx_pay",
    }), DatabaseConfigError);
  });

  it("rejects URLs without credentials, database name, or required TLS", () => {
    const invalid = [
      "postgresql://db.example.test:5432/jagx_pay?sslmode=require",
      "postgresql://user:pass@db.example.test:5432?sslmode=require",
      "postgresql://user:pass@db.example.test:5432/jagx_pay?sslmode=disable",
      "postgresql://user:pass@db.example.test:5432/jagx_pay",
    ];
    for (const connectionString of invalid) {
      assert.throws(() => readDatabaseConfig({
        JAGXPAY_DATABASE_URL: connectionString,
      }), DatabaseConfigError);
    }
  });

  it("rejects unsafe or malformed pool settings", () => {
    assert.throws(() => readDatabaseConfig({
      ...validEnvironment,
      JAGXPAY_DB_MAX_CONNECTIONS: "0",
    }), DatabaseConfigError);
    assert.throws(() => readDatabaseConfig({
      ...validEnvironment,
      JAGXPAY_DB_CONNECTION_TIMEOUT_MS: "not-a-number",
    }), DatabaseConfigError);
  });
});
