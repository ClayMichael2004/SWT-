package storage

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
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

	normalizedCT := strings.ToLower(strings.TrimSpace(contentType))

	query := url.Values{}
	query.Set("X-Amz-Algorithm", "AWS4-HMAC-SHA256")
	query.Set("X-Amz-Credential", credential)
	query.Set("X-Amz-Date", amzDate)
	query.Set("X-Amz-Expires", fmt.Sprintf("%d", expiresSec))

	var canonicalHeaders string
	var signedHeaders string
	if normalizedCT != "" {
		signedHeaders = "content-type;host"
		canonicalHeaders = fmt.Sprintf("content-type:%s\nhost:%s\n", normalizedCT, host)
	} else {
		signedHeaders = "host"
		canonicalHeaders = fmt.Sprintf("host:%s\n", host)
	}
	query.Set("X-Amz-SignedHeaders", signedHeaders)

	canonicalQuery := query.Encode()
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

// DeleteObject issues an authenticated AWS SigV4 HTTP DELETE against the object store
func (s *S3StorageProvider) DeleteObject(ctx context.Context, key string) error {
	if strings.TrimSpace(key) == "" {
		return ErrInvalidKey
	}

	key = strings.TrimPrefix(key, "/")
	parsedURL, err := url.Parse(s.config.Endpoint)
	if err != nil {
		return err
	}

	now := time.Now().UTC()
	dateStamp := now.Format("20060102")
	amzDate := now.Format("20060102T150405Z")

	var canonicalURI string
	var host string
	if strings.Contains(parsedURL.Host, s.config.Bucket) {
		canonicalURI = "/" + key
		host = parsedURL.Host
	} else {
		canonicalURI = "/" + s.config.Bucket + "/" + key
		host = parsedURL.Host
	}

	scheme := parsedURL.Scheme
	if scheme == "" {
		scheme = "https"
	}
	requestURL := fmt.Sprintf("%s://%s%s", scheme, host, canonicalURI)

	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, requestURL, nil)
	if err != nil {
		return err
	}

	// Calculate SigV4 authorization header for DELETE
	payloadHash := sha256Hex([]byte(""))
	canonicalHeaders := fmt.Sprintf("host:%s\nx-amz-content-sha256:%s\nx-amz-date:%s\n", host, payloadHash, amzDate)
	signedHeaders := "host;x-amz-content-sha256;x-amz-date"
	canonicalQuery := ""

	canonicalRequest := fmt.Sprintf("DELETE\n%s\n%s\n%s\n%s\n%s",
		canonicalURI,
		canonicalQuery,
		canonicalHeaders,
		signedHeaders,
		payloadHash,
	)

	credentialScope := fmt.Sprintf("%s/%s/s3/aws4_request", dateStamp, s.config.Region)
	stringToSign := fmt.Sprintf("AWS4-HMAC-SHA256\n%s\n%s\n%s",
		amzDate,
		credentialScope,
		sha256Hex([]byte(canonicalRequest)),
	)

	signingKey := getSignatureKey(s.config.SecretKey, dateStamp, s.config.Region, "s3")
	signature := hex.EncodeToString(hmacSHA256(signingKey, []byte(stringToSign)))
	authHeader := fmt.Sprintf("AWS4-HMAC-SHA256 Credential=%s/%s, SignedHeaders=%s, Signature=%s",
		s.config.AccessKey, credentialScope, signedHeaders, signature)

	req.Header.Set("x-amz-date", amzDate)
	req.Header.Set("x-amz-content-sha256", payloadHash)
	req.Header.Set("Authorization", authHeader)

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
	}()
	if resp.StatusCode >= 400 && resp.StatusCode != http.StatusNotFound {
		return fmt.Errorf("s3 delete object returned status %d", resp.StatusCode)
	}
	return nil
}

func (s *S3StorageProvider) GetPublicURL(key string) string {
	key = strings.TrimPrefix(key, "/")
	if s.config.PublicBaseURL != "" {
		return fmt.Sprintf("%s/%s", strings.TrimRight(s.config.PublicBaseURL, "/"), key)
	}
	if parsedURL, err := url.Parse(s.config.Endpoint); err == nil && s.config.Bucket != "" && strings.Contains(parsedURL.Host, s.config.Bucket) {
		return fmt.Sprintf("%s/%s", s.config.Endpoint, key)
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
