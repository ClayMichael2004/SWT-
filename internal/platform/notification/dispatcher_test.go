package notification_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"swt-backend/internal/platform/notification"
)

func TestLoggerDispatcher(t *testing.T) {
	d := notification.NewLoggerDispatcher()
	msg := notification.NotificationMessage{
		Recipient: "user@example.com",
		Type:      notification.TypeSubscriptionRenewal,
		Title:     "Renewal Reminder",
		Body:      "Your Netflix subscription is renewing soon.",
	}

	if err := d.Dispatch(context.Background(), msg); err != nil {
		t.Errorf("expected no error from LoggerDispatcher, got %v", err)
	}
}

func TestWebhookDispatcher(t *testing.T) {
	var receivedMsg notification.NotificationMessage
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("expected POST method, got %s", r.Method)
		}
		if r.Header.Get("Content-Type") != "application/json" {
			t.Errorf("expected application/json content-type")
		}
		_ = json.NewDecoder(r.Body).Decode(&receivedMsg)
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	d := notification.NewWebhookDispatcher(server.URL)
	testMsg := notification.NotificationMessage{
		Recipient: "device_push_token_123",
		Type:      notification.TypeWarrantyExpiry,
		Title:     "Warranty Expiring",
		Body:      "Your laptop warranty expires next week.",
	}

	if err := d.Dispatch(context.Background(), testMsg); err != nil {
		t.Fatalf("webhook dispatch failed: %v", err)
	}

	if receivedMsg.Recipient != testMsg.Recipient || receivedMsg.Title != testMsg.Title {
		t.Errorf("received payload mismatch: got %+v, want %+v", receivedMsg, testMsg)
	}
}

func TestMultiDispatcher(t *testing.T) {
	d1 := notification.NewLoggerDispatcher()
	d2 := notification.NewLoggerDispatcher()

	multi := notification.NewMultiDispatcher(d1, d2)
	msg := notification.NotificationMessage{
		Recipient: "user@example.com",
		Type:      notification.TypeSubscriptionRenewal,
		Title:     "Test",
		Body:      "Multi test",
	}

	if err := multi.Dispatch(context.Background(), msg); err != nil {
		t.Errorf("multi dispatch failed: %v", err)
	}
}

func TestExpoPushDispatcher(t *testing.T) {
	var payload map[string]interface{}
	var authHdr string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHdr = r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&payload)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"data":{"status":"ok"}}`))
	}))
	defer server.Close()

	d := notification.NewExpoPushDispatcher(server.URL, "expo_secret_token")

	// Non-Expo recipient should be skipped gracefully
	if err := d.Dispatch(context.Background(), notification.NotificationMessage{
		Recipient: "user@example.com",
		Title:     "Email Only",
	}); err != nil {
		t.Fatalf("expected nil for non-Expo recipient, got %v", err)
	}
	if payload != nil {
		t.Errorf("expected no HTTP call for email recipient")
	}

	// Expo token triggers HTTP POST
	if err := d.Dispatch(context.Background(), notification.NotificationMessage{
		Recipient: "ExponentPushToken[abc123]",
		Type:      notification.TypeSubscriptionRenewal,
		Title:     "Spotify Renews Tomorrow",
		Body:      "Charge of 9.99 USD",
	}); err != nil {
		t.Fatalf("expo push dispatch failed: %v", err)
	}
	if authHdr != "Bearer expo_secret_token" {
		t.Errorf("expected Bearer auth header, got %q", authHdr)
	}
	if payload["to"] != "ExponentPushToken[abc123]" || payload["channelId"] != "swt_reminders_v2" {
		t.Errorf("unexpected Expo payload: %+v", payload)
	}

	// Failing child dispatcher propagates through MultiDispatcher
	failServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer failServer.Close()
	multi := notification.NewMultiDispatcher(
		notification.NewLoggerDispatcher(),
		notification.NewWebhookDispatcher(failServer.URL),
	)
	if err := multi.Dispatch(context.Background(), notification.NotificationMessage{
		Recipient: "user@example.com",
		Title:     "Failing Webhook",
	}); err == nil {
		t.Errorf("expected MultiDispatcher to surface child dispatcher error")
	}
}
