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
