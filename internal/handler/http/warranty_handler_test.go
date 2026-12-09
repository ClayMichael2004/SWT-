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
	"swt-backend/internal/platform/storage"
	"swt-backend/internal/repository/postgres"
	"swt-backend/internal/service"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func setupWarrantyTestRouter(mockRepo postgres.Querier, mockStorage storage.StorageProvider, sec *security.SecurityManager) *gin.Engine {
	warrantyService := service.NewWarrantyService(mockRepo, mockStorage)
	handler := httpHandler.NewWarrantyHandler(warrantyService)

	router := gin.New()
	v1 := router.Group("/api/v1")
	v1.Use(middleware.AuthMiddleware(sec))
	handler.RegisterRoutes(v1)
	return router
}

func TestWarrantyHandler(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	testUID := uuid.New()
	token, _ := sec.GenerateAccessToken(testUID)
	wID := uuid.New()
	mockStorage := storage.NewMockStorageProvider("https://storage.local", "vault")

	mockRepo := &mockQuerierForHandler{
		createWarranty: func(ctx context.Context, arg postgres.CreateWarrantyParams) (postgres.Warranty, error) {
			return postgres.Warranty{
				ID:           domain.UUIDToPgtype(wID),
				UserID:       arg.UserID,
				ItemName:     arg.ItemName,
				Brand:        arg.Brand,
				PurchaseDate: arg.PurchaseDate,
				ExpiryDate:   arg.ExpiryDate,
			}, nil
		},
		getWarrantyByID: func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
			if arg.ID.Bytes == wID {
				return postgres.Warranty{
					ID:           arg.ID,
					UserID:       arg.UserID,
					ItemName:     "Sony WH-1000XM5",
					PurchaseDate: domain.DateToPgtype(time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)),
					ExpiryDate:   domain.DateToPgtype(time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)),
				}, nil
			}
			return postgres.Warranty{}, pgx.ErrNoRows
		},
		listWarrantiesByUser: func(ctx context.Context, userID pgtype.UUID) ([]postgres.Warranty, error) {
			return []postgres.Warranty{
				{
					ID:       domain.UUIDToPgtype(wID),
					UserID:   userID,
					ItemName: "Sony WH-1000XM5",
				},
			}, nil
		},
		updateWarranty: func(ctx context.Context, arg postgres.UpdateWarrantyParams) (postgres.Warranty, error) {
			if arg.ID.Bytes == wID {
				return postgres.Warranty{
					ID:       arg.ID,
					UserID:   arg.UserID,
					ItemName: arg.ItemName.String,
				}, nil
			}
			return postgres.Warranty{}, pgx.ErrNoRows
		},
		deleteWarrantyReturning: func(ctx context.Context, arg postgres.DeleteWarrantyReturningParams) (pgtype.Text, error) {
			if arg.ID.Bytes == wID {
				return pgtype.Text{}, nil
			}
			return pgtype.Text{}, pgx.ErrNoRows
		},
	}

	router := setupWarrantyTestRouter(mockRepo, mockStorage, sec)

	t.Run("POST /api/v1/warranties creates warranty", func(t *testing.T) {
		body, _ := json.Marshal(map[string]interface{}{
			"item_name":     "Sony WH-1000XM5",
			"brand":         "Sony",
			"purchase_date": "2025-01-01T00:00:00Z",
			"expiry_date":   "2027-01-01T00:00:00Z",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/warranties", bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusCreated {
			t.Errorf("expected 201 Created, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("GET /api/v1/warranties lists warranties", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/api/v1/warranties", nil)
		req.Header.Set("Authorization", "Bearer "+token)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d", w.Code)
		}
	})

	t.Run("POST /api/v1/warranties/presigned-upload generates upload URL", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{
			"filename":     "receipt.pdf",
			"content_type": "application/pdf",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/warranties/presigned-upload", bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("GET /api/v1/warranties/:id returns warranty", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/api/v1/warranties/"+wID.String(), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d", w.Code)
		}
	})

	t.Run("PATCH /api/v1/warranties/:id updates warranty", func(t *testing.T) {
		body, _ := json.Marshal(map[string]interface{}{
			"item_name": "Sony WH-1000XM5 (Black)",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPatch, "/api/v1/warranties/"+wID.String(), bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("DELETE /api/v1/warranties/:id removes warranty", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodDelete, "/api/v1/warranties/"+wID.String(), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected 200 OK, got %d", w.Code)
		}
	})
}
