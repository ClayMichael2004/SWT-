package mailer_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"swt-backend/internal/platform/mailer"
)

func TestBrevoMailerSuccess(t *testing.T) {
	var capturedAPIKey string
	var capturedBody map[string]interface{}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("expected POST, got %s", r.Method)
		}
		capturedAPIKey = r.Header.Get("api-key")
		if err := json.NewDecoder(r.Body).Decode(&capturedBody); err != nil {
			t.Fatalf("failed to decode request JSON: %v", err)
		}
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"messageId":"<msg-123@brevo.com>"}`))
	}))
	defer srv.Close()

	m := mailer.NewBrevoMailer("xkeysib-test-secret", "sender@example.com", "SWT App", srv.URL)
	if !m.IsConfigured() {
		t.Fatalf("expected BrevoMailer to report configured")
	}

	if err := m.SendPasswordResetOTP(context.Background(), "user@example.com", "482910", 10); err != nil {
		t.Fatalf("SendPasswordResetOTP failed: %v", err)
	}

	if capturedAPIKey != "xkeysib-test-secret" {
		t.Errorf("expected api-key header 'xkeysib-test-secret', got %q", capturedAPIKey)
	}
	textContent, _ := capturedBody["textContent"].(string)
	if !strings.Contains(textContent, "482910") {
		t.Errorf("expected OTP code in textContent, got %q", textContent)
	}
	htmlContent, _ := capturedBody["htmlContent"].(string)
	if !strings.Contains(htmlContent, "482910") {
		t.Errorf("expected OTP code in htmlContent, got %q", htmlContent)
	}
}

func TestBrevoMailerHandlesHTTPError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"code":"unauthorized","message":"Key not found"}`))
	}))
	defer srv.Close()

	m := mailer.NewBrevoMailer("bad-key", "sender@example.com", "SWT", srv.URL)
	err := m.SendPasswordResetOTP(context.Background(), "user@example.com", "123456", 10)
	if err == nil {
		t.Fatalf("expected error on HTTP 401 from Brevo")
	}
	if !strings.Contains(err.Error(), "401") {
		t.Errorf("expected status 401 in error message, got %v", err)
	}
}

func TestNoopMailerReturnsUnconfigured(t *testing.T) {
	m := &mailer.NoopMailer{}
	if m.IsConfigured() {
		t.Fatalf("expected NoopMailer.IsConfigured() to be false")
	}
	err := m.SendPasswordResetOTP(context.Background(), "user@example.com", "123456", 10)
	if !errors.Is(err, mailer.ErrMailerNotConfigured) {
		t.Fatalf("expected ErrMailerNotConfigured, got %v", err)
	}
}
