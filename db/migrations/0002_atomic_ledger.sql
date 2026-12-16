-- JagX Pay migration 0002: controlled, balanced double-entry ledger.
-- Run after db/schema.sql. This migration does not enable external money movement.

CREATE TYPE jagx_ledger_account_kind AS ENUM (
  'customer_wallet', 'safeguarded_funds', 'fees_revenue', 'settlement_clearing'
);

CREATE TABLE ledger_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id),
  account_kind jagx_ledger_account_kind NOT NULL,
  currency CHAR(3) NOT NULL CHECK (currency = 'NGN'),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'restricted', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (account_kind = 'customer_wallet' AND customer_id IS NOT NULL)
    OR (account_kind <> 'customer_wallet' AND customer_id IS NULL)
  )
);

CREATE UNIQUE INDEX ledger_accounts_customer_wallet_uq
  ON ledger_accounts(customer_id, currency)
  WHERE account_kind = 'customer_wallet';

ALTER TABLE wallet_accounts
  ADD COLUMN ledger_account_id UUID UNIQUE REFERENCES ledger_accounts(id);

INSERT INTO ledger_accounts (customer_id, account_kind, currency, status)
SELECT customer_id, 'customer_wallet', currency,
       CASE WHEN status = 'active' THEN 'active' ELSE 'restricted' END
FROM wallet_accounts;

UPDATE wallet_accounts wa
SET ledger_account_id = la.id
FROM ledger_accounts la
WHERE la.customer_id = wa.customer_id
  AND la.currency = wa.currency
  AND la.account_kind = 'customer_wallet';

ALTER TABLE wallet_accounts
  ALTER COLUMN ledger_account_id SET NOT NULL;

ALTER TABLE ledger_entries
  DROP CONSTRAINT ledger_entries_account_id_fkey;

ALTER TABLE ledger_entries
  ADD CONSTRAINT ledger_entries_account_id_fkey
  FOREIGN KEY (account_id) REFERENCES ledger_accounts(id);

ALTER TABLE ledger_transactions
  ADD COLUMN request_hash TEXT;

UPDATE ledger_transactions
SET request_hash = encode(digest(id::text, 'sha256'), 'hex')
WHERE request_hash IS NULL;

ALTER TABLE ledger_transactions
  ALTER COLUMN request_hash SET NOT NULL;

CREATE INDEX ledger_transactions_status_created_idx
  ON ledger_transactions(status, created_at DESC);

-- Signed balance is derived from posted entries only, never stored as a mutable value.
CREATE OR REPLACE VIEW ledger_account_balances AS
SELECT
  a.id AS account_id,
  a.customer_id,
  a.account_kind,
  a.currency,
  COALESCE(SUM(
    CASE
      WHEN t.id IS NULL THEN 0
      WHEN e.direction = 'credit' THEN e.amount_minor
      ELSE -e.amount_minor
    END
  ), 0)::BIGINT AS balance_minor
FROM ledger_accounts a
LEFT JOIN ledger_entries e ON e.account_id = a.id
LEFT JOIN ledger_transactions t ON t.id = e.transaction_id AND t.status = 'posted'
WHERE a.status <> 'closed'
GROUP BY a.id, a.customer_id, a.account_kind, a.currency;

