package security_test

import (
	"encoding/base64"
	"fmt"
	"strings"
	"testing"
	"time"

	"swt-backend/internal/platform/security"

	"github.com/google/uuid"
	"golang.org/x/crypto/argon2"
)

func TestPasswordHashingAndVerification(t *testing.T) {
	sm := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)

	password := "CorrectHorseBatteryStaple123!"

	hash, err := sm.HashPassword(password)
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}

	if !strings.HasPrefix(hash, "$argon2id$") {
		t.Errorf("expected hash to start with $argon2id$, got: %s", hash)
	}

	// Verify with correct password
	if err := sm.VerifyPassword(password, hash); err != nil {
		t.Errorf("VerifyPassword with correct password failed: %v", err)
	}

	// Verify with wrong password
	if err := sm.VerifyPassword("WrongPassword123!", hash); err != security.ErrHashMismatch {
		t.Errorf("VerifyPassword with wrong password: want ErrHashMismatch, got %v", err)
	}

	// Verify with malformed hash
	if err := sm.VerifyPassword(password, "malformed_hash"); err != security.ErrHashMismatch {
		t.Errorf("VerifyPassword with malformed hash: want ErrHashMismatch, got %v", err)
	}

	// Verify legacy Argon2id hash (m=65536,t=1,p=4) compatibility
	legacySalt := []byte("1234567890123456")
	legacyKey := argon2.IDKey([]byte(password), legacySalt, 1, 64*1024, 4, 32)
	legacyHash := fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, 64*1024, 1, 4,
		base64.RawStdEncoding.EncodeToString(legacySalt),
		base64.RawStdEncoding.EncodeToString(legacyKey),
	)
	if err := sm.VerifyPassword(password, legacyHash); err != nil {
		t.Errorf("VerifyPassword failed on valid legacy m=65536,t=1,p=4 hash: %v", err)
	}
	if err := sm.VerifyPassword("WrongPassword123!", legacyHash); err != security.ErrHashMismatch {
		t.Errorf("VerifyPassword legacy hash should reject wrong password, got %v", err)
	}

	// Verify minimum password length rejection (< 8 characters)
	tooShortPassword := "Pass1!"
	if _, err := sm.HashPassword(tooShortPassword); err != security.ErrPasswordTooShort {
		t.Errorf("HashPassword with < 8 chars: want ErrPasswordTooShort, got %v", err)
	}
	if err := sm.VerifyPassword(tooShortPassword, hash); err != security.ErrPasswordTooShort {
		t.Errorf("VerifyPassword with < 8 chars: want ErrPasswordTooShort, got %v", err)
	}

	// Verify maximum password length rejection (mitigates DoS via huge password hashing)
	tooLongPassword := strings.Repeat("A", 129)
	if _, err := sm.HashPassword(tooLongPassword); err != security.ErrPasswordTooLong {
		t.Errorf("HashPassword with 129 chars: want ErrPasswordTooLong, got %v", err)
	}
	if err := sm.VerifyPassword(tooLongPassword, hash); err != security.ErrPasswordTooLong {
		t.Errorf("VerifyPassword with 129 chars: want ErrPasswordTooLong, got %v", err)
	}
}

func TestAccessTokenGenerationAndVerification(t *testing.T) {
	secret := "test-jwt-secret-key-minimum-32-chars-long"
	sm := security.NewSecurityManager(secret, 15*time.Minute)

	// Reject nil UUID on generation
	if _, err := sm.GenerateAccessToken(uuid.Nil); err == nil {
		t.Errorf("expected error when generating token for nil UUID")
	}

	userID := uuid.New()

	tokenStr, err := sm.GenerateAccessToken(userID)
	if err != nil {
		t.Fatalf("GenerateAccessToken failed: %v", err)
	}

	claims, err := sm.VerifyAccessToken(tokenStr)
	if err != nil {
		t.Fatalf("VerifyAccessToken failed: %v", err)
	}

	if claims.UserID != userID {
		t.Errorf("VerifyAccessToken UserID mismatch: got %v, want %v", claims.UserID, userID)
	}
	if claims.ID == "" {
		t.Errorf("expected unique JTI on claims, got empty string")
	}

	// Verify with different secret
	diffSM := security.NewSecurityManager("different-secret-key-minimum-32-chars-ok", 15*time.Minute)
	if _, err := diffSM.VerifyAccessToken(tokenStr); err != security.ErrInvalidToken {
		t.Errorf("expected ErrInvalidToken for mismatched secret, got %v", err)
	}

	// Verify expired token
	expiredSM := security.NewSecurityManager(secret, -1*time.Minute)
	expiredToken, err := expiredSM.GenerateAccessToken(userID)
	if err != nil {
		t.Fatalf("failed to generate expired token: %v", err)
	}
	if _, err := sm.VerifyAccessToken(expiredToken); err != security.ErrInvalidToken {
		t.Errorf("expected ErrInvalidToken for expired token, got %v", err)
	}

	// Verify malformed token string
	if _, err := sm.VerifyAccessToken("not.a.valid.jwt"); err != security.ErrInvalidToken {
		t.Errorf("expected ErrInvalidToken for malformed token, got %v", err)
	}
}

func TestRandomTokenGeneration(t *testing.T) {
	sm := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)

	token1, err := sm.GenerateRandomToken(32)
	if err != nil {
		t.Fatalf("GenerateRandomToken failed: %v", err)
	}

	token2, err := sm.GenerateRandomToken(32)
	if err != nil {
		t.Fatalf("GenerateRandomToken failed: %v", err)
	}

	if token1 == token2 {
		t.Errorf("expected two random tokens to differ, but both were: %s", token1)
	}

	if len(token1) < 32 {
		t.Errorf("expected base64 token length >= 32, got %d", len(token1))
	}
}

func TestOTPGenerationAndVerification(t *testing.T) {
	sm := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)

	otp, err := security.GenerateNumericOTP(6)
	if err != nil {
		t.Fatalf("GenerateNumericOTP failed: %v", err)
	}
	if len(otp) != 6 {
		t.Fatalf("expected 6-digit OTP, got %q", otp)
	}
	for _, r := range otp {
		if r < '0' || r > '9' {
			t.Fatalf("expected digits only in OTP, got %q", otp)
		}
	}

	hash := sm.HashOTP("User@Example.com", otp)
	if len(hash) != 64 {
		t.Fatalf("expected 64-char hex HMAC hash, got len=%d", len(hash))
	}
	if !sm.VerifyOTPHash("  user@example.com ", otp, hash) {
		t.Errorf("expected VerifyOTPHash to match normalized email and valid OTP")
	}
	if sm.VerifyOTPHash("other@example.com", otp, hash) {
		t.Errorf("expected VerifyOTPHash to reject different email")
	}
	if sm.VerifyOTPHash("user@example.com", "000000", hash) && otp != "000000" {
		t.Errorf("expected VerifyOTPHash to reject wrong OTP")
	}
}

