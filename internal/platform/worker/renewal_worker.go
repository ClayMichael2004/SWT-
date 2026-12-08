package worker

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/platform/notification"
	"swt-backend/internal/repository/postgres"

	"github.com/jackc/pgx/v5"
)

type RenewalWorker struct {
	repo              postgres.Querier
	dispatcher        notification.Dispatcher
	interval          time.Duration
	warrantyLookahead int32
	stopChan          chan struct{}
	stopOnce          sync.Once
	dispatchedHistory map[string]time.Time
	historyMu         sync.Mutex
}

func NewRenewalWorker(
	repo postgres.Querier,
	dispatcher notification.Dispatcher,
	interval time.Duration,
	warrantyLookaheadDays int32,
) *RenewalWorker {
	if interval <= 0 {
		interval = 24 * time.Hour
	}
	if warrantyLookaheadDays <= 0 {
		warrantyLookaheadDays = 30
	}
	if dispatcher == nil {
		dispatcher = notification.NewLoggerDispatcher()
	}

	return &RenewalWorker{
		repo:              repo,
		dispatcher:        dispatcher,
		interval:          interval,
		warrantyLookahead: warrantyLookaheadDays,
		stopChan:          make(chan struct{}),
		dispatchedHistory: make(map[string]time.Time),
	}
}

// Start runs the periodic background lookahead worker asynchronously without blocking server startup.
func (w *RenewalWorker) Start(ctx context.Context) {
	log.Printf("[WORKER] RenewalWorker started with interval: %v, warranty lookahead: %d days",
		w.interval, w.warrantyLookahead)

	ticker := time.NewTicker(w.interval)
	go func() {
		defer ticker.Stop()
		// Execute initial check asynchronously so HTTP server & /healthz are ready immediately
		w.RunOnce(ctx)

		for {
			select {
			case <-ticker.C:
				w.RunOnce(ctx)
			case <-w.stopChan:
				log.Println("[WORKER] RenewalWorker stopped gracefully")
				return
			case <-ctx.Done():
				log.Println("[WORKER] Context cancelled, shutting down RenewalWorker")
				return
			}
		}
	}()
}

// Stop signals the background worker to exit safely (idempotent).
func (w *RenewalWorker) Stop() {
	w.stopOnce.Do(func() {
		close(w.stopChan)
	})
}

// RunOnce performs a single pass over upcoming subscriptions and expiring warranties
func (w *RenewalWorker) RunOnce(ctx context.Context) (int, int, error) {
	if err := w.repo.PruneDispatchedNotifications(ctx); err != nil {
		log.Printf("[WORKER WARN] Failed to prune dispatched notifications: %v", err)
	}

	subsProcessed, err := w.checkSubscriptionRenewals(ctx)
	if err != nil {
		log.Printf("[WORKER ERROR] Subscription renewal check failed: %v", err)
	}

	warrantiesProcessed, errW := w.checkExpiringWarranties(ctx)
	if errW != nil {
		log.Printf("[WORKER ERROR] Warranty expiration check failed: %v", errW)
	}

	if err != nil {
		return subsProcessed, warrantiesProcessed, err
	}
	return subsProcessed, warrantiesProcessed, errW
}

