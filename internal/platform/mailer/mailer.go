package mailer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"
)

var (
	ErrMailerNotConfigured = errors.New("email service is not configured")
	ErrEmailDeliveryFailed = errors.New("email delivery failed")
)

// DeliveryError wraps provider-level email transport or HTTP errors safely (no secrets or OTPs).
type DeliveryError struct {
	StatusCode      int
	ProviderMessage string
}

func (e *DeliveryError) Error() string {
	if e.StatusCode > 0 {
		return fmt.Sprintf("brevo email delivery failed with status %d: %s", e.StatusCode, e.ProviderMessage)
	}
	return fmt.Sprintf("brevo email delivery failed: %s", e.ProviderMessage)
}

func (e *DeliveryError) Unwrap() error {
	return ErrEmailDeliveryFailed
}

const defaultBrevoEndpoint = "https://api.brevo.com/v3/smtp/email"

// Mailer delivers transactional security emails (such as password/PIN reset OTP codes).
type Mailer interface {
	SendPasswordResetOTP(ctx context.Context, toEmail, otp string, expiresInMinutes int) error
	IsConfigured() bool
}

// BrevoMailer delivers transactional emails via Brevo's HTTPS v3 SMTP Email API.
type BrevoMailer struct {
	APIKey     string
	FromEmail  string
	FromName   string
	Endpoint   string
	HTTPClient *http.Client
}

// NewBrevoMailer creates a Brevo HTTPS API mailer instance.
func NewBrevoMailer(apiKey, fromEmail, fromName, endpoint string) *BrevoMailer {
	trimmedEndpoint := strings.TrimSpace(endpoint)
	if trimmedEndpoint == "" {
		trimmedEndpoint = defaultBrevoEndpoint
	}
	trimmedName := strings.TrimSpace(fromName)
	if trimmedName == "" {
		trimmedName = "SWT"
	}
	return &BrevoMailer{
		APIKey:     strings.TrimSpace(apiKey),
		FromEmail:  strings.TrimSpace(fromEmail),
		FromName:   trimmedName,
		Endpoint:   trimmedEndpoint,
		HTTPClient: &http.Client{Timeout: 10 * time.Second},
	}
}

func (m *BrevoMailer) IsConfigured() bool {
	return m.APIKey != "" && m.FromEmail != ""
}

type brevoAddress struct {
	Email string `json:"email"`
	Name  string `json:"name,omitempty"`
}

type brevoEmailRequest struct {
	Sender      brevoAddress   `json:"sender"`
	To          []brevoAddress `json:"to"`
	Subject     string         `json:"subject"`
	TextContent string         `json:"textContent"`
	HTMLContent string         `json:"htmlContent"`
}

func (m *BrevoMailer) SendPasswordResetOTP(ctx context.Context, toEmail, otp string, expiresInMinutes int) error {
	if !m.IsConfigured() {
		return ErrMailerNotConfigured
	}
	to := strings.TrimSpace(toEmail)
	if to == "" || strings.TrimSpace(otp) == "" {
		return errors.New("recipient email and OTP are required")
	}

	subject := fmt.Sprintf("Your SWT reset code: %s", otp)
	textBody := fmt.Sprintf(
		"Use this code to reset your SWT PIN:\n\n%s\n\nThis code expires in %d minutes. If you did not request a reset, you can safely ignore this email.",
		otp, expiresInMinutes,
	)
	htmlBody := fmt.Sprintf(
		`<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111827;">`+
			`<h2 style="margin:0 0 12px;font-size:20px;">Reset your SWT PIN</h2>`+
			`<p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#4b5563;">Enter this 6-digit code in the app to set a new PIN:</p>`+
			`<div style="background:#f3f4f6;border-radius:12px;padding:16px;text-align:center;font-size:28px;font-weight:800;letter-spacing:8px;color:#059669;margin:0 0 16px;">%s</div>`+
			`<p style="margin:0;font-size:13px;line-height:1.5;color:#6b7280;">This code expires in %d minutes. If you didn't ask to reset your PIN, you can ignore this email.</p>`+
			`</div>`,
		otp, expiresInMinutes,
	)

	payload, err := json.Marshal(brevoEmailRequest{
		Sender:      brevoAddress{Email: m.FromEmail, Name: m.FromName},
		To:          []brevoAddress{{Email: to}},
		Subject:     subject,
		TextContent: textBody,
		HTMLContent: htmlBody,
	})
	if err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.Endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("api-key", m.APIKey)

	resp, err := m.HTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrEmailDeliveryFailed, err)
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
	}()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		bodySnippet, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return &DeliveryError{
			StatusCode:      resp.StatusCode,
			ProviderMessage: strings.TrimSpace(string(bodySnippet)),
		}
	}

	return nil
}

// NoopMailer explicitly reports that outbound email delivery is unconfigured without logging OTPs.
type NoopMailer struct{}

func (n *NoopMailer) IsConfigured() bool {
	return false
}

func (n *NoopMailer) SendPasswordResetOTP(ctx context.Context, toEmail, otp string, expiresInMinutes int) error {
	return ErrMailerNotConfigured
}

// NewMailerFromEnv constructs a Brevo mailer when BREVO_API_KEY and MAIL_FROM_EMAIL are configured,
// otherwise returning a safe NoopMailer.
func NewMailerFromEnv() Mailer {
	apiKey := strings.TrimSpace(os.Getenv("BREVO_API_KEY"))
	fromEmail := strings.TrimSpace(os.Getenv("MAIL_FROM_EMAIL"))
	fromName := strings.TrimSpace(os.Getenv("MAIL_FROM_NAME"))
	endpoint := strings.TrimSpace(os.Getenv("BREVO_API_URL"))

	if strings.HasPrefix(apiKey, "xsmtpsib-") {
		log.Println("[MAILER WARN] BREVO_API_KEY looks like an SMTP key (xsmtpsib-); Brevo HTTP API requires a v3 API key (xkeysib-)")
	}
	if apiKey != "" && fromEmail != "" {
		log.Printf("[MAILER] Brevo transactional mailer configured (sender: %s)", fromEmail)
		return NewBrevoMailer(apiKey, fromEmail, fromName, endpoint)
	}
	if apiKey == "" && fromEmail != "" {
		log.Println("[MAILER WARN] MAIL_FROM_EMAIL is set but BREVO_API_KEY is missing")
	} else if apiKey != "" && fromEmail == "" {
		log.Println("[MAILER WARN] BREVO_API_KEY is set but MAIL_FROM_EMAIL is missing")
	}
	return &NoopMailer{}
}
