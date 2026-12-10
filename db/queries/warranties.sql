-- name: CreateWarranty :one
INSERT INTO warranties (
    user_id,
    item_name,
    brand,
    serial_number,
    model,
    price,
    purchase_date,
    expiry_date,
    reminder_days_before,
    reminder_time,
    receipt_url,
    support_contact,
    support_url,
    notes,
    client_id
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, sqlc.narg('client_id')
)
ON CONFLICT (user_id, client_id) WHERE client_id IS NOT NULL DO UPDATE
SET updated_at = warranties.updated_at
RETURNING *;

-- name: GetWarrantyByID :one
SELECT *
FROM warranties
WHERE id = $1 AND user_id = $2;

-- name: ListWarrantiesByUser :many
SELECT *
FROM warranties
WHERE user_id = $1
ORDER BY expiry_date ASC;

-- name: ListWarrantiesByUserPaginated :many
SELECT *
FROM warranties
WHERE user_id = $1
ORDER BY expiry_date ASC, id ASC
LIMIT $2 OFFSET $3;

-- name: UpdateWarranty :one
UPDATE warranties
SET 
    item_name = COALESCE(sqlc.narg('item_name'), item_name),
    brand = CASE WHEN sqlc.arg('set_brand')::boolean THEN sqlc.narg('brand') ELSE brand END,
    serial_number = CASE WHEN sqlc.arg('set_serial_number')::boolean THEN sqlc.narg('serial_number') ELSE serial_number END,
    model = CASE WHEN sqlc.arg('set_model')::boolean THEN sqlc.narg('model') ELSE model END,
    price = COALESCE(sqlc.narg('price'), price),
    purchase_date = COALESCE(sqlc.narg('purchase_date'), purchase_date),
    expiry_date = COALESCE(sqlc.narg('expiry_date'), expiry_date),
    reminder_days_before = COALESCE(sqlc.narg('reminder_days_before'), reminder_days_before),
    reminder_time = COALESCE(sqlc.narg('reminder_time'), reminder_time),
    receipt_url = CASE WHEN sqlc.arg('set_receipt_url')::boolean THEN sqlc.narg('receipt_url') ELSE receipt_url END,
    support_contact = CASE WHEN sqlc.arg('set_support_contact')::boolean THEN sqlc.narg('support_contact') ELSE support_contact END,
    support_url = CASE WHEN sqlc.arg('set_support_url')::boolean THEN sqlc.narg('support_url') ELSE support_url END,
    notes = CASE WHEN sqlc.arg('set_notes')::boolean THEN sqlc.narg('notes') ELSE notes END,
    updated_at = NOW()
WHERE id = sqlc.arg('id') AND user_id = sqlc.arg('user_id')
RETURNING *;

-- name: DeleteWarranty :execrows
DELETE FROM warranties
WHERE id = $1 AND user_id = $2;

-- name: DeleteWarrantyReturning :one
DELETE FROM warranties
WHERE id = $1 AND user_id = $2
RETURNING receipt_url;

-- name: ListWarrantyReceiptURLsByUser :many
SELECT receipt_url
FROM warranties
WHERE user_id = $1 AND receipt_url IS NOT NULL AND receipt_url <> '';

-- name: GetExpiringWarranties :many
SELECT *
FROM warranties
WHERE expiry_date <= (CURRENT_DATE + (sqlc.arg('days_ahead')::int * INTERVAL '1 day'))
  AND expiry_date >= CURRENT_DATE;

-- name: GetExpiringWarrantiesWithUser :many
SELECT 
    w.id AS warranty_id,
    w.user_id,
    u.email AS user_email,
    w.item_name,
    w.brand,
    w.serial_number,
    w.purchase_date,
    w.expiry_date,
    w.receipt_url
FROM warranties w
JOIN users u ON w.user_id = u.id
WHERE w.expiry_date <= (CURRENT_DATE + (sqlc.arg('days_ahead')::int * INTERVAL '1 day'))
  AND w.expiry_date >= CURRENT_DATE;
