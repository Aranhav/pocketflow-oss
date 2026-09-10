-- The policies on household_members queried household_members to decide who
-- may read it, which Postgres rejects as infinite recursion. The membership
-- lookup has to happen outside RLS, so it moves into SECURITY DEFINER
-- functions that the policies then call.
--
-- These deliberately expose only the caller's *own* household id and role --
-- never another user's -- so bypassing RLS here reveals nothing the caller is
-- not already entitled to.

CREATE OR REPLACE FUNCTION my_household_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT household_id FROM household_members WHERE user_id = current_app_user();
$$;

CREATE OR REPLACE FUNCTION my_household_role()
RETURNS household_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT role FROM household_members WHERE user_id = current_app_user();
$$;

REVOKE ALL ON FUNCTION my_household_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION my_household_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION my_household_id() TO pocketflow_app, pocketflow_system;
GRANT EXECUTE ON FUNCTION my_household_role() TO pocketflow_app, pocketflow_system;

-- households
DROP POLICY IF EXISTS households_read   ON households;
DROP POLICY IF EXISTS households_update ON households;
CREATE POLICY households_read ON households FOR SELECT
    USING (id = my_household_id());
CREATE POLICY households_update ON households FOR UPDATE
    USING (id = my_household_id() AND my_household_role() = 'owner');

-- household_members
DROP POLICY IF EXISTS household_members_read ON household_members;
CREATE POLICY household_members_read ON household_members FOR SELECT
    USING (household_id = my_household_id());

-- household_invites
DROP POLICY IF EXISTS household_invites_read ON household_invites;
CREATE POLICY household_invites_read ON household_invites FOR SELECT
    USING (household_id = my_household_id()
           AND my_household_role() IN ('owner', 'adult'));
CREATE POLICY household_invites_insert ON household_invites FOR INSERT
    WITH CHECK (household_id = my_household_id()
                AND my_household_role() = 'owner'
                AND created_by = current_app_user());
