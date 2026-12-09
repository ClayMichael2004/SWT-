package http_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"swt-backend/internal/domain"
	httpHandler "swt-backend/internal/handler/http"
	"swt-backend/internal/handler/http/middleware"
	"swt-backend/internal/platform/security"
	"swt-backend/internal/repository/postgres"
	"swt-backend/internal/service"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func setupSubTestRouter(mockRepo postgres.Querier, sec *security.SecurityManager) *gin.Engine {
	subService := service.NewSubscriptionService(mockRepo)
	handler := httpHandler.NewSubscriptionHandler(subService)

	router := gin.New()
	v1 := router.Group("/api/v1")
	v1.Use(middleware.AuthMiddleware(sec))
	handler.RegisterRoutes(v1)
	return router
}

func TestSubscriptionHandler(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	testUID := uuid.New()
	token, _ := sec.GenerateAccessToken(testUID)
	subID := uuid.New()

	mockRepo := &mockQuerierForHandler{
		createSubscription: func(ctx context.Context, arg postgres.CreateSubscriptionParams) (postgres.Subscription, error) {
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
			}, nil
		},
		getSubscriptionByID: func(ctx context.Context, arg postgres.GetSubscriptionByIDParams) (postgres.Subscription, error) {
			if arg.ID.Bytes == subID {
				return postgres.Subscription{
					ID:           arg.ID,
					UserID:       arg.UserID,
					Name:         "Netflix",
					Amount:       domain.Float64ToNumeric(15.99),
					BillingCycle: "monthly",
				}, nil
			}
			return postgres.Subscription{}, pgx.ErrNoRows
		},
		listSubscriptionsByUser: func(ctx context.Context, userID pgtype.UUID) ([]postgres.Subscription, error) {
			return []postgres.Subscription{
				{
					ID:           domain.UUIDToPgtype(subID),
					UserID:       userID,
					Name:         "Netflix",
					Amount:       domain.Float64ToNumeric(15.99),
					BillingCycle: "monthly",
					IsActive:     true,
				},
			}, nil
		},
		getSubscriptionSummaryByUser: func(ctx context.Context, userID pgtype.UUID) ([]postgres.GetSubscriptionSummaryByUserRow, error) {
			return []postgres.GetSubscriptionSummaryByUserRow{
				{
					Currency:    "USD",
					TotalCount:  1,
					ActiveCount: 1,
					MonthlyBurn: 15.99,
				},
			}, nil
		},
		updateSubscription: func(ctx context.Context, arg postgres.UpdateSubscriptionParams) (postgres.Subscription, error) {
			if arg.ID.Bytes == subID {
				return postgres.Subscription{
					ID:           arg.ID,
					UserID:       arg.UserID,
					Name:         arg.Name.String,
					Amount:       domain.Float64ToNumeric(19.99),
					BillingCycle: "monthly",
				}, nil
			}
			return postgres.Subscription{}, pgx.ErrNoRows
		},
		deleteSubscription: func(ctx context.Context, arg postgres.DeleteSubscriptionParams) (int64, error) {
			if arg.ID.Bytes == subID {
				return 1, nil
			}
			return 0, nil
		},
	}

	router := setupSubTestRouter(mockRepo, sec)

	t.Run("unauthenticated request returns 401", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/api/v1/subscriptions", nil)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusUnauthorized {
			t.Errorf("expected 401 Unauthorized, got %d", w.Code)
		}
	})

	t.Run("POST /api/v1/subscriptions creates subscription", func(t *testing.T) {
		body, _ := json.Marshal(map[string]interface{}{
			"name":          "Netflix",
			"category":      "Streaming",
			"amount":        15.99,
			"billing_cycle": "monthly",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/subscriptions", bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusCreated {
			t.Errorf("expected 201 Created, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("GET /api/v1/subscriptions lists user subscriptions", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/api/v1/subscriptions", nil)
		req.Header.Set("Authorization", "Bearer "+token)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d", w.Code)
		}
	})

	t.Run("GET /api/v1/subscriptions/summary returns burn rate summary", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/api/v1/subscriptions/summary", nil)
		req.Header.Set("Authorization", "Bearer "+token)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d", w.Code)
		}
	})

	t.Run("GET /api/v1/subscriptions/:id returns subscription", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/api/v1/subscriptions/"+subID.String(), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d", w.Code)
		}
	})

	t.Run("GET /api/v1/subscriptions/:id with non-existent ID returns 404", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/api/v1/subscriptions/"+uuid.New().String(), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusNotFound {
			t.Errorf("expected 404 Not Found, got %d", w.Code)
		}
	})

	t.Run("PATCH /api/v1/subscriptions/:id updates subscription", func(t *testing.T) {
		body, _ := json.Marshal(map[string]interface{}{
			"name": "Netflix 4K",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPatch, "/api/v1/subscriptions/"+subID.String(), bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("DELETE /api/v1/subscriptions/:id removes subscription", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodDelete, "/api/v1/subscriptions/"+subID.String(), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d", w.Code)
		}
	})
}
