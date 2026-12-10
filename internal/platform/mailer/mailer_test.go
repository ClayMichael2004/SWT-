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
	codes := []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusInternalServerError}
	for _, status := range codes {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
			_, _ = w.Write([]byte(`{"code":"provider_rejected","message":"Sender or key invalid"}`))
		}))

		secretKey := "xkeysib-super-secret-value-do-not-leak"
		secretOTP := "918273"
		m := mailer.NewBrevoMailer(secretKey, "sender@example.com", "SWT", srv.URL)
		err := m.SendPasswordResetOTP(context.Background(), "user@example.com", secretOTP, 10)
		srv.Close()

		if err == nil {
			t.Fatalf("status %d: expected error from Brevo", status)
		}
		if !errors.Is(err, mailer.ErrEmailDeliveryFailed) {
			t.Errorf("status %d: expected ErrEmailDeliveryFailed, got %v", status, err)
		}
		var deliveryErr *mailer.DeliveryError
		if !errors.As(err, &deliveryErr) {
			t.Fatalf("status %d: expected *mailer.DeliveryError, got %T", status, err)
		}
		if deliveryErr.StatusCode != status {
			t.Errorf("expected StatusCode=%d, got %d", status, deliveryErr.StatusCode)
		}
		if !strings.Contains(deliveryErr.ProviderMessage, "provider_rejected") {
			t.Errorf("expected sanitized provider snippet, got %q", deliveryErr.ProviderMessage)
		}
		if strings.Contains(err.Error(), secretKey) || strings.Contains(err.Error(), secretOTP) {
			t.Fatalf("SECURITY FAILURE: error leaked secret API key or OTP: %v", err)
		}
	}
}

func TestBrevoMailerTransportErrorWrapsDeliveryFailed(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	closedURL := srv.URL
	srv.Close()

	secretKey := "xkeysib-transport-secret"
	secretOTP := "654987"
	m := mailer.NewBrevoMailer(secretKey, "sender@example.com", "SWT", closedURL)
	err := m.SendPasswordResetOTP(context.Background(), "user@example.com", secretOTP, 10)
	if !errors.Is(err, mailer.ErrEmailDeliveryFailed) {
		t.Fatalf("expected ErrEmailDeliveryFailed on unreachable endpoint, got %v", err)
	}
	if strings.Contains(err.Error(), secretKey) || strings.Contains(err.Error(), secretOTP) {
		t.Fatalf("SECURITY FAILURE: transport error leaked secret key or OTP: %v", err)
	}
}

func TestNewMailerFromEnv(t *testing.T) {
	t.Run("unconfigured when env vars empty", func(t *testing.T) {
		t.Setenv("BREVO_API_KEY", "")
		t.Setenv("MAIL_FROM_EMAIL", "")
		t.Setenv("MAIL_FROM_NAME", "")
		t.Setenv("BREVO_API_URL", "")
		m := mailer.NewMailerFromEnv()
		if m.IsConfigured() {
			t.Fatalf("expected unconfigured mailer when env empty")
		}
	})

	t.Run("unconfigured when MAIL_FROM_EMAIL missing", func(t *testing.T) {
		t.Setenv("BREVO_API_KEY", "xkeysib-only-key")
		t.Setenv("MAIL_FROM_EMAIL", "")
		m := mailer.NewMailerFromEnv()
		if m.IsConfigured() {
			t.Fatalf("expected unconfigured mailer when MAIL_FROM_EMAIL missing")
		}
	})

	t.Run("unconfigured when BREVO_API_KEY missing", func(t *testing.T) {
		t.Setenv("BREVO_API_KEY", "")
		t.Setenv("MAIL_FROM_EMAIL", "verified@example.com")
		m := mailer.NewMailerFromEnv()
		if m.IsConfigured() {
			t.Fatalf("expected unconfigured mailer when BREVO_API_KEY missing")
		}
	})

	t.Run("configured when both set and routes through BREVO_API_URL", func(t *testing.T) {
		called := false
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			called = true
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"messageId":"ok"}`))
		}))
		defer srv.Close()

		t.Setenv("BREVO_API_KEY", "xkeysib-valid-key")
		t.Setenv("MAIL_FROM_EMAIL", "verified@example.com")
		t.Setenv("MAIL_FROM_NAME", "SWT Alerts")
		t.Setenv("BREVO_API_URL", srv.URL)

		m := mailer.NewMailerFromEnv()
		if !m.IsConfigured() {
			t.Fatalf("expected configured BrevoMailer")
		}
		if err := m.SendPasswordResetOTP(context.Background(), "u@example.com", "112233", 10); err != nil {
			t.Fatalf("expected delivery success, got %v", err)
		}
		if !called {
			t.Errorf("expected test Brevo endpoint to be called")
		}
	})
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
