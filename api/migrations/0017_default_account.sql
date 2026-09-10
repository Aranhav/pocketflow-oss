-- Where a new entry goes unless the user says otherwise. Without this the form
-- fell back to the first account alphabetically, which for most people is
-- "Cash" -- and most spending is not cash.
ALTER TABLE user_settings
    ADD COLUMN default_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL;
