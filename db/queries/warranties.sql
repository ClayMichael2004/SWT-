-- name: CreateWarranty :one
INSERT INTO warranties (
    user_id,
    item_name,
    brand,
    serial_number,
    purchase_date,
    expiry_date,
    receipt_url,
    support_contact,
    notes
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9
)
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

-- name: UpdateWarranty :one
UPDATE warranties
SET 
    item_name = COALESCE(sqlc.narg('item_name'), item_name),
    brand = COALESCE(sqlc.narg('brand'), brand),
    serial_number = COALESCE(sqlc.narg('serial_number'), serial_number),
    purchase_date = COALESCE(sqlc.narg('purchase_date'), purchase_date),
    expiry_date = COALESCE(sqlc.narg('expiry_date'), expiry_date),
    receipt_url = COALESCE(sqlc.narg('receipt_url'), receipt_url),
    support_contact = COALESCE(sqlc.narg('support_contact'), support_contact),
    notes = COALESCE(sqlc.narg('notes'), notes),
    updated_at = NOW()
WHERE id = sqlc.arg('id') AND user_id = sqlc.arg('user_id')
RETURNING *;

-- name: DeleteWarranty :execrows
DELETE FROM warranties
WHERE id = $1 AND user_id = $2;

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