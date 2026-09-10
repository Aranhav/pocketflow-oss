-- Splitting the cycle by date alone produced a negative "unbilled" whenever a
-- statement had been paid, because a payment is just a positive movement after
-- the statement date. That is arithmetically fine and completely unreadable.
--
-- What a cardholder wants is the pair the bank shows them:
--
--   * payable     - how much of the last statement is still unpaid. Once you
--                   pay the bill this is zero, which is the whole point.
--   * outstanding - everything currently owed, statement and new spend alike.
--
-- So payments and new spend since the statement are counted separately rather
-- than netted against each other.

CREATE OR REPLACE VIEW account_card_cycle AS
WITH cycle AS (
    SELECT a.id AS account_id,
           a.user_id,
           a.opening_balance,
           last_statement_date(a.bill_day, CURRENT_DATE) AS statement_date,
           a.due_day
    FROM accounts a
    WHERE a.kind = 'credit_card' AND a.bill_day IS NOT NULL
),
movement AS (
    SELECT c.account_id,
           -- Owed as at the statement.
           COALESCE(-(c.opening_balance + COALESCE(SUM(l.delta)
               FILTER (WHERE l.occurred_on <= c.statement_date), 0)), 0) AS billed,
           -- Paid off since then (positive movements reduce the debt).
           COALESCE(SUM(l.delta) FILTER (
               WHERE l.occurred_on > c.statement_date AND l.delta > 0), 0) AS paid_since,
           -- Fresh spend since then.
           COALESCE(-SUM(l.delta) FILTER (
               WHERE l.occurred_on > c.statement_date AND l.delta < 0), 0) AS spent_since
    FROM cycle c
    LEFT JOIN account_ledger l ON l.account_id = c.account_id
    GROUP BY c.account_id, c.opening_balance, c.statement_date
)
SELECT c.account_id,
       c.user_id,
       c.statement_date,
       next_due_date(c.due_day, c.statement_date) AS due_date,
       -- Never negative: overpaying a bill leaves nothing payable, not a credit
       -- demand.
       GREATEST(m.billed - m.paid_since, 0)::NUMERIC(20,4) AS billed,
       m.spent_since::NUMERIC(20,4) AS unbilled
FROM cycle c
JOIN movement m ON m.account_id = c.account_id;

ALTER VIEW account_card_cycle SET (security_invoker = true);
GRANT SELECT ON account_card_cycle TO pocketflow_app;
