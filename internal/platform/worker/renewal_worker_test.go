package worker_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/platform/notification"
	"swt-backend/internal/platform/worker"
	"swt-backend/internal/repository/postgres"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type mockQuerierForWorker struct {
	postgres.Querier
	renewals       []postgres.GetUpcomingRenewalsWithUserRow
	warranties     []postgres.GetExpiringWarrantiesWithUserRow
	pushTokens     map[string][]string
	mu             sync.Mutex
	claimedKeys    map[string]time.Time
	prunedCalls    int
	releasedKeys   []string
}

func (m *mockQuerierForWorker) GetUpcomingRenewalsWithUser(ctx context.Context) ([]postgres.GetUpcomingRenewalsWithUserRow, error) {
	return m.renewals, nil
}

func (m *mockQuerierForWorker) GetExpiringWarrantiesWithUser(ctx context.Context, daysAhead int32) ([]postgres.GetExpiringWarrantiesWithUserRow, error) {
	return m.warranties, nil
}

func (m *mockQuerierForWorker) ClaimNotificationDispatch(ctx context.Context, dedupKey string) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.claimedKeys == nil {
		m.claimedKeys = make(map[string]time.Time)
	}
	if ts, ok := m.claimedKeys[dedupKey]; ok && time.Since(ts) < 24*time.Hour {
		return "", pgx.ErrNoRows
	}
	m.claimedKeys[dedupKey] = time.Now()
	return dedupKey, nil
}

func (m *mockQuerierForWorker) ReleaseNotificationDispatch(ctx context.Context, dedupKey string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.claimedKeys, dedupKey)
	m.releasedKeys = append(m.releasedKeys, dedupKey)
	return nil
}

func (m *mockQuerierForWorker) PruneDispatchedNotifications(ctx context.Context) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.prunedCalls++
	return nil
}

func (m *mockQuerierForWorker) PruneExpiredRefreshTokens(ctx context.Context) error {
	return nil
}

func (m *mockQuerierForWorker) PruneExpiredPasswordResetOTPs(ctx context.Context) error {
	return nil
}

func (m *mockQuerierForWorker) ListUserPushTokens(ctx context.Context, userID pgtype.UUID) ([]string, error) {
	uid := domain.PgtypeToUUID(userID).String()
	return m.pushTokens[uid], nil
}

type mockCollectorDispatcher struct {
	mu       sync.Mutex
	messages []notification.NotificationMessage
}

func (m *mockCollectorDispatcher) Dispatch(ctx context.Context, msg notification.NotificationMessage) error {
	m.mu.Lock()
	defer m.mu.Unlock()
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
		pushTokens: map[string][]string{
			subUserID.String(): {"ExponentPushToken[abc123token]"},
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

	// 2 email/webhook dispatches + 1 push token dispatch = 3 messages
	if len(collector.messages) != 3 {
		t.Fatalf("expected 3 dispatched messages (2 user alerts + 1 push token), got %d", len(collector.messages))
	}

	// Second run immediately after should deduplicate via DB claim and NOT send duplicate notifications
	subs2, wars2, err2 := w.RunOnce(context.Background())
	if err2 != nil {
		t.Fatalf("second RunOnce failed: %v", err2)
	}
	if subs2 != 0 || wars2 != 0 {
		t.Errorf("expected DB deduplication to result in 0 new notifications, got subs=%d wars=%d", subs2, wars2)
	}
	if len(collector.messages) != 3 {
		t.Errorf("expected still 3 total messages after duplicate run, got %d", len(collector.messages))
	}

	// Verify double Stop() does not panic
	w.Start(context.Background())
	w.Stop()
	w.Stop()
}
