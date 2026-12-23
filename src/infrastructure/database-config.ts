export interface DatabaseConfig {
  /** Secret connection string. Never log or return this value to API clients. */
  connectionString: string;
  maxConnections: number;
  connectionTimeoutMs: number;
}

export class DatabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseConfigError";
  }
}

function boundedInteger(
  raw: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  if (!/^\\d+$/.test(raw.trim())) {
    throw new DatabaseConfigError(`${label} must be an integer between ${minimum} and ${maximum}`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new DatabaseConfigError(`${label} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

/**
 * Reads optional PostgreSQL settings without opening a connection.
 * Missing configuration deliberately leaves the sandbox app database-free.
 */
export function readDatabaseConfig(
  env: Readonly<Record<string, string | undefined>>,
): DatabaseConfig | null {
  const connectionString = env.JAGXPAY_DATABASE_URL?.trim();
  if (!connectionString) return null;

  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new DatabaseConfigError("JAGXPAY_DATABASE_URL must be a valid PostgreSQL URL");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new DatabaseConfigError("JAGXPAY_DATABASE_URL must use the PostgreSQL protocol");
  }
  if (!parsed.hostname || !parsed.pathname || parsed.pathname === "/" || !parsed.username || !parsed.password) {
    throw new DatabaseConfigError("JAGXPAY_DATABASE_URL must include a host, database name, username and password");
  }

  const sslMode = parsed.searchParams.get("sslmode");
  if (sslMode !== "require" && sslMode !== "verify-full") {
    throw new DatabaseConfigError("JAGXPAY_DATABASE_URL must require TLS with sslmode=require or sslmode=verify-full");
  }

  return {
    connectionString,
    maxConnections: boundedInteger(env.JAGXPAY_DB_MAX_CONNECTIONS, 5, 1, 20, "JAGXPAY_DB_MAX_CONNECTIONS"),
    connectionTimeoutMs: boundedInteger(env.JAGXPAY_DB_CONNECTION_TIMEOUT_MS, 5_000, 1_000, 30_000, "JAGXPAY_DB_CONNECTION_TIMEOUT_MS"),
  };
}
