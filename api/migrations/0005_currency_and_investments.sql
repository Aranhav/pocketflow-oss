-- ============================================================ multi-currency
--
-- Every rate is stored against a single pivot (USD), so a currency needs one
-- row per day rather than one row per pair per day. Converting A->B is then
-- amount * usd_rate(B) / usd_rate(A), and adding a currency costs one row.
--
-- Rates are global reference data, not user data, so no row-level security --
-- but the app role gets SELECT only; refreshing happens under the system role.

CREATE TABLE exchange_rates (
    currency   CHAR(3) NOT NULL,
    as_of      DATE    NOT NULL,
    -- units of `currency` per 1 USD
    usd_rate   NUMERIC(24,10) NOT NULL CHECK (usd_rate > 0),
    source     TEXT NOT NULL DEFAULT 'open.er-api.com',
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (currency, as_of)
);
CREATE INDEX exchange_rates_lookup ON exchange_rates (currency, as_of DESC);

GRANT SELECT ON exchange_rates TO pocketflow_app;
GRANT INSERT, UPDATE ON exchange_rates TO pocketflow_system;

-- Rate for a currency on a date: the most recent quote at or before that date,
-- falling back to the earliest known quote so a transaction dated before our
-- first snapshot still converts instead of vanishing from a SUM.
CREATE OR REPLACE FUNCTION fx_usd_rate(p_currency CHAR(3), p_on DATE)
RETURNS NUMERIC AS $$
    SELECT COALESCE(
      (SELECT usd_rate FROM exchange_rates
        WHERE currency = p_currency AND as_of <= p_on
        ORDER BY as_of DESC LIMIT 1),
      (SELECT usd_rate FROM exchange_rates
        WHERE currency = p_currency
        ORDER BY as_of ASC LIMIT 1)
    );
$$ LANGUAGE sql STABLE;

-- Historical conversion: uses the rate as it stood on the transaction's date,
-- so restating last year's spending does not shift when today's rate moves.
--
-- Returns NULL when a rate is genuinely unknown rather than silently treating
-- the amount as already-converted, which would understate or inflate totals.
CREATE OR REPLACE FUNCTION fx_convert(
    p_amount NUMERIC, p_from CHAR(3), p_to CHAR(3), p_on DATE
) RETURNS NUMERIC AS $$
    SELECT CASE
        WHEN p_amount IS NULL THEN NULL
        WHEN p_from = p_to THEN p_amount
        ELSE p_amount * fx_usd_rate(p_to, p_on) / NULLIF(fx_usd_rate(p_from, p_on), 0)
    END;
$$ LANGUAGE sql STABLE;

-- ============================================================== investments
--
-- Deposits and recurring plans are *projected* from their terms rather than
-- stored as a running value, so a balance can never go stale. Market-linked
-- holdings have no formula, so they carry a manual current value instead.

CREATE TYPE investment_kind AS ENUM (
    'fd', 'rd', 'sip', 'lumpsum', 'stock', 'mutual_fund',
    'ppf', 'nps', 'bond', 'gold', 'other'
);

CREATE TYPE compounding_freq AS ENUM (
    'simple', 'annual', 'half_yearly', 'quarterly', 'monthly', 'daily'
);

CREATE TABLE investments (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- which account holds it; kept even if the account is archived
    account_id             UUID REFERENCES accounts(id) ON DELETE SET NULL,
    name                   TEXT NOT NULL,
    kind                   investment_kind NOT NULL,
    currency               CHAR(3) NOT NULL DEFAULT 'INR',
    principal              NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (principal >= 0),
    monthly_contribution   NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (monthly_contribution >= 0),
    rate_percent           NUMERIC(9,4)  NOT NULL DEFAULT 0,
    compounding            compounding_freq NOT NULL DEFAULT 'quarterly',
    start_date             DATE NOT NULL,
    maturity_date          DATE,
    -- market-linked holdings: what it is worth right now, stated by the user
    current_value_override NUMERIC(20,4) CHECK (current_value_override IS NULL OR current_value_override >= 0),
    notes                  TEXT,
    archived_at            TIMESTAMPTZ,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT investments_matures_after_start
        CHECK (maturity_date IS NULL OR maturity_date >= start_date),
    -- something has to be invested, either up front or per month
    CONSTRAINT investments_has_money
        CHECK (principal > 0 OR monthly_contribution > 0 OR current_value_override > 0)
);

CREATE INDEX investments_user_idx ON investments (user_id) WHERE archived_at IS NULL;
CREATE INDEX investments_account_idx ON investments (account_id);

ALTER TABLE investments ENABLE ROW LEVEL SECURITY;
ALTER TABLE investments FORCE ROW LEVEL SECURITY;
CREATE POLICY investments_isolation ON investments
    USING (user_id = current_app_user())
    WITH CHECK (user_id = current_app_user());
CREATE POLICY investments_system ON investments TO pocketflow_system
    USING (true) WITH CHECK (true);

CREATE TRIGGER investments_touch BEFORE UPDATE ON investments
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

GRANT SELECT, INSERT, UPDATE, DELETE ON investments TO pocketflow_app;