func (w *RenewalWorker) claimDispatchKey(ctx context.Context, dedupKey string) (bool, error) {
	_, err := w.repo.ClaimNotificationDispatch(ctx, dedupKey)
	if err == nil {
		return true, nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	// Fallback to local in-memory dedup if DB claim fails unexpectedly
	w.historyMu.Lock()
	defer w.historyMu.Unlock()
	lastSent, alreadySent := w.dispatchedHistory[dedupKey]
	if alreadySent && time.Since(lastSent) < 24*time.Hour {
		return false, nil
	}
	w.dispatchedHistory[dedupKey] = time.Now()
	return true, err
}

func (w *RenewalWorker) releaseDispatchKey(ctx context.Context, dedupKey string) {
	_ = w.repo.ReleaseNotificationDispatch(ctx, dedupKey)
	w.historyMu.Lock()
	delete(w.dispatchedHistory, dedupKey)
	w.historyMu.Unlock()
}

func (w *RenewalWorker) checkSubscriptionRenewals(ctx context.Context) (int, error) {
	renewals, err := w.repo.GetUpcomingRenewalsWithUser(ctx)
	if err != nil {
		return 0, err
	}

	count := 0
	for _, r := range renewals {
		amount := domain.NumericToFloat64(r.Amount)
		dueDate := r.NextBillingDate.Time.Format("2006-01-02")
		subUUID := domain.PgtypeToUUID(r.SubscriptionID).String()
		dedupKey := fmt.Sprintf("sub:%s:%s", subUUID, dueDate)

		claimed, _ := w.claimDispatchKey(ctx, dedupKey)
		if !claimed {
			continue
		}

		msgData := map[string]interface{}{
			"subscription_id": subUUID,
			"amount":          amount,
			"currency":        r.Currency,
			"billing_cycle":   r.BillingCycle,
			"next_billing":    dueDate,
		}
		title := fmt.Sprintf("Upcoming Renewal: %s", r.SubscriptionName)
		body := fmt.Sprintf("Your %s subscription of %.2f %s is scheduled for renewal on %s.",
			r.SubscriptionName, amount, r.Currency, dueDate)

		msg := notification.NotificationMessage{
			Recipient: r.UserEmail,
			Type:      notification.TypeSubscriptionRenewal,
			Title:     title,
			Body:      body,
			Data:      msgData,
		}

		dispatchErr := w.dispatcher.Dispatch(ctx, msg)
		if tokens, tErr := w.repo.ListUserPushTokens(ctx, r.UserID); tErr == nil {
			for _, pushToken := range tokens {
				pushMsg := notification.NotificationMessage{
					Recipient: pushToken,
					Type:      notification.TypeSubscriptionRenewal,
					Title:     title,
					Body:      body,
					Data:      msgData,
				}
				if pErr := w.dispatcher.Dispatch(ctx, pushMsg); pErr != nil && dispatchErr == nil {
					dispatchErr = pErr
				}
			}
		}

		if dispatchErr != nil {
			w.releaseDispatchKey(ctx, dedupKey)
			continue
		}
		count++
	}

	if count > 0 {
		log.Printf("[WORKER] Dispatched %d upcoming subscription renewal reminders", count)
	}
	return count, nil
}

func (w *RenewalWorker) checkExpiringWarranties(ctx context.Context) (int, error) {
	expiring, err := w.repo.GetExpiringWarrantiesWithUser(ctx, w.warrantyLookahead)
	if err != nil {
		return 0, err
	}

	count := 0
	for _, ew := range expiring {
		expiryStr := ew.ExpiryDate.Time.Format("2006-01-02")
		brandStr := domain.PgtypeToText(ew.Brand)
		warUUID := domain.PgtypeToUUID(ew.WarrantyID).String()
		dedupKey := fmt.Sprintf("war:%s:%s", warUUID, expiryStr)

		claimed, _ := w.claimDispatchKey(ctx, dedupKey)
		if !claimed {
			continue
		}

		itemDesc := ew.ItemName
		if brandStr != "" {
			itemDesc = fmt.Sprintf("%s (%s)", ew.ItemName, brandStr)
		}

		msgData := map[string]interface{}{
			"warranty_id": warUUID,
			"item_name":   ew.ItemName,
			"expiry_date": expiryStr,
		}
		title := fmt.Sprintf("Warranty Expiring Soon: %s", ew.ItemName)
		body := fmt.Sprintf("Your warranty for %s expires on %s. Ensure your receipts are archived.",
			itemDesc, expiryStr)

		msg := notification.NotificationMessage{
			Recipient: ew.UserEmail,
			Type:      notification.TypeWarrantyExpiry,
			Title:     title,
			Body:      body,
			Data:      msgData,
		}

		dispatchErr := w.dispatcher.Dispatch(ctx, msg)
		if tokens, tErr := w.repo.ListUserPushTokens(ctx, ew.UserID); tErr == nil {
			for _, pushToken := range tokens {
				pushMsg := notification.NotificationMessage{
					Recipient: pushToken,
					Type:      notification.TypeWarrantyExpiry,
					Title:     title,
					Body:      body,
					Data:      msgData,
				}
				if pErr := w.dispatcher.Dispatch(ctx, pushMsg); pErr != nil && dispatchErr == nil {
					dispatchErr = pErr
				}
			}
		}

		if dispatchErr != nil {
			w.releaseDispatchKey(ctx, dedupKey)
			continue
		}
		count++
	}

	if count > 0 {
		log.Printf("[WORKER] Dispatched %d upcoming warranty expiration reminders", count)
	}
	return count, nil
}
