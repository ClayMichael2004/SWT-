package storage_test

import (
	"context"
	"net/http"
	"net/http/httptest"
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

	// Verify SigV4 parameters (including content-type pinning)
	expectedParams := []string{
		"X-Amz-Algorithm=AWS4-HMAC-SHA256",
		"X-Amz-Credential=TESTACCESSKEYID",
		"X-Amz-Date=",
		"X-Amz-Expires=300",
		"X-Amz-SignedHeaders=content-type%3Bhost",
		"X-Amz-Signature=",
	}

	for _, p := range expectedParams {
		if !strings.Contains(url, p) {
			t.Errorf("expected URL to contain param %q, URL was: %s", p, url)
		}
	}

	// Virtual-hosted public URL should not duplicate bucket name
	pubURL := s3.GetPublicURL("receipts/item1.pdf")
	if pubURL != "https://my-test-bucket.s3.us-east-1.amazonaws.com/receipts/item1.pdf" {
		t.Errorf("expected virtual-hosted URL without duplicate bucket, got %s", pubURL)
	}

	// Empty key test
	if _, err := s3.GeneratePresignedUploadURL(ctx, "", "image/png", 5*time.Minute); err != storage.ErrInvalidKey {
		t.Errorf("expected ErrInvalidKey for empty key, got %v", err)
	}

	// DeleteObject with empty key
	if err := s3.DeleteObject(ctx, ""); err != storage.ErrInvalidKey {
		t.Errorf("expected ErrInvalidKey for DeleteObject empty key, got %v", err)
	}

	// DeleteObject surfaces HTTP 500 error and treats 404 as clean
	srv500 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer srv500.Close()
	s3Err := storage.NewS3StorageProvider(storage.Config{
		Bucket:    "b",
		Region:    "us-east-1",
		Endpoint:  srv500.URL,
		AccessKey: "AK",
		SecretKey: "SK",
	})
	if err := s3Err.DeleteObject(ctx, "receipts/item1.pdf"); err == nil {
		t.Errorf("expected error when S3 DELETE returns 500")
	}

	srv404 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv404.Close()
	s3NotFound := storage.NewS3StorageProvider(storage.Config{
		Bucket:    "b",
		Region:    "us-east-1",
		Endpoint:  srv404.URL,
		AccessKey: "AK",
		SecretKey: "SK",
	})
	if err := s3NotFound.DeleteObject(ctx, "receipts/item1.pdf"); err != nil {
		t.Errorf("expected nil error on 404 delete, got %v", err)
	}
}

func TestNewStorageFromEnv(t *testing.T) {
	t.Run("prefers STORAGE_* env vars", func(t *testing.T) {
		t.Setenv("STORAGE_BUCKET", "my-b2-bucket")
		t.Setenv("STORAGE_REGION", "us-west-004")
		t.Setenv("STORAGE_ENDPOINT", "https://s3.us-west-004.backblazeb2.com")
		t.Setenv("STORAGE_ACCESS_KEY", "KEYID123")
		t.Setenv("STORAGE_SECRET_KEY", "SECRET456")
		t.Setenv("STORAGE_PUBLIC_URL", "https://files.example.com")

		p := storage.NewStorageFromEnv()
		s3p, ok := p.(*storage.S3StorageProvider)
		if !ok {
			t.Fatalf("expected *storage.S3StorageProvider, got %T", p)
		}
		if got := s3p.GetPublicURL("receipts/u/a.jpg"); got != "https://files.example.com/receipts/u/a.jpg" {
			t.Errorf("unexpected public URL: %s", got)
		}
	})

	t.Run("supports S3_* aliases", func(t *testing.T) {
		t.Setenv("STORAGE_BUCKET", "")
		t.Setenv("STORAGE_REGION", "")
		t.Setenv("STORAGE_ENDPOINT", "")
		t.Setenv("STORAGE_ACCESS_KEY", "")
		t.Setenv("STORAGE_SECRET_KEY", "")
		t.Setenv("STORAGE_PUBLIC_URL", "")
		t.Setenv("S3_BUCKET", "alias-bucket")
		t.Setenv("S3_REGION", "eu-central-003")
		t.Setenv("S3_ENDPOINT", "https://s3.eu-central-003.backblazeb2.com")
		t.Setenv("S3_ACCESS_KEY", "AK2")
		t.Setenv("S3_SECRET_KEY", "SK2")
		t.Setenv("S3_PUBLIC_BASE_URL", "https://cdn.example.com")

		p := storage.NewStorageFromEnv()
		s3p, ok := p.(*storage.S3StorageProvider)
		if !ok {
			t.Fatalf("expected *storage.S3StorageProvider for S3_* aliases, got %T", p)
		}
		if got := s3p.GetPublicURL("receipts/u/b.pdf"); got != "https://cdn.example.com/receipts/u/b.pdf" {
			t.Errorf("unexpected public URL from alias: %s", got)
		}
	})
}
