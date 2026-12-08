package storage

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
	"time"
)

var (
	ErrStorageUnavailable = errors.New("storage service unavailable")
	ErrInvalidKey         = errors.New("invalid storage key")
)

type StorageProvider interface {
	GeneratePresignedUploadURL(ctx context.Context, key string, contentType string, expiry time.Duration) (string, error)
	DeleteObject(ctx context.Context, key string) error
	GetPublicURL(key string) string
}

type Config struct {
	Bucket    string
	Endpoint  string // e.g. https://<account_id>.r2.cloudflarestorage.com or https://s3.amazonaws.com
	Region    string
	AccessKey string
	SecretKey string
	PublicBaseURL string
}

// firstNonEmptyEnv returns the first set non-empty environment variable value.
func firstNonEmptyEnv(keys ...string) string {
	for _, k := range keys {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
	}
	return ""
}

// NewStorageFromEnv initializes S3/R2/B2 provider if configured, or falls back to Mock provider for local dev.
func NewStorageFromEnv() StorageProvider {
	bucket := firstNonEmptyEnv("STORAGE_BUCKET", "S3_BUCKET")
	endpoint := firstNonEmptyEnv("STORAGE_ENDPOINT", "S3_ENDPOINT")
	region := firstNonEmptyEnv("STORAGE_REGION", "S3_REGION", "AWS_REGION")
	if region == "" {
		region = "auto"
	}
	accessKey := firstNonEmptyEnv("STORAGE_ACCESS_KEY", "S3_ACCESS_KEY", "AWS_ACCESS_KEY_ID")
	secretKey := firstNonEmptyEnv("STORAGE_SECRET_KEY", "S3_SECRET_KEY", "AWS_SECRET_ACCESS_KEY")
	publicBaseURL := firstNonEmptyEnv("STORAGE_PUBLIC_URL", "S3_PUBLIC_BASE_URL")

	if bucket != "" && accessKey != "" && secretKey != "" {
		return NewS3StorageProvider(Config{
			Bucket:        bucket,
			Endpoint:      endpoint,
			Region:        region,
			AccessKey:     accessKey,
			SecretKey:     secretKey,
			PublicBaseURL: publicBaseURL,
		})
	}

	// Dev/Test Mock Provider
	return NewMockStorageProvider("http://localhost:8080/mock-storage", "dev-bucket")
}

// MockStorageProvider provides local testing without remote cloud credentials
type MockStorageProvider struct {
	BaseURL string
	Bucket  string
}

func NewMockStorageProvider(baseURL, bucket string) *MockStorageProvider {
	if baseURL == "" {
		baseURL = "http://localhost:8080/mock-storage"
	}
	return &MockStorageProvider{
		BaseURL: strings.TrimRight(baseURL, "/"),
		Bucket:  bucket,
	}
}

func (m *MockStorageProvider) GeneratePresignedUploadURL(ctx context.Context, key string, contentType string, expiry time.Duration) (string, error) {
	if strings.TrimSpace(key) == "" {
		return "", ErrInvalidKey
	}
	key = strings.TrimPrefix(key, "/")
	expiresAt := time.Now().Add(expiry).Unix()
	return fmt.Sprintf("%s/%s/%s?expires=%d&content_type=%s&signature=mock_sig_valid",
		m.BaseURL, m.Bucket, key, expiresAt, url.QueryEscape(contentType)), nil
}

func (m *MockStorageProvider) DeleteObject(ctx context.Context, key string) error {
	// In-memory/mock no-op
	return nil
}

func (m *MockStorageProvider) GetPublicURL(key string) string {
	key = strings.TrimPrefix(key, "/")
	return fmt.Sprintf("%s/%s/%s", m.BaseURL, m.Bucket, key)
}
