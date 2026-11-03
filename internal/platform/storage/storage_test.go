package storage_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"swt-backend/internal/platform/storage"
)

func TestMockStorageProvider(t *testing.T) {
	mock := storage.NewMockStorageProvider("https://storage.example.com", "vault-bucket")

	// Valid key
	ctx := context.Background()
	url, err := mock.GeneratePresignedUploadURL(ctx, "receipts/user123/receipt.png", "image/png", 5*time.Minute)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if !strings.Contains(url, "https://storage.example.com/vault-bucket/receipts") {
		t.Errorf("expected URL to contain base and bucket, got: %s", url)
	}
	if !strings.Contains(url, "mock_sig_valid") {
		t.Errorf("expected signature param in mock URL, got: %s", url)
	}

	// Empty key
	if _, err := mock.GeneratePresignedUploadURL(ctx, "  ", "image/png", 5*time.Minute); err != storage.ErrInvalidKey {
		t.Errorf("expected ErrInvalidKey, got %v", err)
	}

	// Delete
	if err := mock.DeleteObject(ctx, "receipts/user123/receipt.png"); err != nil {
		t.Errorf("DeleteObject failed: %v", err)
	}

	// Public URL
	pubURL := mock.GetPublicURL("receipts/user123/file.jpg")
	if !strings.Contains(pubURL, "vault-bucket/receipts/user123/file.jpg") {
		t.Errorf("unexpected public URL: %s", pubURL)
	}
}

func TestS3StorageProvider(t *testing.T) {
	s3 := storage.NewS3StorageProvider(storage.Config{
		Bucket:    "my-test-bucket",
		Region:    "us-east-1",
		AccessKey: "TESTACCESSKEYID",
		SecretKey: "TESTSECRETKEYVALUE1234567890",
	})

	ctx := context.Background()
	url, err := s3.GeneratePresignedUploadURL(ctx, "receipts/item1.pdf", "application/pdf", 5*time.Minute)
	if err != nil {
		t.Fatalf("GeneratePresignedUploadURL failed: %v", err)
	}

	// Verify SigV4 parameters
	expectedParams := []string{
		"X-Amz-Algorithm=AWS4-HMAC-SHA256",
		"X-Amz-Credential=TESTACCESSKEYID",
		"X-Amz-Date=",
		"X-Amz-Expires=300",
		"X-Amz-SignedHeaders=host",
		"X-Amz-Signature=",
	}

	for _, p := range expectedParams {
		if !strings.Contains(url, p) {
			t.Errorf("expected URL to contain param %q, URL was: %s", p, url)
		}
	}

	// Empty key test
	if _, err := s3.GeneratePresignedUploadURL(ctx, "", "image/png", 5*time.Minute); err != storage.ErrInvalidKey {
		t.Errorf("expected ErrInvalidKey for empty key, got %v", err)
	}
}
