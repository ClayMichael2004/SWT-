-- 000002_full_sync_and_notifications.up.sql
-- Adds reminder_time, warranty metadata/pricing/alert fields, persistent worker notification deduplication, and push token registry.

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS reminder_time VARCHAR(5) NOT NULL DEFAULT '09:00';

ALTER TABLE warranties
    ADD COLUMN IF NOT EXISTS price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS model VARCHAR(120),
    ADD COLUMN IF NOT EXISTS support_url TEXT,
    ADD COLUMN IF NOT EXISTS reminder_days_before INT NOT NULL DEFAULT 30,
    ADD COLUMN IF NOT EXISTS reminder_time VARCHAR(5) NOT NULL DEFAULT '09:00';

CREATE TABLE IF NOT EXISTS dispatched_notifications (
    dedup_key TEXT PRIMARY KEY,
    dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dispatched_notifications_at ON dispatched_notifications(dispatched_at);

CREATE TABLE IF NOT EXISTS user_push_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expo_push_token TEXT NOT NULL UNIQUE,
    platform VARCHAR(16) NOT NULL DEFAULT 'android',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_push_tokens_user_id ON user_push_tokens(user_id);
