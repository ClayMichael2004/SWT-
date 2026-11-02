package middleware_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"swt-backend/internal/handler/http/middleware"
	"swt-backend/internal/platform/security"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func TestAuthMiddleware(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)

	testUserID := uuid.New()
	validToken, err := sec.GenerateAccessToken(testUserID)
	if err != nil {
		t.Fatalf("failed to generate token: %v", err)
	}

	router := gin.New()
	router.Use(middleware.AuthMiddleware(sec))
	router.GET("/protected", func(c *gin.Context) {
		uid, ok := middleware.GetUserIDFromContext(c)
		if !ok || uid != testUserID {
			c.String(http.StatusInternalServerError, "context uid mismatch")
			return
		}
		c.String(http.StatusOK, "authenticated")
	})

	// 1. Missing Authorization header
	w1 := httptest.NewRecorder()
	req1, _ := http.NewRequest(http.MethodGet, "/protected", nil)
	router.ServeHTTP(w1, req1)
	if w1.Code != http.StatusUnauthorized {
		t.Errorf("missing header: expected 401, got %d", w1.Code)
	}

	// 2. Malformed Authorization header
	w2 := httptest.NewRecorder()
	req2, _ := http.NewRequest(http.MethodGet, "/protected", nil)
	req2.Header.Set("Authorization", "InvalidFormatToken")
	router.ServeHTTP(w2, req2)
	if w2.Code != http.StatusUnauthorized {
		t.Errorf("malformed header: expected 401, got %d", w2.Code)
	}

	// 3. Invalid/Tampered token
	w3 := httptest.NewRecorder()
	req3, _ := http.NewRequest(http.MethodGet, "/protected", nil)
	req3.Header.Set("Authorization", "Bearer invalid.jwt.signature")
	router.ServeHTTP(w3, req3)
	if w3.Code != http.StatusUnauthorized {
		t.Errorf("invalid token: expected 401, got %d", w3.Code)
	}

	// 4. Valid token
	w4 := httptest.NewRecorder()
	req4, _ := http.NewRequest(http.MethodGet, "/protected", nil)
	req4.Header.Set("Authorization", "Bearer "+validToken)
	router.ServeHTTP(w4, req4)
	if w4.Code != http.StatusOK {
		t.Errorf("valid token: expected 200, got %d. Body: %s", w4.Code, w4.Body.String())
	}
}
