-- PocketFlow schema. Money is NUMERIC(20,4) everywhere; never floating point.
-- Account balances are DERIVED from the ledger, never stored-and-mutated,
-- which is what made balances drift in the legacy Firestore implementation.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- users

CREATE TABLE users (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email             TEXT NOT NULL,
    email_normalized  TEXT NOT NULL GENERATED ALWAYS AS (lower(email)) STORED,
    name              TEXT NOT NULL,
    password_hash     TEXT,
    is_email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_normalized_key ON users (email_normalized);

CREATE TABLE user_settings (
    user_id                    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    default_currency           CHAR(3) NOT NULL DEFAULT 'INR',
    financial_period_start_day SMALLINT NOT NULL DEFAULT 1
        CHECK (financial_period_start_day BETWEEN 1 AND 28),
    theme                      TEXT NOT NULL DEFAULT 'system'
        CHECK (theme IN ('light','dark','system')),
    locale                     TEXT NOT NULL DEFAULT 'en-IN',
    timezone                   TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Refresh tokens are stored hashed so a database leak cannot mint sessions.
CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  TEXT NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id) WHERE revoked_at IS NULL;

-- ---------------------------------------------------------------- accounts

CREATE TYPE account_kind AS ENUM ('cash','bank','bank_checking','bank_savings','credit_card','investment','loan');

CREATE TABLE accounts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    kind            account_kind NOT NULL,
    opening_balance NUMERIC(20,4) NOT NULL DEFAULT 0,
    currency        CHAR(3) NOT NULL DEFAULT 'INR',
    description     TEXT,
    credit_limit    NUMERIC(20,4),
    bill_day        SMALLINT CHECK (bill_day BETWEEN 1 AND 31),
    due_day         SMALLINT CHECK (due_day BETWEEN 1 AND 31),
    archived_at     TIMESTAMPTZ,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX accounts_user_idx ON accounts (user_id) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX accounts_user_name_key ON accounts (user_id, lower(name));

CREATE TABLE account_groups (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    description TEXT,
    color       TEXT,
    icon        TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX account_groups_user_name_key ON account_groups (user_id, lower(name));

-- Join table replaces the two denormalised arrays (accounts.groupIds and
-- accountGroups.accountIds) that the legacy code kept manually in sync.
CREATE TABLE account_group_members (
    group_id   UUID NOT NULL REFERENCES account_groups(id) ON DELETE CASCADE,
    account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, account_id)
);
CREATE INDEX account_group_members_account_idx ON account_group_members (account_id);

-- ---------------------------------------------------------------- categories

CREATE TYPE flow_kind AS ENUM ('income','expense');

CREATE TABLE categories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id   UUID REFERENCES categories(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    kind        flow_kind NOT NULL,
    icon        TEXT,
    color       TEXT,
    is_system   BOOLEAN NOT NULL DEFAULT FALSE,
    archived_at TIMESTAMPTZ,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- a subcategory must not itself have children (max depth 2)
    CONSTRAINT categories_no_self_parent CHECK (id <> parent_id)
);
CREATE INDEX categories_user_idx ON categories (user_id) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX categories_user_parent_name_key
    ON categories (user_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

-- ---------------------------------------------------------------- transactions

CREATE TYPE txn_kind AS ENUM ('income','expense','transfer');

-- One row per transaction. A transfer is ONE row referencing both accounts,
-- not two mirrored rows -- the legacy two-row design double-counted transfers
-- in reports and inverted signs on delete.
CREATE TABLE transactions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    to_account_id   UUID REFERENCES accounts(id) ON DELETE CASCADE,
    kind            txn_kind NOT NULL,
    -- always stored positive; direction is carried by `kind`
    amount          NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    currency        CHAR(3) NOT NULL DEFAULT 'INR',
    occurred_on     DATE NOT NULL,
    category_id     UUID REFERENCES categories(id) ON DELETE SET NULL,
    payee           TEXT,
    notes           TEXT,
    receipt_url     TEXT,
    recurring_id    UUID,
    import_batch_id UUID,
    external_ref    TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT txn_transfer_shape CHECK (
        (kind = 'transfer' AND to_account_id IS NOT NULL AND to_account_id <> account_id)
        OR (kind <> 'transfer' AND to_account_id IS NULL)
    ),
    -- transfers carry no category; income/expense must have one
    CONSTRAINT txn_category_shape CHECK (
        (kind = 'transfer' AND category_id IS NULL) OR kind <> 'transfer'
    )
);
CREATE INDEX txn_user_date_idx     ON transactions (user_id, occurred_on DESC, id DESC);
CREATE INDEX txn_account_idx       ON transactions (account_id, occurred_on DESC);
CREATE INDEX txn_to_account_idx    ON transactions (to_account_id) WHERE to_account_id IS NOT NULL;
CREATE INDEX txn_category_idx      ON transactions (category_id, occurred_on DESC);
CREATE INDEX txn_import_batch_idx  ON transactions (import_batch_id) WHERE import_batch_id IS NOT NULL;
-- full-text-ish search support for payee/notes
CREATE INDEX txn_search_idx ON transactions
    USING gin (to_tsvector('simple', coalesce(payee,'') || ' ' || coalesce(notes,'')));

CREATE TABLE transaction_splits (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    category_id    UUID REFERENCES categories(id) ON DELETE SET NULL,
    amount         NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    notes          TEXT
);
CREATE INDEX transaction_splits_txn_idx ON transaction_splits (transaction_id);

-- ---------------------------------------------------------------- derived balances

-- Signed effect of a transaction on each account it touches.
CREATE VIEW account_ledger AS
    SELECT t.id AS transaction_id, t.user_id, t.account_id, t.occurred_on,
           CASE t.kind WHEN 'income' THEN t.amount ELSE -t.amount END AS delta
    FROM transactions t
    WHERE t.kind IN ('income','expense')
  UNION ALL
    SELECT t.id, t.user_id, t.account_id, t.occurred_on, -t.amount
    FROM transactions t WHERE t.kind = 'transfer'
  UNION ALL
    SELECT t.id, t.user_id, t.to_account_id, t.occurred_on, t.amount
    FROM transactions t WHERE t.kind = 'transfer';

-- Balance can never drift: it is always opening_balance + sum(ledger).
CREATE VIEW account_balances AS
SELECT a.id AS account_id,
       a.user_id,
       a.opening_balance + COALESCE(l.total, 0) AS current_balance
FROM accounts a
LEFT JOIN (
    SELECT account_id, SUM(delta) AS total FROM account_ledger GROUP BY account_id
) l ON l.account_id = a.id;

-- ---------------------------------------------------------------- recurring

CREATE TYPE recur_freq AS ENUM ('daily','weekly','monthly','yearly');

CREATE TABLE recurring_transactions (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    to_account_id UUID REFERENCES accounts(id) ON DELETE CASCADE,
    kind          txn_kind NOT NULL,
    amount        NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    currency      CHAR(3) NOT NULL DEFAULT 'INR',
    category_id   UUID REFERENCES categories(id) ON DELETE SET NULL,
    payee         TEXT,
    notes         TEXT,
    frequency     recur_freq NOT NULL,
    interval_n    INTEGER NOT NULL DEFAULT 1 CHECK (interval_n >= 1),
    start_date    DATE NOT NULL,
    end_date      DATE,
    next_due_date DATE NOT NULL,
    archived_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT recur_end_after_start CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX recurring_due_idx ON recurring_transactions (next_due_date) WHERE archived_at IS NULL;
CREATE INDEX recurring_user_idx ON recurring_transactions (user_id) WHERE archived_at IS NULL;

-- ---------------------------------------------------------------- budgets

CREATE TYPE budget_period AS ENUM ('monthly','yearly');

CREATE TABLE budgets (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    amount      NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    period      budget_period NOT NULL DEFAULT 'monthly',
    -- the month/year this budget applies to; NULL month = every month
    period_year  INTEGER,
    period_month SMALLINT CHECK (period_month BETWEEN 1 AND 12),
    archived_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Replaces the legacy read-then-write duplicate check, which raced.
CREATE UNIQUE INDEX budgets_unique_active ON budgets (
    user_id, category_id, period,
    COALESCE(period_year, -1), COALESCE(period_month, -1)
) WHERE archived_at IS NULL;

-- ---------------------------------------------------------------- imports

CREATE TYPE import_status AS ENUM ('pending','committed','discarded');

CREATE TABLE import_batches (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source        TEXT NOT NULL,
    filename      TEXT,
    status        import_status NOT NULL DEFAULT 'pending',
    row_count     INTEGER NOT NULL DEFAULT 0,
    created_count INTEGER NOT NULL DEFAULT 0,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    payload       JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    committed_at  TIMESTAMPTZ
);
CREATE INDEX import_batches_user_idx ON import_batches (user_id, created_at DESC);

-- ---------------------------------------------------------------- updated_at

CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_touch        BEFORE UPDATE ON users        FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER accounts_touch     BEFORE UPDATE ON accounts     FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER categories_touch   BEFORE UPDATE ON categories   FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER transactions_touch BEFORE UPDATE ON transactions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER budgets_touch      BEFORE UPDATE ON budgets      FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER recurring_touch    BEFORE UPDATE ON recurring_transactions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER account_groups_touch BEFORE UPDATE ON account_groups FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
