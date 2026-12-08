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

func TestValidateReceiptURL(t *testing.T) {
	tests := []struct {
		url     string
		wantErr bool
	}{
		{"", false},
		{"receipts/user-123/receipt.pdf", false},
		{"https://s3.amazonaws.com/bucket/receipts/user-123/file.jpg", false},
		{"http://localhost:8080/mock-storage/file.png", false},
		{"javascript:alert(1)", true},
		{"data:text/html;base64,PHNjcmlwdD4=", true},
		{"file:///etc/passwd", true},
		{"ftp://example.com/file.jpg", true},
		{"https://169.254.169.254/latest/meta-data/", true},
		{"http://metadata.google.internal/computeMetadata/v1/", true},
		{"receipts/user/../../etc/passwd", true},
	}

	for _, tt := range tests {
		err := domain.ValidateReceiptURL(tt.url)
		if (err != nil) != tt.wantErr {
			t.Errorf("ValidateReceiptURL(%q) err = %v, wantErr = %v", tt.url, err, tt.wantErr)
		}
	}
}
