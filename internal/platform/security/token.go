package security

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"golang.org/x/crypto/argon2"
)

var (
	ErrInvalidToken     = errors.New("invalid or expired token")
	ErrHashMismatch     = errors.New("hash and password do not match")
	ErrPasswordTooLong  = errors.New("password exceeds maximum allowed length of 128 characters")
	ErrPasswordTooShort = errors.New("password must be at least 8 characters long")
)

const (
	tokenIssuer   = "swt-api"
	minPasswordLen = 8
	maxPasswordLen = 128

	// OWASP low-memory Argon2id defaults (safe for 512 MB Render Free containers)
	argon2Memory  uint32 = 19 * 1024
	argon2Time    uint32 = 2
	argon2Threads uint8  = 1

	// DummyArgon2idHash is a valid precomputed Argon2id hash used for constant-time dummy verification
	DummyArgon2idHash = "$argon2id$v=19$m=19456,t=2,p=1$dGVzdHNhbHRmb3JkdW1teTE$dGVzdGhhc2hmb3JkdW1teXRpbWluZ3Byb3RlY3Q"
)

// Limit concurrent Argon2id derivations so burst traffic cannot OOMKill a 512 MB container.
var argon2Sem = make(chan struct{}, 2)

type TokenClaims struct {
	UserID uuid.UUID `json:"user_id"`
	jwt.RegisteredClaims
}

type SecurityManager struct {
	jwtSecret      []byte
	accessDuration time.Duration
}

func NewSecurityManager(jwtSecret string, accessDuration time.Duration) *SecurityManager {
	return &SecurityManager{
		jwtSecret:      []byte(jwtSecret),
		accessDuration: accessDuration,
	}
}

// GenerateAccessToken signs a short-lived HMAC-SHA256 JWT
func (s *SecurityManager) GenerateAccessToken(userID uuid.UUID) (string, error) {
	if userID == uuid.Nil {
		return "", errors.New("cannot generate access token for nil user ID")
	}
	now := time.Now()
	claims := TokenClaims{
		UserID: userID,
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        uuid.New().String(),
			Issuer:    tokenIssuer,
			Subject:   userID.String(),
			ExpiresAt: jwt.NewNumericDate(now.Add(s.accessDuration)),
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString(s.jwtSecret)
}

// VerifyAccessToken decodes and validates signature, algorithm, issuer, and expiration
func (s *SecurityManager) VerifyAccessToken(tokenString string) (*TokenClaims, error) {
	token, err := jwt.ParseWithClaims(tokenString, &TokenClaims{}, func(token *jwt.Token) (interface{}, error) {
		// Strict algorithm check: prevent algorithm confusion attacks
		if token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
			return nil, fmt.Errorf("unexpected signing algorithm: %v", token.Header["alg"])
		}
		return s.jwtSecret, nil
	})
	if err != nil {
		return nil, ErrInvalidToken
	}

	claims, ok := token.Claims.(*TokenClaims)
	if !ok || !token.Valid {
		return nil, ErrInvalidToken
	}

	// Verify expected token issuer and non-nil user identity
	if claims.Issuer != tokenIssuer || claims.UserID == uuid.Nil || claims.Subject == "" {
		return nil, ErrInvalidToken
	}

	return claims, nil
}

// GenerateRandomToken generates high-entropy strings for refresh tokens
func (s *SecurityManager) GenerateRandomToken(bytesLen int) (string, error) {
	if bytesLen < 32 {
		bytesLen = 32
	}
	b := make([]byte, bytesLen)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// HashPassword hashes credentials using Argon2id with strict length bounds
func (s *SecurityManager) HashPassword(password string) (string, error) {
	if len(password) < minPasswordLen {
		return "", ErrPasswordTooShort
	}
	if len(password) > maxPasswordLen {
		return "", ErrPasswordTooLong
	}

	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}

	argon2Sem <- struct{}{}
	hash := argon2.IDKey([]byte(password), salt, argon2Time, argon2Memory, argon2Threads, 32)
	<-argon2Sem

	b64Salt := base64.RawStdEncoding.EncodeToString(salt)
	b64Hash := base64.RawStdEncoding.EncodeToString(hash)

	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, argon2Memory, argon2Time, argon2Threads, b64Salt, b64Hash), nil
}

// VerifyPassword validates raw password input against stored Argon2id string with constant-time comparison
func (s *SecurityManager) VerifyPassword(password, encodedHash string) error {
	if len(password) < minPasswordLen {
		return ErrPasswordTooShort
	}
	if len(password) > maxPasswordLen {
		return ErrPasswordTooLong
	}

	parts := strings.Split(encodedHash, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return ErrHashMismatch
	}

	var memory uint32
	var iterations uint32
	var threads uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &memory, &iterations, &threads); err != nil {
		return ErrHashMismatch
	}
	if memory == 0 || memory > 128*1024 || iterations == 0 || iterations > 10 || threads == 0 || threads > 8 {
		return ErrHashMismatch
	}

	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return ErrHashMismatch
	}

	decodedHash, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(decodedHash) == 0 {
		return ErrHashMismatch
	}

	argon2Sem <- struct{}{}
	comparisonHash := argon2.IDKey([]byte(password), salt, iterations, memory, threads, uint32(len(decodedHash)))
	<-argon2Sem

	if subtle.ConstantTimeCompare(decodedHash, comparisonHash) == 1 {
		return nil
	}
	return ErrHashMismatch
}

func (s *SecurityManager) otpHMACKey() []byte {
	mac := hmac.New(sha256.New, s.jwtSecret)
	mac.Write([]byte("swt-password-reset-otp-key-v1"))
	return mac.Sum(nil)
}

// HashOTP derives a domain-separated HMAC-SHA256 hex digest for a single-use reset OTP.
func (s *SecurityManager) HashOTP(email, otp string) string {
	normalizedEmail := strings.ToLower(strings.TrimSpace(email))
	cleanOTP := strings.TrimSpace(otp)
	mac := hmac.New(sha256.New, s.otpHMACKey())
	mac.Write([]byte(normalizedEmail))
	mac.Write([]byte(":"))
	mac.Write([]byte(cleanOTP))
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifyOTPHash performs constant-time HMAC verification against a stored OTP hash.
func (s *SecurityManager) VerifyOTPHash(email, otp, expectedHex string) bool {
	computed := s.HashOTP(email, otp)
	return subtle.ConstantTimeCompare([]byte(computed), []byte(strings.TrimSpace(expectedHex))) == 1
}

// GenerateNumericOTP generates a cryptographically uniform numeric OTP string without modulo bias.
func GenerateNumericOTP(digits int) (string, error) {
	if digits <= 0 || digits > 12 {
		digits = 6
	}
	ten := big.NewInt(10)
	var b strings.Builder
	b.Grow(digits)
	for i := 0; i < digits; i++ {
		n, err := rand.Int(rand.Reader, ten)
		if err != nil {
			return "", err
		}
		b.WriteByte(byte('0' + n.Int64()))
	}
	return b.String(), nil
}
