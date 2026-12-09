package middleware_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"swt-backend/internal/handler/http/middleware"

	"github.com/gin-gonic/gin"
)

func TestRateLimiter(t *testing.T) {
	// 5 requests per second, burst 3
	rl := middleware.NewRateLimiter(5, 3)
	defer rl.Stop()

	router := gin.New()
	router.Use(rl.Middleware())
	router.GET("/ping", func(c *gin.Context) {
		c.String(http.StatusOK, "pong")
	})

	// First 3 requests should be accepted (within burst limit)
	for i := 0; i < 3; i++ {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/ping", nil)
		req.RemoteAddr = "192.0.2.1:12345"
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("request %d: expected 200, got %d", i+1, w.Code)
		}
	}

	// 4th request should be rate-limited (429 Too Many Requests)
	w4 := httptest.NewRecorder()
	req4, _ := http.NewRequest(http.MethodGet, "/ping", nil)
	req4.RemoteAddr = "192.0.2.1:12345"
	router.ServeHTTP(w4, req4)

	if w4.Code != http.StatusTooManyRequests {
		t.Errorf("4th request: expected 429 Too Many Requests, got %d", w4.Code)
	}

	if w4.Header().Get("Retry-After") == "" {
		t.Errorf("expected Retry-After header on rate limited response")
	}

	// Verify idempotent Stop() does not panic
	rl.Stop()
	rl.Stop()
}
