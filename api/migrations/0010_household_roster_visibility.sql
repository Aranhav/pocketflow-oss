-- Household membership is not a secret from the household.
--
-- The users policy was keyed on readable_users(), which is role-gated: a child
-- sees only themselves financially, so they also saw a roster containing only
-- themselves. Knowing who you live with is not financial data, and hiding it
-- makes the household screen incomprehensible for the people with the least
-- access.
--
-- Financial tables keep using readable_users() and stay role-gated. This
-- widens names and emails only.

CREATE OR REPLACE FUNCTION household_member_ids()
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        (SELECT array_agg(peer.user_id)
         FROM household_members peer
         WHERE peer.household_id = (
             SELECT m.household_id FROM household_members m
             WHERE m.user_id = current_app_user()
         )),
        ARRAY[current_app_user()]
    );
$$;

REVOKE ALL ON FUNCTION household_member_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION household_member_ids() TO pocketflow_app, pocketflow_system;

DROP POLICY IF EXISTS users_isolation ON users;
CREATE POLICY users_isolation ON users
    USING (
        id = current_app_user()
        -- Every member can see the roster, whatever their role.
        OR id = ANY(household_member_ids())
    )
    WITH CHECK (id = current_app_user());
