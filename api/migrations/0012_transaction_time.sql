-- When something happened during the day is real information: two coffees at
-- 08:15 and 16:40 read differently from one lump on a date. Money Manager
-- records it, so an import would otherwise throw it away.
--
-- Kept separate from `occurred_on` rather than replacing it with a timestamp:
-- the date is what every report, budget window and index keys on, and a plain
-- DATE keeps those simple. Time is genuinely optional -- a spreadsheet import
-- has none, and a user typing an entry usually does not care.
ALTER TABLE transactions ADD COLUMN occurred_time TIME;

-- Ordering within a day now prefers the recorded time, falling back to entry
-- order for rows that have none.
DROP INDEX IF EXISTS txn_user_date_idx;
CREATE INDEX txn_user_date_idx
    ON transactions (user_id, occurred_on DESC, occurred_time DESC NULLS LAST, created_at DESC);
