-- Forming, joining and leaving a household all touch rows the caller does not
-- yet (or no longer) belongs to, so those paths run under the system role.
-- 0007 granted the tables to the app role only, so every one of them failed
-- with "permission denied".
GRANT SELECT, INSERT, UPDATE, DELETE
    ON households, household_members, household_invites
    TO pocketflow_system;
