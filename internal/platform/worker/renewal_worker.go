package worker

import (
	"context"
	"fmt"
	"log"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/platform/notification"
	"swt-backend/internal/repository/postgres"
)

type RenewalWorker struct {
	repo                postgres.Querier
	dispatcher          notification.Dispatcher
	interval            time.Duration
	warrantyLookahead   int32
	stopChan            chan struct{}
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

// Start runs the periodic background lookahead worker
func (w *RenewalWorker) Start(ctx context.Context) {
	log.Printf("[WORKER] RenewalWorker started with interval: %v, warranty lookahead: %d days",
		w.interval, w.warrantyLookahead)

	// Execute initial check immediately
	w.RunOnce(ctx)

	ticker := time.NewTicker(w.interval)
	go func() {
		defer ticker.Stop()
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

func (w *RenewalWorker) Stop() {
	close(w.stopChan)
}

// RunOnce performs a single pass over upcoming subscriptions and expiring warranties
func (w *RenewalWorker) RunOnce(ctx context.Context) (int, int, error) {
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

func (w *RenewalWorker) checkSubscriptionRenewals(ctx context.Context) (int, error) {
	renewals, err := w.repo.GetUpcomingRenewalsWithUser(ctx)
	if err != nil {
		return 0, err
	}

	count := 0
	for _, r := range renewals {
		amount := domain.NumericToFloat64(r.Amount)
		dueDate := r.NextBillingDate.Time.Format("2006-01-02")

		msg := notification.NotificationMessage{
			Recipient: r.UserEmail,
			Type:      notification.TypeSubscriptionRenewal,
			Title:     fmt.Sprintf("Upcoming Renewal: %s", r.SubscriptionName),
			Body: fmt.Sprintf("Your %s subscription of %.2f %s is scheduled for renewal on %s.",
				r.SubscriptionName, amount, r.Currency, dueDate),
			Data: map[string]interface{}{
				"subscription_id": domain.PgtypeToUUID(r.SubscriptionID).String(),
				"amount":          amount,
				"currency":        r.Currency,
				"billing_cycle":   r.BillingCycle,
				"next_billing":    dueDate,
			},
		}

		if err := w.dispatcher.Dispatch(ctx, msg); err == nil {
			count++
		}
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
		itemDesc := ew.ItemName
		if brandStr != "" {
			itemDesc = fmt.Sprintf("%s (%s)", ew.ItemName, brandStr)
		}

		msg := notification.NotificationMessage{
			Recipient: ew.UserEmail,
			Type:      notification.TypeWarrantyExpiry,
			Title:     fmt.Sprintf("Warranty Expiring Soon: %s", ew.ItemName),
			Body: fmt.Sprintf("Your warranty for %s expires on %s. Ensure your receipts are archived.",
				itemDesc, expiryStr),
			Data: map[string]interface{}{
				"warranty_id": domain.PgtypeToUUID(ew.WarrantyID).String(),
				"item_name":   ew.ItemName,
				"expiry_date": expiryStr,
			},
		}

		if err := w.dispatcher.Dispatch(ctx, msg); err == nil {
			count++
		}
	}

	if count > 0 {
		log.Printf("[WORKER] Dispatched %d upcoming warranty expiration reminders", count)
	}
	return count, nil
}
