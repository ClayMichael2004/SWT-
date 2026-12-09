package notification

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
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

// BatchDispatcher is an optional interface for dispatchers that can send multiple messages per HTTP round-trip.
type BatchDispatcher interface {
	DispatchBatch(ctx context.Context, msgs []NotificationMessage) error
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
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
	}()

	if resp.StatusCode >= 400 {
		return fmt.Errorf("notification webhook returned status %d", resp.StatusCode)
	}

	return nil
}

// ExpoPushDispatcher delivers push notifications via Expo Push HTTP API to registered mobile devices.
type ExpoPushDispatcher struct {
	Endpoint    string
	AccessToken string
	HTTPClient  *http.Client
}

func NewExpoPushDispatcher(endpoint, accessToken string) *ExpoPushDispatcher {
	ep := strings.TrimSpace(endpoint)
	if ep == "" {
		ep = "https://exp.host/--/api/v2/push/send"
	}
	return &ExpoPushDispatcher{
		Endpoint:    ep,
		AccessToken: strings.TrimSpace(accessToken),
		HTTPClient:  &http.Client{Timeout: 10 * time.Second},
	}
}

func (d *ExpoPushDispatcher) Dispatch(ctx context.Context, msg NotificationMessage) error {
	recipient := strings.TrimSpace(msg.Recipient)
	if !strings.HasPrefix(recipient, "ExponentPushToken[") && !strings.HasPrefix(recipient, "ExpoPushToken[") {
		return nil
	}

	expoPayload := map[string]interface{}{
		"to":        recipient,
		"title":     msg.Title,
		"body":      msg.Body,
		"data":      msg.Data,
		"sound":     "default",
		"priority":  "high",
		"channelId": "swt_reminders_v2",
	}

	payload, err := json.Marshal(expoPayload)
	if err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, d.Endpoint, bytes.NewBuffer(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	if d.AccessToken != "" {
		req.Header.Set("Authorization", "Bearer "+d.AccessToken)
	}

	resp, err := d.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
	}()

	if resp.StatusCode >= 400 {
		return fmt.Errorf("expo push api returned status %d", resp.StatusCode)
	}

	var parsed struct {
		Data struct {
			Status  string `json:"status"`
			Message string `json:"message"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err == nil && parsed.Data.Status == "error" {
		return fmt.Errorf("expo push delivery error: %s", parsed.Data.Message)
	}

	return nil
}

// DispatchBatch sends up to 100 Expo push notifications per HTTP request.
func (d *ExpoPushDispatcher) DispatchBatch(ctx context.Context, msgs []NotificationMessage) error {
	if len(msgs) == 0 {
		return nil
	}
	var payloads []map[string]interface{}
	for _, msg := range msgs {
		recipient := strings.TrimSpace(msg.Recipient)
		if !strings.HasPrefix(recipient, "ExponentPushToken[") && !strings.HasPrefix(recipient, "ExpoPushToken[") {
			continue
		}
		payloads = append(payloads, map[string]interface{}{
			"to":        recipient,
			"title":     msg.Title,
			"body":      msg.Body,
			"data":      msg.Data,
			"sound":     "default",
			"priority":  "high",
			"channelId": "swt_reminders_v2",
		})
	}
	if len(payloads) == 0 {
		return nil
	}

	const maxBatch = 100
	var errs []error
	for start := 0; start < len(payloads); start += maxBatch {
		end := start + maxBatch
		if end > len(payloads) {
			end = len(payloads)
		}
		bodyBytes, err := json.Marshal(payloads[start:end])
		if err != nil {
			errs = append(errs, err)
			continue
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, d.Endpoint, bytes.NewBuffer(bodyBytes))
		if err != nil {
			errs = append(errs, err)
			continue
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "application/json")
		if d.AccessToken != "" {
			req.Header.Set("Authorization", "Bearer "+d.AccessToken)
		}
		resp, err := d.HTTPClient.Do(req)
		if err != nil {
			errs = append(errs, err)
			continue
		}
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
		if resp.StatusCode >= 400 {
			errs = append(errs, fmt.Errorf("expo push batch returned status %d", resp.StatusCode))
		}
	}
	return errors.Join(errs...)
}

// MultiDispatcher broadcasts to multiple dispatchers and aggregates any delivery errors.
type MultiDispatcher struct {
	dispatchers []Dispatcher
}

func NewMultiDispatcher(dispatchers ...Dispatcher) *MultiDispatcher {
	return &MultiDispatcher{dispatchers: dispatchers}
}

func (m *MultiDispatcher) Dispatch(ctx context.Context, msg NotificationMessage) error {
	var errs []error
	for _, d := range m.dispatchers {
		if d == nil {
			continue
		}
		if err := d.Dispatch(ctx, msg); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

func (m *MultiDispatcher) DispatchBatch(ctx context.Context, msgs []NotificationMessage) error {
	var errs []error
	for _, d := range m.dispatchers {
		if d == nil {
			continue
		}
		if batcher, ok := d.(BatchDispatcher); ok {
			if err := batcher.DispatchBatch(ctx, msgs); err != nil {
				errs = append(errs, err)
			}
			continue
		}
		for _, msg := range msgs {
			if err := d.Dispatch(ctx, msg); err != nil {
				errs = append(errs, err)
			}
		}
	}
	return errors.Join(errs...)
}
