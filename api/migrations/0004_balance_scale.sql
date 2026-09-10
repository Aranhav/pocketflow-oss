-- Postgres infers the scale of a NUMERIC sum from its inputs, so a zero balance
-- came back as "0" while a non-zero one came back as "0.0000". Pinning the cast
-- means the API always emits the same shape and clients never have to normalise.
--
-- CREATE OR REPLACE cannot change a view column's type, so the view is dropped
-- and rebuilt.
DROP VIEW IF EXISTS account_balances;

CREATE VIEW account_balances AS
SELECT a.id AS account_id,
       a.user_id,
       (a.opening_balance + COALESCE(l.total, 0))::NUMERIC(20,4) AS current_balance
FROM accounts a
LEFT JOIN (
    SELECT account_id, SUM(delta) AS total FROM account_ledger GROUP BY account_id
) l ON l.account_id = a.id;

ALTER VIEW account_balances SET (security_invoker = true);
GRANT SELECT ON account_balances TO pocketflow_app;
