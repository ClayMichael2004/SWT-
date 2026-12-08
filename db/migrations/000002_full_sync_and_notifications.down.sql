-- 000002_full_sync_and_notifications.down.sql

DROP TABLE IF EXISTS user_push_tokens CASCADE;
DROP TABLE IF EXISTS dispatched_notifications CASCADE;

ALTER TABLE warranties
    DROP COLUMN IF EXISTS reminder_time,
    DROP COLUMN IF EXISTS reminder_days_before,
    DROP COLUMN IF EXISTS support_url,
    DROP COLUMN IF EXISTS model,
    DROP COLUMN IF EXISTS price;

ALTER TABLE subscriptions
    DROP COLUMN IF EXISTS reminder_time;
