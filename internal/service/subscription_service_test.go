package service_test

import (
	"context"
	"testing"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/repository/postgres"
	"swt-backend/internal/service"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func TestSubscriptionService_Create(t *testing.T) {
	testUID := uuid.New()

	t.Run("creates subscription successfully", func(t *testing.T) {
		subID := uuid.New()
		mockRepo := &MockQuerier{
			CreateSubscriptionFunc: func(ctx context.Context, arg postgres.CreateSubscriptionParams) (postgres.Subscription, error) {
				return postgres.Subscription{
					ID:                 domain.UUIDToPgtype(subID),
					UserID:             arg.UserID,
					Name:               arg.Name,
					Category:           arg.Category,
					Amount:             arg.Amount,
					Currency:           arg.Currency,
					BillingCycle:       arg.BillingCycle,
					NextBillingDate:    arg.NextBillingDate,
					ReminderDaysBefore: arg.ReminderDaysBefore,
					IsActive:           true,
					CreatedAt:          domain.TimestamptzToPgtype(time.Now()),
					UpdatedAt:          domain.TimestamptzToPgtype(time.Now()),
				}, nil
			},
		}

		svc := service.NewSubscriptionService(mockRepo)
		sub, err := svc.CreateSubscription(context.Background(), testUID, service.CreateSubscriptionRequest{
			Name:         "Netflix Premium",
			Category:     "Entertainment",
			Amount:       19.99,
			Currency:     "USD",
			BillingCycle: "monthly",
		})
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if sub.Name != "Netflix Premium" || sub.Amount != 19.99 || sub.BillingCycle != "monthly" {
			t.Errorf("subscription fields mismatch: %+v", sub)
		}
		if sub.ReminderDaysBefore != 3 {
			t.Errorf("expected default reminder_days_before = 3, got %d", sub.ReminderDaysBefore)
		}
	})

	t.Run("rejects invalid billing cycle", func(t *testing.T) {
		svc := service.NewSubscriptionService(&MockQuerier{})
		_, err := svc.CreateSubscription(context.Background(), testUID, service.CreateSubscriptionRequest{
			Name:         "Spotify",
			Category:     "Music",
			Amount:       9.99,
			BillingCycle: "daily", // Invalid!
		})
		if err != domain.ErrInvalidBillingCycle {
			t.Errorf("expected ErrInvalidBillingCycle, got %v", err)
		}
	})

	t.Run("rejects negative or zero amount", func(t *testing.T) {
		svc := service.NewSubscriptionService(&MockQuerier{})
		_, err := svc.CreateSubscription(context.Background(), testUID, service.CreateSubscriptionRequest{
			Name:         "Spotify",
			Category:     "Music",
			Amount:       -5.00,
			BillingCycle: "monthly",
		})
		if err == nil {
			t.Errorf("expected error for negative amount, got nil")
		}
	})

	t.Run("rejects invalid currency code", func(t *testing.T) {
		svc := service.NewSubscriptionService(&MockQuerier{})
		_, err := svc.CreateSubscription(context.Background(), testUID, service.CreateSubscriptionRequest{
			Name:         "Spotify",
			Category:     "Music",
			Amount:       10.00,
			Currency:     "TOOLONG",
			BillingCycle: "monthly",
		})
		if err != domain.ErrInvalidCurrency {
			t.Errorf("expected ErrInvalidCurrency, got %v", err)
		}
	})
}

func TestSubscriptionService_GetByID(t *testing.T) {
	testUID := uuid.New()
	subID := uuid.New()

	t.Run("found subscription returned", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetSubscriptionByIDFunc: func(ctx context.Context, arg postgres.GetSubscriptionByIDParams) (postgres.Subscription, error) {
				return postgres.Subscription{
					ID:           arg.ID,
					UserID:       arg.UserID,
					Name:         "Github Copilot",
					Amount:       domain.Float64ToNumeric(10.00),
					BillingCycle: "monthly",
				}, nil
			},
		}

		svc := service.NewSubscriptionService(mockRepo)
		sub, err := svc.GetSubscriptionByID(context.Background(), testUID, subID)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if sub.ID != subID {
			t.Errorf("expected sub ID %v, got %v", subID, sub.ID)
		}
	})

	t.Run("not found returns ErrNotFound", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetSubscriptionByIDFunc: func(ctx context.Context, arg postgres.GetSubscriptionByIDParams) (postgres.Subscription, error) {
				return postgres.Subscription{}, pgx.ErrNoRows
			},
		}

		svc := service.NewSubscriptionService(mockRepo)
		_, err := svc.GetSubscriptionByID(context.Background(), testUID, subID)
		if err != domain.ErrNotFound {
			t.Errorf("expected ErrNotFound, got %v", err)
		}
	})
}

