package notification

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"time"
)

type NotificationType string

const (
	TypeSubscriptionRenewal NotificationType = "subscription_renewal"
	TypeWarrantyExpiry      NotificationType = "warranty_expiry"
)

type NotificationMessage struct {
	Recipient string                 `json:"recipient"` // email or push token
	Type      NotificationType       `json:"type"`
	Title     string                 `json:"title"`
	Body      string                 `json:"body"`
	Data      map[string]interface{} `json:"data,omitempty"`
}

type Dispatcher interface {
	Dispatch(ctx context.Context, msg NotificationMessage) error
}

// LoggerDispatcher logs notification events (default in dev/staging)
type LoggerDispatcher struct{}

func NewLoggerDispatcher() *LoggerDispatcher {
	return &LoggerDispatcher{}
}

func (d *LoggerDispatcher) Dispatch(ctx context.Context, msg NotificationMessage) error {
	log.Printf("[NOTIFICATION DISPATCH] Type=%s To=%s Title=%q Body=%q",
		msg.Type, msg.Recipient, msg.Title, msg.Body)
	return nil
}

// WebhookDispatcher delivers notifications via HTTP POST (e.g. Expo Push, FCM webhook, Slack)
type WebhookDispatcher struct {
	WebhookURL string
	HTTPClient *http.Client
}

func NewWebhookDispatcher(webhookURL string) *WebhookDispatcher {
	return &WebhookDispatcher{
		WebhookURL: webhookURL,
		HTTPClient: &http.Client{Timeout: 10 * time.Second},
	}
}

func (d *WebhookDispatcher) Dispatch(ctx context.Context, msg NotificationMessage) error {
	if d.WebhookURL == "" {
		return nil
	}

	payload, err := json.Marshal(msg)
	if err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, d.WebhookURL, bytes.NewBuffer(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := d.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		return fmt.Errorf("notification webhook returned status %d", resp.StatusCode)
	}

	return nil
}

// MultiDispatcher broadcasts to multiple dispatchers
type MultiDispatcher struct {
	dispatchers []Dispatcher
}

func NewMultiDispatcher(dispatchers ...Dispatcher) *MultiDispatcher {
	return &MultiDispatcher{dispatchers: dispatchers}
}

func (m *MultiDispatcher) Dispatch(ctx context.Context, msg NotificationMessage) error {
	for _, d := range m.dispatchers {
		_ = d.Dispatch(ctx, msg)
	}
	return nil
}
