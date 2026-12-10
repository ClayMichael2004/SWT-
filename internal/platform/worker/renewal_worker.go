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
	"github.com/jackc/pgx/v5/pgtype"
)

type RenewalWorker struct {
	repo              postgres.Querier
	dispatcher        notification.Dispatcher
	interval          time.Duration
	warrantyLookahead int32
	stopChan          chan struct{}
	stopOnce          sync.Once
	wg                sync.WaitGroup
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
	}
}

// Start runs the periodic background lookahead worker asynchronously without blocking server startup.
func (w *RenewalWorker) Start(ctx context.Context) {
	log.Printf("[WORKER] RenewalWorker started with interval: %v, warranty lookahead: %d days",
		w.interval, w.warrantyLookahead)

	ticker := time.NewTicker(w.interval)
	w.wg.Add(1)
	go func() {
		defer w.wg.Done()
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

// Stop signals the background worker to exit safely and waits for any active pass (idempotent).
func (w *RenewalWorker) Stop() {
	w.stopOnce.Do(func() {
		close(w.stopChan)
	})
	w.wg.Wait()
}

// RunOnce performs a single pass over upcoming subscriptions and expiring warranties
func (w *RenewalWorker) RunOnce(ctx context.Context) (int, int, error) {
	if err := w.repo.PruneDispatchedNotifications(ctx); err != nil {
		log.Printf("[WORKER WARN] Failed to prune dispatched notifications: %v", err)
	}
	if err := w.repo.PruneExpiredRefreshTokens(ctx); err != nil {
		log.Printf("[WORKER WARN] Failed to prune expired refresh tokens: %v", err)
	}
	if err := w.repo.PruneExpiredPasswordResetOTPs(ctx); err != nil {
		log.Printf("[WORKER WARN] Failed to prune expired password reset OTPs: %v", err)
	}

	tokenCache := make(map[string][]string)

	subsProcessed, err := w.checkSubscriptionRenewals(ctx, tokenCache)
	if err != nil {
		log.Printf("[WORKER ERROR] Subscription renewal check failed: %v", err)
	}

	warrantiesProcessed, errW := w.checkExpiringWarranties(ctx, tokenCache)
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
	return false, err
}

func (w *RenewalWorker) releaseDispatchKey(ctx context.Context, dedupKey string) {
	_ = w.repo.ReleaseNotificationDispatch(ctx, dedupKey)
}

func (w *RenewalWorker) getUserPushTokensCached(ctx context.Context, cache map[string][]string, userID pgtype.UUID) []string {
	uid := domain.PgtypeToUUID(userID).String()
	if tokens, ok := cache[uid]; ok {
		return tokens
	}
	tokens, err := w.repo.ListUserPushTokens(ctx, userID)
	if err != nil {
		return nil
	}
	cache[uid] = tokens
	return tokens
}

func (w *RenewalWorker) dispatchAll(ctx context.Context, msgs []notification.NotificationMessage) error {
	if len(msgs) == 0 {
		return nil
	}
	if batcher, ok := w.dispatcher.(notification.BatchDispatcher); ok {
		return batcher.DispatchBatch(ctx, msgs)
	}
	var dispatchErr error
	for _, m := range msgs {
		if err := w.dispatcher.Dispatch(ctx, m); err != nil && dispatchErr == nil {
			dispatchErr = err
		}
	}
	return dispatchErr
}

func warrantyMilestoneBucket(expiry time.Time, now time.Time) string {
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	expDay := time.Date(expiry.Year(), expiry.Month(), expiry.Day(), 0, 0, 0, 0, time.UTC)
	days := int(expDay.Sub(today).Hours() / 24)
	switch {
	case days <= 0:
		return "0d"
	case days <= 1:
		return "1d"
	case days <= 7:
		return "7d"
	default:
		return "30d"
	}
}

func (w *RenewalWorker) checkSubscriptionRenewals(ctx context.Context, tokenCache map[string][]string) (int, error) {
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

		claimed, cErr := w.claimDispatchKey(ctx, dedupKey)
		if cErr != nil {
			log.Printf("[WORKER WARN] Skipping renewal %s due to claim error: %v", dedupKey, cErr)
			continue
		}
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

		msgs := []notification.NotificationMessage{
			{
				Recipient: r.UserEmail,
				Type:      notification.TypeSubscriptionRenewal,
				Title:     title,
				Body:      body,
				Data:      msgData,
			},
		}
		for _, pushToken := range w.getUserPushTokensCached(ctx, tokenCache, r.UserID) {
			msgs = append(msgs, notification.NotificationMessage{
				Recipient: pushToken,
				Type:      notification.TypeSubscriptionRenewal,
				Title:     title,
				Body:      body,
				Data:      msgData,
			})
		}

		if dispatchErr := w.dispatchAll(ctx, msgs); dispatchErr != nil {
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

func (w *RenewalWorker) checkExpiringWarranties(ctx context.Context, tokenCache map[string][]string) (int, error) {
	expiring, err := w.repo.GetExpiringWarrantiesWithUser(ctx, w.warrantyLookahead)
	if err != nil {
		return 0, err
	}

	now := time.Now().UTC()
	count := 0
	for _, ew := range expiring {
		expiryStr := ew.ExpiryDate.Time.Format("2006-01-02")
		brandStr := domain.PgtypeToText(ew.Brand)
		warUUID := domain.PgtypeToUUID(ew.WarrantyID).String()
		bucket := warrantyMilestoneBucket(ew.ExpiryDate.Time, now)
		dedupKey := fmt.Sprintf("war:%s:%s:%s", warUUID, expiryStr, bucket)

		claimed, cErr := w.claimDispatchKey(ctx, dedupKey)
		if cErr != nil {
			log.Printf("[WORKER WARN] Skipping warranty %s due to claim error: %v", dedupKey, cErr)
			continue
		}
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

		msgs := []notification.NotificationMessage{
			{
				Recipient: ew.UserEmail,
				Type:      notification.TypeWarrantyExpiry,
				Title:     title,
				Body:      body,
				Data:      msgData,
			},
		}
		for _, pushToken := range w.getUserPushTokensCached(ctx, tokenCache, ew.UserID) {
			msgs = append(msgs, notification.NotificationMessage{
				Recipient: pushToken,
				Type:      notification.TypeWarrantyExpiry,
				Title:     title,
				Body:      body,
				Data:      msgData,
			})
		}

		if dispatchErr := w.dispatchAll(ctx, msgs); dispatchErr != nil {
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
