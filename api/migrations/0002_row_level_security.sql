-- Hard, database-enforced tenant isolation.
--
-- Every request runs inside a transaction that sets `app.user_id`. Postgres
-- then refuses to return or write a row belonging to anyone else, so a missing
-- `WHERE user_id = ...` in application code is a failed query rather than a
-- data leak. FORCE makes the policies apply to the table owner too, which is
-- the role the API actually connects as.

CREATE OR REPLACE FUNCTION current_app_user() RETURNS uuid AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

-- Tables owned directly by a user.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts','account_groups','categories','transactions',
    'recurring_transactions','budgets','import_batches',
    'refresh_tokens','user_settings'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I_isolation ON %I USING (user_id = current_app_user())
                                        WITH CHECK (user_id = current_app_user())', t, t);
  END LOOP;
END $$;

-- users has no user_id column; it keys on id.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_isolation ON users
  USING (id = current_app_user())
  WITH CHECK (id = current_app_user());

-- Children reached through their parent row.
ALTER TABLE transaction_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_splits FORCE ROW LEVEL SECURITY;
CREATE POLICY transaction_splits_isolation ON transaction_splits
  USING (EXISTS (SELECT 1 FROM transactions t
                 WHERE t.id = transaction_id AND t.user_id = current_app_user()))
  WITH CHECK (EXISTS (SELECT 1 FROM transactions t
                      WHERE t.id = transaction_id AND t.user_id = current_app_user()));

ALTER TABLE account_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_group_members FORCE ROW LEVEL SECURITY;
CREATE POLICY account_group_members_isolation ON account_group_members
  USING (EXISTS (SELECT 1 FROM account_groups g
                 WHERE g.id = group_id AND g.user_id = current_app_user()))
  WITH CHECK (EXISTS (SELECT 1 FROM account_groups g
                      WHERE g.id = group_id AND g.user_id = current_app_user()));

-- Registration, login, token refresh and the recurring worker legitimately act
-- outside a single user's scope. They run as this role, which is exempt by
-- policy rather than by switching RLS off.
--
-- The membership is granted WITH INHERIT FALSE deliberately: without it the API
-- role would passively inherit the bypass on every query and the isolation
-- above would be decorative. Reaching the exemption requires an explicit
-- `SET LOCAL ROLE pocketflow_system`, which only the few system paths do.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pocketflow_system') THEN
    CREATE ROLE pocketflow_system;
  END IF;
END $$;

DO $$
DECLARE app_role text := current_user;
BEGIN
  EXECUTE format('GRANT pocketflow_system TO %I WITH INHERIT FALSE', app_role);
  EXECUTE format('GRANT ALL ON ALL TABLES IN SCHEMA public TO pocketflow_system');
  EXECUTE format('GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO pocketflow_system');
  EXECUTE format('GRANT USAGE ON SCHEMA public TO pocketflow_system');
END $$;

CREATE POLICY users_system ON users TO pocketflow_system USING (true) WITH CHECK (true);
CREATE POLICY user_settings_system ON user_settings TO pocketflow_system USING (true) WITH CHECK (true);
CREATE POLICY refresh_tokens_system ON refresh_tokens TO pocketflow_system USING (true) WITH CHECK (true);
CREATE POLICY categories_system ON categories TO pocketflow_system USING (true) WITH CHECK (true);
CREATE POLICY accounts_system ON accounts TO pocketflow_system USING (true) WITH CHECK (true);
CREATE POLICY transactions_system ON transactions TO pocketflow_system USING (true) WITH CHECK (true);
CREATE POLICY recurring_system ON recurring_transactions TO pocketflow_system USING (true) WITH CHECK (true);

-- The views run with the caller's rights so they inherit the same policies.
ALTER VIEW account_ledger SET (security_invoker = true);
ALTER VIEW account_balances SET (security_invoker = true);
