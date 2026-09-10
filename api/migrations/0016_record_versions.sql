-- Optimistic concurrency for records a user can edit from more than one place.
--
-- Two devices can both be offline holding an edit to the same entry. Without a
-- version, whichever reconnects second overwrites the first silently -- the
-- edit is gone and nobody is told. With one, the second write matches no row,
-- and the server can say "this changed underneath you" and hand back what it
-- currently holds so the user can decide.
--
-- An integer rather than `updated_at`: a timestamp has to survive a JSON round
-- trip intact to be compared for equality, and sub-millisecond precision does
-- not. A counter is unambiguous.
ALTER TABLE transactions           ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE accounts               ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE categories             ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE budgets                ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE investments            ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE recurring_transactions ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
