-- name: CreateSubscription :one
INSERT INTO subscriptions (
    user_id,
    name,
    category,
    amount,
    currency,
    billing_cycle,
    next_billing_date,
    reminder_days_before,
    reminder_time
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9
)
RETURNING *;

-- name: GetSubscriptionByID :one
SELECT *
FROM subscriptions
WHERE id = $1 AND user_id = $2;

-- name: ListSubscriptionsByUser :many
SELECT *
FROM subscriptions
WHERE user_id = $1
ORDER BY next_billing_date ASC;

-- name: ListSubscriptionsByUserPaginated :many
SELECT *
FROM subscriptions
WHERE user_id = $1
ORDER BY next_billing_date ASC
LIMIT $2 OFFSET $3;

-- name: UpdateSubscription :one
UPDATE subscriptions
SET 
    name = COALESCE(sqlc.narg('name'), name),
    category = COALESCE(sqlc.narg('category'), category),
    amount = COALESCE(sqlc.narg('amount'), amount),
    currency = COALESCE(sqlc.narg('currency'), currency),
    billing_cycle = COALESCE(sqlc.narg('billing_cycle')::billing_period, billing_cycle),
    next_billing_date = COALESCE(sqlc.narg('next_billing_date'), next_billing_date),
    reminder_days_before = COALESCE(sqlc.narg('reminder_days_before'), reminder_days_before),
    reminder_time = COALESCE(sqlc.narg('reminder_time'), reminder_time),
    is_active = COALESCE(sqlc.narg('is_active'), is_active),
    updated_at = NOW()
WHERE id = sqlc.arg('id') AND user_id = sqlc.arg('user_id')
RETURNING *;

-- name: DeleteSubscription :execrows
DELETE FROM subscriptions
WHERE id = $1 AND user_id = $2;

-- name: GetUpcomingRenewals :many
SELECT *
FROM subscriptions
WHERE is_active = TRUE
  AND next_billing_date <= (CURRENT_DATE + (reminder_days_before * INTERVAL '1 day'))
  AND next_billing_date >= CURRENT_DATE;

-- name: GetUpcomingRenewalsWithUser :many
SELECT 
    s.id AS subscription_id,
    s.user_id,
    u.email AS user_email,
    s.name AS subscription_name,
    s.category,
    s.amount,
    s.currency,
    s.billing_cycle,
    s.next_billing_date,
    s.reminder_days_before,
    s.reminder_time
FROM subscriptions s
JOIN users u ON s.user_id = u.id
WHERE s.is_active = TRUE
  AND s.next_billing_date <= (CURRENT_DATE + (s.reminder_days_before * INTERVAL '1 day'))
  AND s.next_billing_date >= CURRENT_DATE;
