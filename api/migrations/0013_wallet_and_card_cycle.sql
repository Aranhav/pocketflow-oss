-- Wallets (Paytm, Amazon Pay, an app balance) are neither cash in a pocket nor
-- a bank account: you cannot spend them anywhere, and they are not insured.
-- Money Manager has the type, and mapping them onto "cash" lost the
-- distinction on import.
ALTER TYPE account_kind ADD VALUE IF NOT EXISTS 'wallet';
