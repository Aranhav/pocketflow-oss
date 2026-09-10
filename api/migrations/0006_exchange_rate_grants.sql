-- `INSERT ... ON CONFLICT DO UPDATE` reads the conflicting row, so the writing
-- role needs SELECT as well as INSERT/UPDATE. Without it the rate refresh
-- fails with "permission denied" the moment a day's row already exists.
GRANT SELECT ON exchange_rates TO pocketflow_system;

-- Rates are shared reference data. The serving role reads them and nothing
-- more, so a bug in a request handler cannot rewrite every user's rates.
-- (The default privileges from 0003 handed it full DML on any new table.)
REVOKE INSERT, UPDATE, DELETE ON exchange_rates FROM pocketflow_app;
