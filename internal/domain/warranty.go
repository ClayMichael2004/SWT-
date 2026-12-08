package domain

import (
	"net/url"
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

// ValidateReceiptURL checks that a receipt URL has safe scheme, safe length, and is not an SSRF or XSS vector
func ValidateReceiptURL(urlStr string) error {
	trimmed := strings.TrimSpace(urlStr)
	if trimmed == "" {
		return nil
	}
	if len(trimmed) > 2048 {
		return ErrInvalidReceiptURL
	}
	lower := strings.ToLower(trimmed)

	// Block dangerous pseudo-protocols and data URIs (XSS / local file execution)
	dangerousPrefixes := []string{"javascript:", "data:", "file:", "ftp:", "vbscript:", "blob:"}
	for _, p := range dangerousPrefixes {
		if strings.HasPrefix(lower, p) {
			return ErrInvalidReceiptURL
		}
	}

	// Block path traversal
	if strings.Contains(trimmed, "..") {
		return ErrInvalidReceiptURL
	}

	// Block cloud metadata addresses (SSRF defense CWE-918)
	blockedTargets := []string{
		"169.254.169.254",
		"metadata.google.internal",
		"100.100.100.200",
		"fd00:ec2::254",
	}
	for _, target := range blockedTargets {
		if strings.Contains(lower, target) {
			return ErrInvalidReceiptURL
		}
	}

	// If absolute URL, require http or https scheme
	if strings.Contains(trimmed, "://") {
		u, err := url.Parse(trimmed)
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") {
			return ErrInvalidReceiptURL
		}
	}

	return nil
}

// ValidateSupportURL checks that a support URL has safe scheme and is not an SSRF or XSS vector
func ValidateSupportURL(urlStr string) error {
	if err := ValidateReceiptURL(urlStr); err != nil {
		return ErrInvalidSupportURL
	}
	return nil
}

// IsValidExpoPushToken verifies ExponentPushToken[...] or ExpoPushToken[...] format
func IsValidExpoPushToken(token string) bool {
	trimmed := strings.TrimSpace(token)
	if len(trimmed) < 18 || len(trimmed) > 255 {
		return false
	}
	if !((strings.HasPrefix(trimmed, "ExponentPushToken[") || strings.HasPrefix(trimmed, "ExpoPushToken[")) && strings.HasSuffix(trimmed, "]")) {
		return false
	}
	for _, r := range trimmed {
		if r < 33 || r > 126 || r == ' ' {
			return false
		}
	}
	return true
}

type Warranty struct {
	ID                 uuid.UUID `json:"id"`
	UserID             uuid.UUID `json:"user_id"`
	ItemName           string    `json:"item_name"`
	Brand              string    `json:"brand,omitempty"`
	Model              string    `json:"model,omitempty"`
	SerialNumber       string    `json:"serial_number,omitempty"`
	Price              float64   `json:"price"`
	PurchaseDate       time.Time `json:"purchase_date"`
	ExpiryDate         time.Time `json:"expiry_date"`
	ReminderDaysBefore int32     `json:"reminder_days_before"`
	ReminderTime       string    `json:"reminder_time"`
	ReceiptURL         string    `json:"receipt_url,omitempty"`
	SupportContact     string    `json:"support_contact,omitempty"`
	SupportURL         string    `json:"support_url,omitempty"`
	Notes              string    `json:"notes,omitempty"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}
