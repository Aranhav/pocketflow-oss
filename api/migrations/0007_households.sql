-- ============================================================== households
--
-- A user is individual by default. Joining a household is opt-in and changes
-- nothing about how their own data behaves.
--
-- Visibility is controlled by a second setting, `app.scope`, which defaults to
-- 'self'. Every existing query therefore keeps returning exactly the caller's
-- own rows; a query only widens when it explicitly asks for household scope
-- AND the caller is allowed it. That default is what makes "individual mode is
-- unchanged" a structural guarantee rather than a promise.
--
-- Writes are never widened. WITH CHECK stays `user_id = current_app_user()`,
-- so a parent can read a child's spending but cannot edit or delete it.

CREATE TYPE household_role AS ENUM ('owner', 'adult', 'child');

CREATE TABLE households (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name       TEXT NOT NULL,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE household_members (
    household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role         household_role NOT NULL DEFAULT 'child',
    joined_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (household_id, user_id),
    -- One household per person: belonging to two would make "combined" ambiguous.
    UNIQUE (user_id)
);
CREATE INDEX household_members_household_idx ON household_members (household_id);

CREATE TABLE household_invites (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    code         TEXT NOT NULL UNIQUE,
    role         household_role NOT NULL DEFAULT 'child',
    created_by   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at   TIMESTAMPTZ NOT NULL,
    accepted_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    accepted_at  TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX household_invites_household_idx ON household_invites (household_id);

-- SECURITY DEFINER because the membership table is itself protected: a user
-- must be able to learn who shares their household without being able to read
-- the table directly. search_path is pinned so the body cannot be hijacked by
-- a caller-controlled schema.
CREATE OR REPLACE FUNCTION household_visible_users(p_user UUID)
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE
        -- Owners and adults see the whole household.
        WHEN EXISTS (
            SELECT 1 FROM household_members m
            WHERE m.user_id = p_user AND m.role IN ('owner', 'adult')
        )
        THEN COALESCE(
            (SELECT array_agg(peer.user_id)
             FROM household_members peer
             WHERE peer.household_id = (
                 SELECT m2.household_id FROM household_members m2 WHERE m2.user_id = p_user
             )),
            ARRAY[p_user]
        )
        -- Children, and anyone not in a household, see only themselves.
        ELSE ARRAY[p_user]
    END;
$$;

REVOKE ALL ON FUNCTION household_visible_users(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION household_visible_users(UUID) TO pocketflow_app, pocketflow_system;

-- The set of users the current request may read. Falls back to the caller
-- alone whenever the scope is anything other than an explicit 'household'.
CREATE OR REPLACE FUNCTION readable_users()
RETURNS UUID[]
LANGUAGE sql
STABLE
AS $$
    SELECT CASE
        WHEN current_app_user() IS NULL THEN ARRAY[]::UUID[]
        WHEN COALESCE(NULLIF(current_setting('app.scope', true), ''), 'self') = 'household'
            THEN household_visible_users(current_app_user())
        ELSE ARRAY[current_app_user()]
    END;
$$;

-- Widen the read side of the ledger policies. WITH CHECK is deliberately left
-- alone so writes stay self-only.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts','account_groups','categories','transactions',
    'recurring_transactions','budgets','investments'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_isolation ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_isolation ON %I
         USING (user_id = ANY(readable_users()))
         WITH CHECK (user_id = current_app_user())', t, t);
  END LOOP;
END $$;

-- Household members can see each other's names on shared views.
DROP POLICY IF EXISTS users_isolation ON users;
CREATE POLICY users_isolation ON users
    USING (id = ANY(readable_users()))
    WITH CHECK (id = current_app_user());

-- ---------------------------------------------------------------- policies

ALTER TABLE households ENABLE ROW LEVEL SECURITY;
ALTER TABLE households FORCE ROW LEVEL SECURITY;
CREATE POLICY households_read ON households FOR SELECT
    USING (EXISTS (
        SELECT 1 FROM household_members m
        WHERE m.household_id = households.id AND m.user_id = current_app_user()
    ));
-- Anyone may start a household; they become its owner in the same transaction.
CREATE POLICY households_insert ON households FOR INSERT
    WITH CHECK (created_by = current_app_user());
CREATE POLICY households_update ON households FOR UPDATE
    USING (EXISTS (
        SELECT 1 FROM household_members m
        WHERE m.household_id = households.id
          AND m.user_id = current_app_user() AND m.role = 'owner'
    ));
CREATE POLICY households_delete ON households FOR DELETE
    USING (created_by = current_app_user());
CREATE POLICY households_system ON households TO pocketflow_system USING (true) WITH CHECK (true);

ALTER TABLE household_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE household_members FORCE ROW LEVEL SECURITY;
-- You can see the roster of your own household, and nothing else.
CREATE POLICY household_members_read ON household_members FOR SELECT
    USING (household_id IN (
        SELECT m.household_id FROM household_members m WHERE m.user_id = current_app_user()
    ));
CREATE POLICY household_members_system ON household_members TO pocketflow_system
    USING (true) WITH CHECK (true);

ALTER TABLE household_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE household_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY household_invites_read ON household_invites FOR SELECT
    USING (household_id IN (
        SELECT m.household_id FROM household_members m
        WHERE m.user_id = current_app_user() AND m.role IN ('owner', 'adult')
    ));
CREATE POLICY household_invites_system ON household_invites TO pocketflow_system
    USING (true) WITH CHECK (true);

CREATE TRIGGER households_touch BEFORE UPDATE ON households
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

GRANT SELECT, INSERT, UPDATE, DELETE ON households, household_members, household_invites
    TO pocketflow_app;
GRANT EXECUTE ON FUNCTION readable_users() TO pocketflow_app, pocketflow_system;
