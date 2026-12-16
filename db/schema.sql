-- JagX Pay initial PostgreSQL model.
-- Apply only after reviewing with the database/security owner.
-- Monetary values use integer minor units (kobo), never floating point.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE jagx_card_status AS ENUM ('pending', 'active', 'frozen', 'closed', 'failed');
CREATE TYPE jagx_card_type AS ENUM ('virtual', 'physical');
CREATE TYPE jagx_account_status AS ENUM ('pending', 'active', 'restricted', 'closed');
CREATE TYPE jagx_entry_direction AS ENUM ('debit', 'credit');

CREATE TABLE customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_auth_subject TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 120),
  country_code CHAR(2) NOT NULL DEFAULT 'NG',
  kyc_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (kyc_status IN ('not_started', 'pending', 'verified', 'rejected', 'review')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE wallet_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id),
  currency CHAR(3) NOT NULL CHECK (currency = 'NGN'),
  status jagx_account_status NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (customer_id, currency)
);

CREATE TABLE ledger_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  reference TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'posted', 'reversed', 'failed')),
  currency CHAR(3) NOT NULL CHECK (currency = 'NGN'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  posted_at TIMESTAMPTZ
);

CREATE TABLE ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES ledger_transactions(id),
  account_id UUID NOT NULL REFERENCES wallet_accounts(id),
  direction jagx_entry_direction NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL CHECK (currency = 'NGN'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ledger_entries_account_created_idx
  ON ledger_entries(account_id, created_at DESC);
CREATE INDEX ledger_entries_transaction_idx
  ON ledger_entries(transaction_id);

-- Store only processor-issued opaque references and display metadata.
-- Never store PAN, CVV, PIN, PIN block, or magnetic-stripe track data here.
CREATE TABLE payment_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id),
  wallet_account_id UUID REFERENCES wallet_accounts(id),
  issuer_code TEXT NOT NULL,
  issuer_card_ref TEXT NOT NULL UNIQUE,
  card_type jagx_card_type NOT NULL,
  status jagx_card_status NOT NULL DEFAULT 'pending',
  last4 CHAR(4),
  expiry_month SMALLINT CHECK (expiry_month BETWEEN 1 AND 12),
  expiry_year SMALLINT CHECK (expiry_year BETWEEN 2026 AND 2200),
  currency CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  environment TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_subject TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  request_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX audit_events_resource_idx
  ON audit_events(resource_type, resource_id, created_at DESC);

-- Ledger posting invariant:
-- For every posted transaction and currency, SUM(debits) = SUM(credits).
-- Enforce this in a single database transaction using a deferred constraint
-- trigger or a controlled posting function before enabling live money movement.
