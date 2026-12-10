-- name: ClaimNotificationDispatch :one
INSERT INTO dispatched_notifications (dedup_key, dispatched_at)
VALUES ($1, NOW())
ON CONFLICT (dedup_key) DO UPDATE
SET dispatched_at = NOW()
WHERE dispatched_notifications.dispatched_at < NOW() - INTERVAL '30 days'
RETURNING dedup_key;

-- name: ReleaseNotificationDispatch :exec
DELETE FROM dispatched_notifications
WHERE dedup_key = $1;

-- name: PruneDispatchedNotifications :exec
DELETE FROM dispatched_notifications
WHERE dispatched_at < NOW() - INTERVAL '35 days';

-- name: UpsertUserPushToken :one
INSERT INTO user_push_tokens (
    user_id,
    expo_push_token,
    platform
) VALUES (
    $1, $2, $3
)
ON CONFLICT (expo_push_token) DO UPDATE
SET
    user_id = EXCLUDED.user_id,
    platform = EXCLUDED.platform,
    updated_at = NOW()
RETURNING *;

-- name: ListUserPushTokens :many
SELECT expo_push_token
FROM user_push_tokens
WHERE user_id = $1;

-- name: DeleteUserPushToken :exec
DELETE FROM user_push_tokens
WHERE user_id = $1 AND expo_push_token = $2;

-- name: DeleteDispatchedNotificationsByUser :exec
DELETE FROM dispatched_notifications dn
WHERE EXISTS (
    SELECT 1 FROM subscriptions s
    WHERE s.user_id = $1 AND dn.dedup_key LIKE 'sub:' || s.id::text || ':%'
) OR EXISTS (
    SELECT 1 FROM warranties w
    WHERE w.user_id = $1 AND dn.dedup_key LIKE 'war:' || w.id::text || ':%'
);