func TestSubscriptionService_Update(t *testing.T) {
	testUID := uuid.New()
	subID := uuid.New()

	t.Run("updates subscription fields", func(t *testing.T) {
		newName := "Updated Name"
		newAmount := 25.00
		mockRepo := &MockQuerier{
			UpdateSubscriptionFunc: func(ctx context.Context, arg postgres.UpdateSubscriptionParams) (postgres.Subscription, error) {
				return postgres.Subscription{
					ID:           arg.ID,
					UserID:       arg.UserID,
					Name:         arg.Name.String,
					Amount:       arg.Amount,
					BillingCycle: "monthly",
				}, nil
			},
		}

		svc := service.NewSubscriptionService(mockRepo)
		sub, err := svc.UpdateSubscription(context.Background(), testUID, subID, service.UpdateSubscriptionRequest{
			Name:   &newName,
			Amount: &newAmount,
		})
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if sub.Name != newName || sub.Amount != newAmount {
			t.Errorf("update mismatch: got %+v", sub)
		}
	})

	t.Run("update non-existent returns ErrNotFound", func(t *testing.T) {
		mockRepo := &MockQuerier{
			UpdateSubscriptionFunc: func(ctx context.Context, arg postgres.UpdateSubscriptionParams) (postgres.Subscription, error) {
				return postgres.Subscription{}, pgx.ErrNoRows
			},
		}

		svc := service.NewSubscriptionService(mockRepo)
		newName := "Ghost"
		_, err := svc.UpdateSubscription(context.Background(), testUID, subID, service.UpdateSubscriptionRequest{
			Name: &newName,
		})
		if err != domain.ErrNotFound {
			t.Errorf("expected ErrNotFound, got %v", err)
		}
	})
}

func TestSubscriptionService_Delete(t *testing.T) {
	testUID := uuid.New()
	subID := uuid.New()

	t.Run("deletes successfully", func(t *testing.T) {
		mockRepo := &MockQuerier{
			DeleteSubscriptionFunc: func(ctx context.Context, arg postgres.DeleteSubscriptionParams) (int64, error) {
				return 1, nil
			},
		}

		svc := service.NewSubscriptionService(mockRepo)
		if err := svc.DeleteSubscription(context.Background(), testUID, subID); err != nil {
			t.Errorf("unexpected delete error: %v", err)
		}
	})

	t.Run("delete non-existent returns ErrNotFound", func(t *testing.T) {
		mockRepo := &MockQuerier{
			DeleteSubscriptionFunc: func(ctx context.Context, arg postgres.DeleteSubscriptionParams) (int64, error) {
				return 0, nil // 0 rows affected
			},
		}

		svc := service.NewSubscriptionService(mockRepo)
		if err := svc.DeleteSubscription(context.Background(), testUID, subID); err != domain.ErrNotFound {
			t.Errorf("expected ErrNotFound, got %v", err)
		}
	})
}

func TestSubscriptionService_CalculateSummary(t *testing.T) {
	svc := service.NewSubscriptionService(&MockQuerier{})

	subs := []domain.Subscription{
		{Amount: 10, Currency: "USD", BillingCycle: "monthly", IsActive: true},
		{Amount: 120, Currency: "USD", BillingCycle: "yearly", IsActive: true}, // 10/month
		{Amount: 50, Currency: "USD", BillingCycle: "monthly", IsActive: false}, // inactive
		{Amount: 30, Currency: "EUR", BillingCycle: "monthly", IsActive: true},
	}

	summary := svc.CalculateSummary(subs)
	if summary.TotalCount != 4 {
		t.Errorf("total count = %d, want 4", summary.TotalCount)
	}
	if summary.ActiveCount != 3 {
		t.Errorf("active count = %d, want 3", summary.ActiveCount)
	}
	if summary.MonthlyBurnRate["USD"] != 20 {
		t.Errorf("USD burn rate = %f, want 20.0", summary.MonthlyBurnRate["USD"])
	}
	if summary.MonthlyBurnRate["EUR"] != 30 {
		t.Errorf("EUR burn rate = %f, want 30.0", summary.MonthlyBurnRate["EUR"])
	}
}
