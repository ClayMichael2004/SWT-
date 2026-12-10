-- 000004_password_reset_otps.down.sql

DROP INDEX IF EXISTS idx_password_reset_otps_expires_at;
DROP INDEX IF EXISTS idx_password_reset_otps_active_email;
DROP TABLE IF EXISTS password_reset_otps;
