DROP INDEX IF EXISTS idx_users_email_lower;
ALTER TABLE users
    DROP COLUMN IF EXISTS username,
    DROP COLUMN IF EXISTS last_name,
    DROP COLUMN IF EXISTS first_name;
