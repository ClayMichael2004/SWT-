-- 000003_perf_indexes_and_idempotency.up.sql
-- Adds client-side idempotency keys, sargable reminder/expiry indexes, refresh token pruning indexes, and date ordering checks.

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS client_id TEXT;

ALTER TABLE warranties
    ADD COLUMN IF NOT EXISTS client_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_user_client_id
    ON subscriptions(user_id, client_id)
    WHERE client_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_warranties_user_client_id
    ON warranties(user_id, client_id)
    WHERE client_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscriptions_active_remind_date
    ON subscriptions ((next_billing_date - reminder_days_before))
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_warranties_expiry_date
    ON warranties(expiry_date);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_active_user
    ON refresh_tokens(user_id)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at
    ON refresh_tokens(expires_at);

DO $$ BEGIN
    ALTER TABLE warranties
        ADD CONSTRAINT chk_warranties_expiry_gte_purchase
        CHECK (expiry_date >= purchase_date) NOT VALID;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
