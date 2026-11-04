package worker_test

import (
	"context"
	"testing"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/platform/notification"
	"swt-backend/internal/platform/worker"
	"swt-backend/internal/repository/postgres"

	"github.com/google/uuid"
)

type mockQuerierForWorker struct {
	postgres.Querier
	renewals []postgres.GetUpcomingRenewalsWithUserRow
	warranties []postgres.GetExpiringWarrantiesWithUserRow
}

func (m *mockQuerierForWorker) GetUpcomingRenewalsWithUser(ctx context.Context) ([]postgres.GetUpcomingRenewalsWithUserRow, error) {
	return m.renewals, nil
}

func (m *mockQuerierForWorker) GetExpiringWarrantiesWithUser(ctx context.Context, daysAhead int32) ([]postgres.GetExpiringWarrantiesWithUserRow, error) {
	return m.warranties, nil
}

type mockCollectorDispatcher struct {
	messages []notification.NotificationMessage
}

func (m *mockCollectorDispatcher) Dispatch(ctx context.Context, msg notification.NotificationMessage) error {
	m.messages = append(m.messages, msg)
	return nil
}

func TestRenewalWorker_RunOnce(t *testing.T) {
	subID := uuid.New()
	subUserID := uuid.New()
	wID := uuid.New()
	wUserID := uuid.New()

	mockRepo := &mockQuerierForWorker{
		renewals: []postgres.GetUpcomingRenewalsWithUserRow{
			{
				SubscriptionID:     domain.UUIDToPgtype(subID),
				UserID:             domain.UUIDToPgtype(subUserID),
				UserEmail:          "subscriber@example.com",
				SubscriptionName:   "Spotify Family",
				Amount:             domain.Float64ToNumeric(15.99),
				Currency:           "USD",
				BillingCycle:       "monthly",
				NextBillingDate:    domain.DateToPgtype(time.Now().AddDate(0, 0, 2)),
				ReminderDaysBefore: 3,
			},
		},
		warranties: []postgres.GetExpiringWarrantiesWithUserRow{
			{
				WarrantyID:   domain.UUIDToPgtype(wID),
				UserID:       domain.UUIDToPgtype(wUserID),
				UserEmail:    "owner@example.com",
				ItemName:     "Sony Headphones",
				Brand:        domain.TextToPgtype("Sony"),
				ExpiryDate:   domain.DateToPgtype(time.Now().AddDate(0, 0, 10)),
			},
		},
	}

	collector := &mockCollectorDispatcher{}
	w := worker.NewRenewalWorker(mockRepo, collector, 24*time.Hour, 30)

	subsCount, warrantiesCount, err := w.RunOnce(context.Background())
	if err != nil {
		t.Fatalf("RunOnce failed: %v", err)
	}

	if subsCount != 1 {
		t.Errorf("expected 1 subscription processed, got %d", subsCount)
	}
	if warrantiesCount != 1 {
		t.Errorf("expected 1 warranty processed, got %d", warrantiesCount)
	}

	if len(collector.messages) != 2 {
		t.Fatalf("expected 2 dispatched messages, got %d", len(collector.messages))
	}

	// Verify subscription reminder
	subMsg := collector.messages[0]
	if subMsg.Recipient != "subscriber@example.com" || subMsg.Type != notification.TypeSubscriptionRenewal {
		t.Errorf("sub message mismatch: %+v", subMsg)
	}

	// Verify warranty reminder
	wMsg := collector.messages[1]
	if wMsg.Recipient != "owner@example.com" || wMsg.Type != notification.TypeWarrantyExpiry {
		t.Errorf("warranty message mismatch: %+v", wMsg)
	}
}
