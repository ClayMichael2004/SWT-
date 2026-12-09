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
    reminder_time,
    client_id
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, sqlc.narg('client_id')
)
ON CONFLICT (user_id, client_id) WHERE client_id IS NOT NULL DO UPDATE
SET updated_at = subscriptions.updated_at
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
ORDER BY next_billing_date ASC, id ASC
LIMIT $2 OFFSET $3;

-- name: GetSubscriptionSummaryByUser :many
SELECT
    currency,
    COUNT(*)::int AS total_count,
    COUNT(*) FILTER (WHERE is_active)::int AS active_count,
    COALESCE(SUM(
        CASE WHEN is_active THEN
            CASE billing_cycle
                WHEN 'weekly' THEN amount * (52.0 / 12.0)
                WHEN 'monthly' THEN amount
                WHEN 'quarterly' THEN amount / 3.0
                WHEN 'yearly' THEN amount / 12.0
                ELSE amount
            END
        ELSE 0 END
    ), 0)::double precision AS monthly_burn
FROM subscriptions
WHERE user_id = $1
GROUP BY currency;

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
  AND (next_billing_date - reminder_days_before) <= CURRENT_DATE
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
  AND (s.next_billing_date - s.reminder_days_before) <= CURRENT_DATE
  AND s.next_billing_date >= CURRENT_DATE;
