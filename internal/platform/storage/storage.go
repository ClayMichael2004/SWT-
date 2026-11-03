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

// NewStorageFromEnv initializes S3/R2 provider if configured, or falls back to Mock provider for local dev.
func NewStorageFromEnv() StorageProvider {
	bucket := os.Getenv("STORAGE_BUCKET")
	if bucket == "" {
		bucket = os.Getenv("S3_BUCKET")
	}

	endpoint := os.Getenv("STORAGE_ENDPOINT")
	if endpoint == "" {
		endpoint = os.Getenv("S3_ENDPOINT")
	}

	region := os.Getenv("STORAGE_REGION")
	if region == "" {
		region = os.Getenv("AWS_REGION")
	}
	if region == "" {
		region = "auto"
	}

	accessKey := os.Getenv("STORAGE_ACCESS_KEY")
	if accessKey == "" {
		accessKey = os.Getenv("AWS_ACCESS_KEY_ID")
	}

	secretKey := os.Getenv("STORAGE_SECRET_KEY")
	if secretKey == "" {
		secretKey = os.Getenv("AWS_SECRET_ACCESS_KEY")
	}

	publicBaseURL := os.Getenv("STORAGE_PUBLIC_URL")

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
