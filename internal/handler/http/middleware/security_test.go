package middleware_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"swt-backend/internal/handler/http/middleware"

	"github.com/gin-gonic/gin"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func TestSecurityHeadersMiddleware(t *testing.T) {
	router := gin.New()
	router.Use(middleware.SecurityHeadersMiddleware())
	router.GET("/test", func(c *gin.Context) {
		c.String(http.StatusOK, "ok")
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodGet, "/test", nil)
	router.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}

	expectedHeaders := map[string]string{
		"X-Content-Type-Options":    "nosniff",
		"X-Frame-Options":           "DENY",
		"X-XSS-Protection":          "1; mode=block",
		"Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
	}

	for key, expectedVal := range expectedHeaders {
		if val := w.Header().Get(key); val != expectedVal {
			t.Errorf("header %s: got %q, want %q", key, val, expectedVal)
		}
	}
}

func TestCORSMiddleware(t *testing.T) {
	router := gin.New()
	router.Use(middleware.CORSMiddleware("https://app.example.com"))
	router.GET("/test", func(c *gin.Context) {
		c.String(http.StatusOK, "cors ok")
	})

	// Preflight OPTIONS request
	wPreflight := httptest.NewRecorder()
	reqPreflight, _ := http.NewRequest(http.MethodOptions, "/test", nil)
	reqPreflight.Header.Set("Origin", "https://app.example.com")
	router.ServeHTTP(wPreflight, reqPreflight)

	if wPreflight.Code != http.StatusNoContent {
		t.Errorf("preflight expected 204 No Content, got %d", wPreflight.Code)
	}
	if wPreflight.Header().Get("Access-Control-Allow-Origin") != "https://app.example.com" {
		t.Errorf("expected Access-Control-Allow-Origin https://app.example.com")
	}

	// Normal request
	wNormal := httptest.NewRecorder()
	reqNormal, _ := http.NewRequest(http.MethodGet, "/test", nil)
	reqNormal.Header.Set("Origin", "https://app.example.com")
	router.ServeHTTP(wNormal, reqNormal)

	if wNormal.Code != http.StatusOK {
		t.Errorf("expected 200 OK, got %d", wNormal.Code)
	}
	if wNormal.Header().Get("Access-Control-Allow-Origin") != "https://app.example.com" {
		t.Errorf("expected Access-Control-Allow-Origin https://app.example.com")
	}
	if wNormal.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Errorf("expected Access-Control-Allow-Credentials: true for allowlisted origin")
	}

	// Security: Wildcard/unrestricted mode MUST NOT allow credentials (CWE-942 mitigation)
	routerWildcard := gin.New()
	routerWildcard.Use(middleware.CORSMiddleware()) // no origins specified = wildcard
	routerWildcard.GET("/public", func(c *gin.Context) {
		c.String(http.StatusOK, "public ok")
	})

	wWildcard := httptest.NewRecorder()
	reqWildcard, _ := http.NewRequest(http.MethodGet, "/public", nil)
	reqWildcard.Header.Set("Origin", "https://attacker.evil.com")
	routerWildcard.ServeHTTP(wWildcard, reqWildcard)

	if wWildcard.Header().Get("Access-Control-Allow-Credentials") == "true" {
		t.Errorf("SECURITY VULNERABILITY (CWE-942): Access-Control-Allow-Credentials must NOT be true in wildcard mode")
	}
	if wWildcard.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Errorf("expected Access-Control-Allow-Origin: *, got: %s", wWildcard.Header().Get("Access-Control-Allow-Origin"))
	}
}

func TestMaxBodySizeMiddleware(t *testing.T) {
	router := gin.New()
	router.Use(middleware.MaxBodySizeMiddleware(10)) // 10 bytes limit
	router.POST("/upload", func(c *gin.Context) {
		buf := make([]byte, 50)
		_, err := c.Request.Body.Read(buf)
		if err != nil && err.Error() == "http: request body too large" {
			c.String(http.StatusRequestEntityTooLarge, "too large")
			return
		}
		c.String(http.StatusOK, "accepted")
	})

	// Request within limit
	wSmall := httptest.NewRecorder()
	reqSmall, _ := http.NewRequest(http.MethodPost, "/upload", strings.NewReader("12345"))
	router.ServeHTTP(wSmall, reqSmall)
	if wSmall.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", wSmall.Code)
	}

	// Request exceeding limit
	wBig := httptest.NewRecorder()
	reqBig, _ := http.NewRequest(http.MethodPost, "/upload", strings.NewReader("12345678901234567890"))
	router.ServeHTTP(wBig, reqBig)
	if wBig.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("expected 413 Request Entity Too Large, got %d", wBig.Code)
	}
}
