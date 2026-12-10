-- name: CreateUser :one
INSERT INTO users (
    email,
    password_hash,
    currency,
    first_name,
    last_name,
    username
) VALUES (
    $1, $2, $3, $4, $5, $6
)
RETURNING id, email, currency, first_name, last_name, username, created_at, updated_at;

-- name: GetUserByEmail :one
SELECT id, email, password_hash, currency, first_name, last_name, username, created_at, updated_at
FROM users
WHERE LOWER(email) = LOWER($1);

-- name: GetUserByID :one
SELECT id, email, currency, first_name, last_name, username, created_at, updated_at
FROM users
WHERE id = $1;

-- name: GetUserAuthByID :one
SELECT id, email, password_hash, currency, first_name, last_name, username, created_at, updated_at
FROM users
WHERE id = $1;

-- name: DeleteUserByID :execrows
DELETE FROM users
WHERE id = $1;

-- name: UpdateUserPassword :exec
UPDATE users
SET password_hash = $2, updated_at = NOW()
WHERE id = $1;

-- name: CreateRefreshToken :one
INSERT INTO refresh_tokens (
    user_id,
    token_hash,
    expires_at
) VALUES (
    $1, $2, $3
)
RETURNING id, user_id, token_hash, expires_at, revoked_at, created_at;

-- name: GetValidRefreshToken :one
SELECT id, user_id, token_hash, expires_at, revoked_at, created_at
FROM refresh_tokens
WHERE token_hash = $1
  AND revoked_at IS NULL
  AND expires_at > NOW();

-- name: GetRefreshTokenByHash :one
SELECT id, user_id, token_hash, expires_at, revoked_at, created_at
FROM refresh_tokens
WHERE token_hash = $1;

-- name: RevokeRefreshToken :exec
UPDATE refresh_tokens
SET revoked_at = NOW()
WHERE token_hash = $1;

-- name: RevokeRefreshTokenIfValid :one
UPDATE refresh_tokens
SET revoked_at = NOW()
WHERE token_hash = $1
  AND revoked_at IS NULL
  AND expires_at > NOW()
RETURNING id, user_id, token_hash, expires_at, revoked_at, created_at;

-- name: RevokeAllUserRefreshTokens :exec
UPDATE refresh_tokens
SET revoked_at = NOW()
WHERE user_id = $1 AND revoked_at IS NULL;

-- name: PruneExpiredRefreshTokens :exec
DELETE FROM refresh_tokens
WHERE expires_at < NOW() - INTERVAL '7 days'
   OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '7 days');

-- name: CreatePasswordResetOTP :one
INSERT INTO password_reset_otps (
    user_id,
    email,
    otp_hash,
    expires_at
) VALUES (
    $1, $2, $3, $4
)
RETURNING id, user_id, email, otp_hash, attempts, expires_at, consumed_at, created_at;

-- name: GetLatestActivePasswordResetOTPByEmail :one
SELECT id, user_id, email, otp_hash, attempts, expires_at, consumed_at, created_at
FROM password_reset_otps
WHERE email = $1
  AND consumed_at IS NULL
ORDER BY created_at DESC
LIMIT 1;

-- name: InvalidateActivePasswordResetOTPsByUser :exec
UPDATE password_reset_otps
SET consumed_at = NOW()
WHERE user_id = $1 AND consumed_at IS NULL;

-- name: IncrementPasswordResetOTPAttempts :one
UPDATE password_reset_otps
SET attempts = attempts + 1,
    consumed_at = CASE WHEN attempts + 1 >= 5 THEN NOW() ELSE consumed_at END
WHERE id = $1
RETURNING attempts, consumed_at;

-- name: ConsumePasswordResetOTPIfValid :one
UPDATE password_reset_otps
SET consumed_at = NOW()
WHERE id = $1
  AND consumed_at IS NULL
  AND expires_at > NOW()
  AND attempts < 5
RETURNING id, user_id, email, otp_hash, attempts, expires_at, consumed_at, created_at;

-- name: PruneExpiredPasswordResetOTPs :exec
DELETE FROM password_reset_otps
WHERE expires_at < NOW() - INTERVAL '1 day'
   OR (consumed_at IS NOT NULL AND consumed_at < NOW() - INTERVAL '1 day');