-- Post a complete transaction atomically. Input entries:
-- [{"account_id":"uuid","direction":"debit|credit","amount_minor":100}]
CREATE OR REPLACE FUNCTION post_ledger_transaction(
  p_idempotency_key TEXT,
  p_reference TEXT,
  p_description TEXT,
  p_currency CHAR(3),
  p_entries JSONB
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $
DECLARE
  v_transaction_id UUID;
  v_hash TEXT;
  v_existing_hash TEXT;
  v_count INTEGER;
  v_debits NUMERIC;
  v_credits NUMERIC;
  v_entry JSONB;
  v_account_id UUID;
  v_direction jagx_entry_direction;
  v_amount BIGINT;
BEGIN
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) NOT BETWEEN 8 AND 160 THEN
    RAISE EXCEPTION 'Invalid idempotency key' USING ERRCODE = '22023';
  END IF;
  IF p_reference IS NULL OR length(trim(p_reference)) NOT BETWEEN 3 AND 160 THEN
    RAISE EXCEPTION 'Invalid transaction reference' USING ERRCODE = '22023';
  END IF;
  IF p_description IS NULL OR length(trim(p_description)) NOT BETWEEN 3 AND 240 THEN
    RAISE EXCEPTION 'Invalid transaction description' USING ERRCODE = '22023';
  END IF;
  IF p_currency <> 'NGN' THEN
    RAISE EXCEPTION 'Unsupported ledger currency' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'Entries must be a JSON array' USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*),
         COALESCE(SUM((e->>'amount_minor')::NUMERIC)
           FILTER (WHERE e->>'direction' = 'debit'), 0),
         COALESCE(SUM((e->>'amount_minor')::NUMERIC)
           FILTER (WHERE e->>'direction' = 'credit'), 0)
  INTO v_count, v_debits, v_credits
  FROM jsonb_array_elements(p_entries) AS e;

  IF v_count < 2 OR v_debits <= 0 OR v_credits <= 0 OR v_debits <> v_credits THEN
    RAISE EXCEPTION 'Ledger entries must contain at least two lines and balance exactly' USING ERRCODE = '23514';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries)
  LOOP
    BEGIN
      v_account_id := (v_entry->>'account_id')::UUID;
      v_direction := (v_entry->>'direction')::jagx_entry_direction;
      v_amount := (v_entry->>'amount_minor')::BIGINT;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Malformed ledger entry' USING ERRCODE = '22023';
    END;

    IF (v_entry->>'amount_minor') !~ '^[1-9][0-9]*

    PERFORM 1 FROM ledger_accounts
    WHERE id = v_account_id
      AND currency = p_currency
      AND status = 'active'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ledger account is missing, inactive, or has a different currency' USING ERRCODE = '23503';
    END IF;
  END LOOP;

  v_hash := encode(digest(jsonb_build_object(
    'reference', p_reference,
    'description', p_description,
    'currency', p_currency,
    'entries', p_entries
  )::text, 'sha256'), 'hex');

  INSERT INTO ledger_transactions
    (idempotency_key, reference, description, status, currency, request_hash)
  VALUES
    (p_idempotency_key, p_reference, p_description, 'pending', p_currency, v_hash)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_transaction_id;

  IF v_transaction_id IS NULL THEN
    SELECT id, request_hash INTO v_transaction_id, v_existing_hash
    FROM ledger_transactions
    WHERE idempotency_key = p_idempotency_key
    FOR UPDATE;

    IF v_existing_hash <> v_hash THEN
      RAISE EXCEPTION 'Idempotency key was already used with a different request' USING ERRCODE = '23505';
    END IF;
    RETURN v_transaction_id;
  END IF;

  INSERT INTO ledger_entries (transaction_id, account_id, direction, amount_minor, currency)
  SELECT v_transaction_id,
         (e->>'account_id')::UUID,
         (e->>'direction')::jagx_entry_direction,
         (e->>'amount_minor')::BIGINT,
         p_currency
  FROM jsonb_array_elements(p_entries) AS e;

  UPDATE ledger_transactions
  SET status = 'posted', posted_at = now()
  WHERE id = v_transaction_id;

  RETURN v_transaction_id;
END;
$$;

REVOKE ALL ON FUNCTION post_ledger_transaction(TEXT, TEXT, TEXT, CHAR, JSONB) FROM PUBLIC;

COMMENT ON FUNCTION post_ledger_transaction(TEXT, TEXT, TEXT, CHAR, JSONB) IS
  'SECURITY DEFINER posting entry point; grant EXECUTE only to the trusted application database role.';
 OR v_amount <= 0 THEN
      RAISE EXCEPTION 'Ledger amounts must be positive integer minor units' USING ERRCODE = '22023';
    END IF;

    PERFORM 1 FROM ledger_accounts
    WHERE id = v_account_id
      AND currency = p_currency
      AND status = 'active'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ledger account is missing, inactive, or has a different currency' USING ERRCODE = '23503';
    END IF;
  END LOOP;

  v_hash := encode(digest(jsonb_build_object(
    'reference', p_reference,
    'description', p_description,
    'currency', p_currency,
    'entries', p_entries
  )::text, 'sha256'), 'hex');

  INSERT INTO ledger_transactions
    (idempotency_key, reference, description, status, currency, request_hash)
  VALUES
    (p_idempotency_key, p_reference, p_description, 'pending', p_currency, v_hash)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_transaction_id;

  IF v_transaction_id IS NULL THEN
    SELECT id, request_hash INTO v_transaction_id, v_existing_hash
    FROM ledger_transactions
    WHERE idempotency_key = p_idempotency_key
    FOR UPDATE;

    IF v_existing_hash <> v_hash THEN
      RAISE EXCEPTION 'Idempotency key was already used with a different request' USING ERRCODE = '23505';
    END IF;
    RETURN v_transaction_id;
  END IF;

  INSERT INTO ledger_entries (transaction_id, account_id, direction, amount_minor, currency)
  SELECT v_transaction_id,
         (e->>'account_id')::UUID,
         (e->>'direction')::jagx_entry_direction,
         (e->>'amount_minor')::BIGINT,
         p_currency
  FROM jsonb_array_elements(p_entries) AS e;

  UPDATE ledger_transactions
  SET status = 'posted', posted_at = now()
  WHERE id = v_transaction_id;

  RETURN v_transaction_id;
END;
$$;

COMMENT ON FUNCTION post_ledger_transaction(TEXT, TEXT, TEXT, CHAR, JSONB) IS
  'Atomically posts balanced NGN double-entry transactions; safe idempotency replay returns the original transaction.';
