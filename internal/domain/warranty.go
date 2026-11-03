package domain

import (
	"strings"
	"time"

	"github.com/google/uuid"
)

var allowedReceiptContentTypes = map[string]bool{
	"image/jpeg":       true,
	"image/jpg":        true,
	"image/png":        true,
	"image/webp":       true,
	"image/heic":       true,
	"image/heif":       true,
	"application/pdf":  true,
}

func IsValidReceiptContentType(ct string) bool {
	ct = strings.ToLower(strings.TrimSpace(ct))
	return allowedReceiptContentTypes[ct]
}

func ValidateWarrantyDates(purchaseDate, expiryDate time.Time) error {
	if !purchaseDate.IsZero() && !expiryDate.IsZero() && expiryDate.Before(purchaseDate) {
		return ErrInvalidDateRange
	}
	return nil
}

type Warranty struct {
	ID             uuid.UUID `json:"id"`
	UserID         uuid.UUID `json:"user_id"`
	ItemName       string    `json:"item_name"`
	Brand          string    `json:"brand,omitempty"`
	SerialNumber   string    `json:"serial_number,omitempty"`
	PurchaseDate   time.Time `json:"purchase_date"`
	ExpiryDate     time.Time `json:"expiry_date"`
	ReceiptURL     string    `json:"receipt_url,omitempty"`
	SupportContact string    `json:"support_contact,omitempty"`
	Notes          string    `json:"notes,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}
