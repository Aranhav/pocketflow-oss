-- The statement day belongs to the *new* cycle, not the one being billed.
--
-- A card with a statement day of the 15th bills what was spent from the 15th of
-- last month up to the end of the 14th. Something bought on the 15th itself
-- appears on the *next* statement -- which is how the bank reads it, and what a
-- cardholder means when they say "my bill closes on the 15th".
--
-- 0014/0015 put the boundary one day late: `occurred_on <= statement_date`
-- swept the statement day itself into the amount payable, so a purchase made on
-- the morning of the 15th was demanded as though it had been billed already.
--
-- With bill day D, the statement dated D of month M covers
--
--     [ D of month M-1 , D-1 of month M ]      (both ends inclusive)
--
-- and everything from D onwards is unbilled. The window itself is worked out in
-- the API (see api/src/cards.rs), which is also where it is unit-tested; the
-- database owns only *which* statement is current and what falls either side of
-- it.

-- One month's occurrence of a day, clamped to the length of that month: a
-- statement day of the 31st falls on the 30th in April and the 28th in a
-- non-leap February, because there is no other day it could fall on.
CREATE OR REPLACE FUNCTION cycle_day_in_month(p_day SMALLINT, p_month DATE)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT make_date(
        EXTRACT(YEAR FROM p_month)::int,
        EXTRACT(MONTH FROM p_month)::int,
        LEAST(
            GREATEST(p_day::int, 1),
            EXTRACT(DAY FROM (date_trunc('month', p_month) + INTERVAL '1 month - 1 day'))::int
        ));
$$;

-- The statement most recently issued, on or before `p_today`.
--
-- Comparing against the *clamped* day matters: on 28 February a card that bills
-- on the 31st has already had February's statement, and the previous version --
-- which compared the raw 31 against the day of the month -- answered January's,
-- backdating the whole cycle by a month.
CREATE OR REPLACE FUNCTION last_statement_date(p_bill_day SMALLINT, p_today DATE)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_bill_day IS NULL THEN NULL
        WHEN p_today >= cycle_day_in_month(p_bill_day, p_today)
            THEN cycle_day_in_month(p_bill_day, p_today)
        ELSE cycle_day_in_month(
            p_bill_day, (date_trunc('month', p_today) - INTERVAL '1 month')::date)
    END;
$$;

-- The first due day strictly after the statement.
--
-- "Strictly after" rather than "on or after the statement day", so a card whose
-- due day has been clamped onto the statement day -- statement on 28 February,
-- due day 30 -- asks for the money next month rather than the same morning it
-- was billed.
CREATE OR REPLACE FUNCTION next_due_date(p_due_day SMALLINT, p_statement DATE)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_due_day IS NULL OR p_statement IS NULL THEN NULL
        WHEN cycle_day_in_month(p_due_day, p_statement) > p_statement
            THEN cycle_day_in_month(p_due_day, p_statement)
        ELSE cycle_day_in_month(
            p_due_day, (date_trunc('month', p_statement) + INTERVAL '1 month')::date)
    END;
$$;

-- Same two numbers as 0015 -- what the statement still asks for, and what has
-- been spent since -- split on the corrected boundary.
CREATE OR REPLACE VIEW account_card_cycle AS
WITH cycle AS (
    SELECT a.id AS account_id,
           a.user_id,
           a.opening_balance,
           a.due_day,
           last_statement_date(a.bill_day, CURRENT_DATE) AS statement_date
    FROM accounts a
    WHERE a.kind = 'credit_card' AND a.bill_day IS NOT NULL
),
movement AS (
    SELECT c.account_id,
           -- Owed as at the statement: everything dated before the statement
           -- day, the statement day itself excluded.
           COALESCE(-(c.opening_balance + COALESCE(SUM(l.delta)
               FILTER (WHERE l.occurred_on < c.statement_date), 0)), 0) AS billed,
           -- Paid off since then (positive movements reduce the debt).
           COALESCE(SUM(l.delta) FILTER (
               WHERE l.occurred_on >= c.statement_date AND l.delta > 0), 0) AS paid_since,
           -- Fresh spend, starting with the statement day itself.
           COALESCE(-SUM(l.delta) FILTER (
               WHERE l.occurred_on >= c.statement_date AND l.delta < 0), 0) AS spent_since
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
