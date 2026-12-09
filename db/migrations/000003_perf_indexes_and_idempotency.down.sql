-- 000003_perf_indexes_and_idempotency.down.sql

ALTER TABLE warranties
    DROP CONSTRAINT IF EXISTS chk_warranties_expiry_gte_purchase;

DROP INDEX IF EXISTS idx_refresh_tokens_expires_at;
DROP INDEX IF EXISTS idx_refresh_tokens_active_user;
DROP INDEX IF EXISTS idx_warranties_expiry_date;
DROP INDEX IF EXISTS idx_subscriptions_active_remind_date;
DROP INDEX IF EXISTS idx_warranties_user_client_id;
DROP INDEX IF EXISTS idx_subscriptions_user_client_id;

ALTER TABLE warranties
    DROP COLUMN IF EXISTS client_id;

ALTER TABLE subscriptions
    DROP COLUMN IF EXISTS client_id;
