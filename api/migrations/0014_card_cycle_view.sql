-- A credit card's balance is really two numbers, and the difference is the
-- one that matters when you are deciding what to pay:
--
--   * billed   - spend that fell on or before the last statement date. This is
--                what the bank has asked for, and it is due on the due date.
--   * unbilled - spend since that statement. It rolls into the next bill and
--                is not owed yet.
--
-- Showing only a single total makes a card look more urgent than it is right
-- after a statement, and less urgent than it is right before one.

CREATE OR REPLACE FUNCTION last_statement_date(p_bill_day SMALLINT, p_today DATE)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_bill_day IS NULL THEN NULL
        -- This month's statement if it has already happened, otherwise last month's.
        WHEN EXTRACT(DAY FROM p_today) >= p_bill_day
            THEN make_date(
                EXTRACT(YEAR FROM p_today)::int,
                EXTRACT(MONTH FROM p_today)::int,
                LEAST(p_bill_day, EXTRACT(DAY FROM (date_trunc('month', p_today)
                     + INTERVAL '1 month - 1 day'))::int)::int)
        ELSE
            (SELECT make_date(
                EXTRACT(YEAR FROM prev)::int,
                EXTRACT(MONTH FROM prev)::int,
                LEAST(p_bill_day, EXTRACT(DAY FROM (date_trunc('month', prev)
                     + INTERVAL '1 month - 1 day'))::int)::int)
             FROM (SELECT (date_trunc('month', p_today) - INTERVAL '1 month')::date AS prev) x)
    END;
$$;

-- Next occurrence of the due day, on or after the statement.
CREATE OR REPLACE FUNCTION next_due_date(p_due_day SMALLINT, p_statement DATE)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_due_day IS NULL OR p_statement IS NULL THEN NULL
        WHEN p_due_day > EXTRACT(DAY FROM p_statement)
            THEN make_date(EXTRACT(YEAR FROM p_statement)::int,
                           EXTRACT(MONTH FROM p_statement)::int,
                           LEAST(p_due_day, EXTRACT(DAY FROM (date_trunc('month', p_statement)
                                + INTERVAL '1 month - 1 day'))::int)::int)
        ELSE (SELECT make_date(EXTRACT(YEAR FROM nxt)::int,
                               EXTRACT(MONTH FROM nxt)::int,
                               LEAST(p_due_day, EXTRACT(DAY FROM (date_trunc('month', nxt)
                                    + INTERVAL '1 month - 1 day'))::int)::int)
              FROM (SELECT (date_trunc('month', p_statement) + INTERVAL '1 month')::date AS nxt) x)
    END;
$$;

CREATE OR REPLACE VIEW account_card_cycle AS
SELECT a.id AS account_id,
       a.user_id,
       last_statement_date(a.bill_day, CURRENT_DATE) AS statement_date,
       next_due_date(a.due_day, last_statement_date(a.bill_day, CURRENT_DATE)) AS due_date,
       -- Owed on the last statement: negative ledger movement becomes a
       -- positive amount payable.
       COALESCE(-(a.opening_balance + (
           SELECT COALESCE(SUM(l.delta), 0) FROM account_ledger l
           WHERE l.account_id = a.id
             AND l.occurred_on <= last_statement_date(a.bill_day, CURRENT_DATE)
       )), 0)::NUMERIC(20,4) AS billed,
       COALESCE(-(
           SELECT COALESCE(SUM(l.delta), 0) FROM account_ledger l
           WHERE l.account_id = a.id
             AND l.occurred_on > last_statement_date(a.bill_day, CURRENT_DATE)
       ), 0)::NUMERIC(20,4) AS unbilled
FROM accounts a
WHERE a.kind = 'credit_card' AND a.bill_day IS NOT NULL;

ALTER VIEW account_card_cycle SET (security_invoker = true);
GRANT SELECT ON account_card_cycle TO pocketflow_app;
