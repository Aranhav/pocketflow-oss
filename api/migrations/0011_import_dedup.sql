-- Money Manager's native backup gives every transaction a stable UUID, so a
-- re-import can recognise what it already loaded. Without this, importing an
-- updated backup would duplicate the entire history rather than adding the
-- handful of new entries.
--
-- Partial, because rows typed in by hand have no external reference and there
-- can be any number of those.
CREATE UNIQUE INDEX transactions_external_ref_key
    ON transactions (user_id, external_ref)
    WHERE external_ref IS NOT NULL;
