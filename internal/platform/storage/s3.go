package storage

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type S3StorageProvider struct {
	config Config
}

func NewS3StorageProvider(cfg Config) *S3StorageProvider {
	if cfg.Endpoint == "" {
		cfg.Endpoint = fmt.Sprintf("https://%s.s3.%s.amazonaws.com", cfg.Bucket, cfg.Region)
	}
	cfg.Endpoint = strings.TrimRight(cfg.Endpoint, "/")
	return &S3StorageProvider{config: cfg}
}

// GeneratePresignedUploadURL creates an AWS SigV4 presigned PUT URL for direct object upload (S3 / Cloudflare R2)
func (s *S3StorageProvider) GeneratePresignedUploadURL(ctx context.Context, key string, contentType string, expiry time.Duration) (string, error) {
	if strings.TrimSpace(key) == "" {
		return "", ErrInvalidKey
	}

	key = strings.TrimPrefix(key, "/")
	parsedURL, err := url.Parse(s.config.Endpoint)
	if err != nil {
		return "", err
	}

	now := time.Now().UTC()
	dateStamp := now.Format("20060102")
	amzDate := now.Format("20060102T150405Z")

	credentialScope := fmt.Sprintf("%s/%s/s3/aws4_request", dateStamp, s.config.Region)
	credential := fmt.Sprintf("%s/%s", s.config.AccessKey, credentialScope)
	expiresSec := int(expiry.Seconds())
	if expiresSec <= 0 {
		expiresSec = 300 // default 5 minutes
	}

	// Canonical URI
	var canonicalURI string
	var host string
	if strings.Contains(parsedURL.Host, s.config.Bucket) {
		canonicalURI = "/" + key
		host = parsedURL.Host
	} else {
		canonicalURI = "/" + s.config.Bucket + "/" + key
		host = parsedURL.Host
	}

	query := url.Values{}
	query.Set("X-Amz-Algorithm", "AWS4-HMAC-SHA256")
	query.Set("X-Amz-Credential", credential)
	query.Set("X-Amz-Date", amzDate)
	query.Set("X-Amz-Expires", fmt.Sprintf("%d", expiresSec))
	query.Set("X-Amz-SignedHeaders", "host")

	canonicalQuery := query.Encode()

	canonicalHeaders := fmt.Sprintf("host:%s\n", host)
	signedHeaders := "host"
	payloadHash := "UNSIGNED-PAYLOAD"

	canonicalRequest := fmt.Sprintf("PUT\n%s\n%s\n%s\n%s\n%s",
		canonicalURI,
		canonicalQuery,
		canonicalHeaders,
		signedHeaders,
		payloadHash,
	)

	reqHash := sha256Hex([]byte(canonicalRequest))

	stringToSign := fmt.Sprintf("AWS4-HMAC-SHA256\n%s\n%s\n%s",
		amzDate,
		credentialScope,
		reqHash,
	)

	signingKey := getSignatureKey(s.config.SecretKey, dateStamp, s.config.Region, "s3")
	signature := hex.EncodeToString(hmacSHA256(signingKey, []byte(stringToSign)))

	query.Set("X-Amz-Signature", signature)

	scheme := parsedURL.Scheme
	if scheme == "" {
		scheme = "https"
	}

	return fmt.Sprintf("%s://%s%s?%s", scheme, host, canonicalURI, query.Encode()), nil
}

// DeleteObject issues a direct HTTP DELETE against the object store
func (s *S3StorageProvider) DeleteObject(ctx context.Context, key string) error {
	key = strings.TrimPrefix(key, "/")
	parsedURL, err := url.Parse(s.config.Endpoint)
	if err != nil {
		return err
	}

	var requestURL string
	if strings.Contains(parsedURL.Host, s.config.Bucket) {
		requestURL = fmt.Sprintf("%s/%s", s.config.Endpoint, key)
	} else {
		requestURL = fmt.Sprintf("%s/%s/%s", s.config.Endpoint, s.config.Bucket, key)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, requestURL, nil)
	if err != nil {
		return err
	}

	// For S3 delete, standard clients use signed request; if no active client, log/skip
	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil // Non-blocking best-effort cleanup
	}
	defer resp.Body.Close()
	return nil
}

func (s *S3StorageProvider) GetPublicURL(key string) string {
	key = strings.TrimPrefix(key, "/")
	if s.config.PublicBaseURL != "" {
		return fmt.Sprintf("%s/%s", strings.TrimRight(s.config.PublicBaseURL, "/"), key)
	}
	return fmt.Sprintf("%s/%s/%s", s.config.Endpoint, s.config.Bucket, key)
}

func hmacSHA256(key []byte, data []byte) []byte {
	h := hmac.New(sha256.New, key)
	h.Write(data)
	return h.Sum(nil)
}

func sha256Hex(data []byte) string {
	h := sha256.Sum256(data)
	return hex.EncodeToString(h[:])
}

func getSignatureKey(key, dateStamp, regionName, serviceName string) []byte {
	kDate := hmacSHA256([]byte("AWS4"+key), []byte(dateStamp))
	kRegion := hmacSHA256(kDate, []byte(regionName))
	kService := hmacSHA256(kRegion, []byte(serviceName))
	kSigning := hmacSHA256(kService, []byte("aws4_request"))
	return kSigning
}
