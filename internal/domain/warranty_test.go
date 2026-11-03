package domain_test

import (
	"testing"
	"time"

	"swt-backend/internal/domain"
)

func TestValidateWarrantyDates(t *testing.T) {
	now := time.Now()
	future := now.AddDate(1, 0, 0)
	past := now.AddDate(-1, 0, 0)

	// Valid: purchase before expiry
	if err := domain.ValidateWarrantyDates(now, future); err != nil {
		t.Errorf("expected nil error, got %v", err)
	}

	// Valid: purchase equal to expiry
	if err := domain.ValidateWarrantyDates(now, now); err != nil {
		t.Errorf("expected nil error, got %v", err)
	}

	// Invalid: expiry before purchase
	if err := domain.ValidateWarrantyDates(now, past); err != domain.ErrInvalidDateRange {
		t.Errorf("expected ErrInvalidDateRange, got %v", err)
	}

	// Valid: zero dates (omitted)
	if err := domain.ValidateWarrantyDates(time.Time{}, future); err != nil {
		t.Errorf("expected nil error for zero purchase date, got %v", err)
	}
}

func TestIsValidReceiptContentType(t *testing.T) {
	tests := []struct {
		contentType string
		valid       bool
	}{
		{"image/jpeg", true},
		{"image/jpg", true},
		{"image/png", true},
		{"image/webp", true},
		{"image/heic", true},
		{"application/pdf", true},
		{"IMAGE/PNG", true},
		{"text/plain", false},
		{"application/x-executable", false},
		{"application/javascript", false},
		{"", false},
	}

	for _, tt := range tests {
		got := domain.IsValidReceiptContentType(tt.contentType)
		if got != tt.valid {
			t.Errorf("IsValidReceiptContentType(%q) = %v; want %v", tt.contentType, got, tt.valid)
		}
	}
}
