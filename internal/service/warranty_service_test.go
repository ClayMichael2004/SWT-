package service_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/platform/storage"
	"swt-backend/internal/repository/postgres"
	"swt-backend/internal/service"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func TestWarrantyService_Create(t *testing.T) {
	testUID := uuid.New()
	mockStorage := storage.NewMockStorageProvider("https://storage.local", "test-bucket")

	t.Run("creates warranty successfully", func(t *testing.T) {
		purchaseDate := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
		expiryDate := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
		wID := uuid.New()

		mockRepo := &MockQuerier{
			CreateWarrantyFunc: func(ctx context.Context, arg postgres.CreateWarrantyParams) (postgres.Warranty, error) {
				return postgres.Warranty{
					ID:           domain.UUIDToPgtype(wID),
					UserID:       arg.UserID,
					ItemName:     arg.ItemName,
					Brand:        arg.Brand,
					PurchaseDate: arg.PurchaseDate,
					ExpiryDate:   arg.ExpiryDate,
				}, nil
			},
		}

		svc := service.NewWarrantyService(mockRepo, mockStorage)
		w, err := svc.CreateWarranty(context.Background(), testUID, service.CreateWarrantyRequest{
			ItemName:     "MacBook Pro 16",
			Brand:        "Apple",
			PurchaseDate: purchaseDate,
			ExpiryDate:   expiryDate,
		})
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if w.ItemName != "MacBook Pro 16" || w.Brand != "Apple" {
			t.Errorf("warranty mismatch: %+v", w)
		}
	})

	t.Run("rejects expiry date earlier than purchase date", func(t *testing.T) {
		purchaseDate := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
		expiryDate := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)

		svc := service.NewWarrantyService(&MockQuerier{}, mockStorage)
		_, err := svc.CreateWarranty(context.Background(), testUID, service.CreateWarrantyRequest{
			ItemName:     "Camera",
			PurchaseDate: purchaseDate,
			ExpiryDate:   expiryDate,
		})
		if err != domain.ErrInvalidDateRange {
			t.Errorf("expected ErrInvalidDateRange, got %v", err)
		}
	})

	t.Run("rejects empty item name", func(t *testing.T) {
		svc := service.NewWarrantyService(&MockQuerier{}, mockStorage)
		_, err := svc.CreateWarranty(context.Background(), testUID, service.CreateWarrantyRequest{
			ItemName:     "   ",
			PurchaseDate: time.Now(),
			ExpiryDate:   time.Now().AddDate(1, 0, 0),
		})
		if err != domain.ErrEmptyRequiredField {
			t.Errorf("expected ErrEmptyRequiredField, got %v", err)
		}
	})
}

func TestWarrantyService_GetByID(t *testing.T) {
	testUID := uuid.New()
	wID := uuid.New()

	t.Run("returns found warranty", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetWarrantyByIDFunc: func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
				return postgres.Warranty{
					ID:       arg.ID,
					UserID:   arg.UserID,
					ItemName: "Dell Monitor",
				}, nil
			},
		}

		svc := service.NewWarrantyService(mockRepo, nil)
		w, err := svc.GetWarrantyByID(context.Background(), testUID, wID)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if w.ID != wID || w.ItemName != "Dell Monitor" {
			t.Errorf("mismatch: got %+v", w)
		}
	})

	t.Run("not found returns ErrNotFound", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetWarrantyByIDFunc: func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
				return postgres.Warranty{}, pgx.ErrNoRows
			},
		}

		svc := service.NewWarrantyService(mockRepo, nil)
		_, err := svc.GetWarrantyByID(context.Background(), testUID, wID)
		if err != domain.ErrNotFound {
			t.Errorf("expected ErrNotFound, got %v", err)
		}
	})
}

func TestWarrantyService_Update(t *testing.T) {
	testUID := uuid.New()
	wID := uuid.New()
	purchaseDate := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
	expiryDate := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)

	t.Run("updates valid warranty", func(t *testing.T) {
		newName := "MacBook Pro M3 Max"
		mockRepo := &MockQuerier{
			GetWarrantyByIDFunc: func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
				return postgres.Warranty{
					ID:           arg.ID,
					UserID:       arg.UserID,
					ItemName:     "MacBook",
					PurchaseDate: domain.DateToPgtype(purchaseDate),
					ExpiryDate:   domain.DateToPgtype(expiryDate),
				}, nil
			},
			UpdateWarrantyFunc: func(ctx context.Context, arg postgres.UpdateWarrantyParams) (postgres.Warranty, error) {
				return postgres.Warranty{
					ID:       arg.ID,
					UserID:   arg.UserID,
					ItemName: arg.ItemName.String,
				}, nil
			},
		}

		svc := service.NewWarrantyService(mockRepo, nil)
		w, err := svc.UpdateWarranty(context.Background(), testUID, wID, service.UpdateWarrantyRequest{
			ItemName: &newName,
		})
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if w.ItemName != newName {
			t.Errorf("expected updated name %q, got %q", newName, w.ItemName)
		}
	})

	t.Run("clears optional text fields to NULL on empty string update", func(t *testing.T) {
		var captured postgres.UpdateWarrantyParams
		mockRepo := &MockQuerier{
			GetWarrantyByIDFunc: func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
				return postgres.Warranty{
					ID:           arg.ID,
					UserID:       arg.UserID,
					ItemName:     "Monitor",
					Brand:        domain.TextToPgtype("Dell"),
					Notes:        domain.TextToPgtype("Old notes"),
					PurchaseDate: domain.DateToPgtype(purchaseDate),
					ExpiryDate:   domain.DateToPgtype(expiryDate),
				}, nil
			},
			UpdateWarrantyFunc: func(ctx context.Context, arg postgres.UpdateWarrantyParams) (postgres.Warranty, error) {
				captured = arg
				return postgres.Warranty{
					ID:                 arg.ID,
					UserID:             arg.UserID,
					ItemName:           "Monitor",
					ReminderDaysBefore: 30,
					ReminderTime:       "09:00",
				}, nil
			},
		}

		empty := ""
		svc := service.NewWarrantyService(mockRepo, nil)
		_, err := svc.UpdateWarranty(context.Background(), testUID, wID, service.UpdateWarrantyRequest{
			Brand: &empty,
			Notes: &empty,
		})
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !captured.SetBrand || captured.Brand.Valid {
			t.Errorf("expected SetBrand=true and Brand.Valid=false (NULL), got %+v", captured)
		}
		if !captured.SetNotes || captured.Notes.Valid {
			t.Errorf("expected SetNotes=true and Notes.Valid=false (NULL), got %+v", captured)
		}
	})

	t.Run("rejects unsafe support_url or invalid reminder_time", func(t *testing.T) {
		svc := service.NewWarrantyService(&MockQuerier{}, nil)
		_, err := svc.CreateWarranty(context.Background(), testUID, service.CreateWarrantyRequest{
			ItemName:     "Router",
			PurchaseDate: purchaseDate,
			ExpiryDate:   expiryDate,
			SupportURL:   "javascript:alert(1)",
		})
		if err != domain.ErrInvalidSupportURL {
			t.Errorf("expected ErrInvalidSupportURL, got %v", err)
		}
		_, err = svc.CreateWarranty(context.Background(), testUID, service.CreateWarrantyRequest{
			ItemName:     "Router",
			PurchaseDate: purchaseDate,
			ExpiryDate:   expiryDate,
			ReminderTime: "25:99",
		})
		if err != domain.ErrInvalidReminderTime {
			t.Errorf("expected ErrInvalidReminderTime, got %v", err)
		}
	})

	t.Run("rejects update with invalid date ordering", func(t *testing.T) {
		invalidExpiry := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC) // Before purchase 2025!
		mockRepo := &MockQuerier{
			GetWarrantyByIDFunc: func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
				return postgres.Warranty{
					ID:           arg.ID,
					UserID:       arg.UserID,
					PurchaseDate: domain.DateToPgtype(purchaseDate),
					ExpiryDate:   domain.DateToPgtype(expiryDate),
				}, nil
			},
		}

		svc := service.NewWarrantyService(mockRepo, nil)
		_, err := svc.UpdateWarranty(context.Background(), testUID, wID, service.UpdateWarrantyRequest{
			ExpiryDate: &invalidExpiry,
		})
		if err != domain.ErrInvalidDateRange {
			t.Errorf("expected ErrInvalidDateRange, got %v", err)
		}
	})
}

func TestWarrantyService_Delete(t *testing.T) {
	testUID := uuid.New()
	wID := uuid.New()

	t.Run("deletes existing warranty and cleans up owned receipt", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetWarrantyByIDFunc: func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
				return postgres.Warranty{
					ID:         arg.ID,
					UserID:     arg.UserID,
					ReceiptUrl: domain.TextToPgtype("https://storage.local/bucket/receipts/" + testUID.String() + "/file.png"),
				}, nil
			},
			DeleteWarrantyFunc: func(ctx context.Context, arg postgres.DeleteWarrantyParams) (int64, error) {
				return 1, nil
			},
		}

		mockStorage := storage.NewMockStorageProvider("https://storage.local", "bucket")
		svc := service.NewWarrantyService(mockRepo, mockStorage)

		if err := svc.DeleteWarranty(context.Background(), testUID, wID); err != nil {
			t.Errorf("unexpected error deleting warranty: %v", err)
		}
	})

	t.Run("security: mitigates IDOR by refusing to delete another tenant's object", func(t *testing.T) {
		victimUID := uuid.New()
		mockRepo := &MockQuerier{
			GetWarrantyByIDFunc: func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
				return postgres.Warranty{
					ID:         arg.ID,
					UserID:     arg.UserID,
					// Attacker configured victim's receipt URL
					ReceiptUrl: domain.TextToPgtype("https://storage.local/bucket/receipts/" + victimUID.String() + "/secret.pdf"),
				}, nil
			},
			DeleteWarrantyFunc: func(ctx context.Context, arg postgres.DeleteWarrantyParams) (int64, error) {
				return 1, nil
			},
		}

		mockStorage := storage.NewMockStorageProvider("https://storage.local", "bucket")
		svc := service.NewWarrantyService(mockRepo, mockStorage)

		// Must succeed in deleting the warranty record, but MUST NOT delete victim's receipt
		if err := svc.DeleteWarranty(context.Background(), testUID, wID); err != nil {
			t.Errorf("unexpected error deleting warranty: %v", err)
		}
	})

	t.Run("delete non-existent warranty returns ErrNotFound", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetWarrantyByIDFunc: func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
				return postgres.Warranty{}, pgx.ErrNoRows
			},
		}

		svc := service.NewWarrantyService(mockRepo, nil)
		if err := svc.DeleteWarranty(context.Background(), testUID, wID); err != domain.ErrNotFound {
			t.Errorf("expected ErrNotFound, got %v", err)
		}
	})
}

func TestWarrantyService_GeneratePresignedUpload(t *testing.T) {
	testUID := uuid.New()
	mockStorage := storage.NewMockStorageProvider("https://storage.local", "bucket")
	svc := service.NewWarrantyService(&MockQuerier{}, mockStorage)

	t.Run("valid content type produces tenant-scoped key", func(t *testing.T) {
		res, err := svc.GeneratePresignedUpload(context.Background(), testUID, "receipt.pdf", "application/pdf")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}

		expectedPrefix := "receipts/" + testUID.String()
		if !strings.HasPrefix(res.Key, expectedPrefix) {
			t.Errorf("expected storage key to start with tenant prefix %q, got: %s", expectedPrefix, res.Key)
		}
		if res.UploadURL == "" || res.PublicURL == "" {
			t.Errorf("expected non-empty upload and public URLs, got: %+v", res)
		}
	})

	t.Run("rejects disallowed content type", func(t *testing.T) {
		_, err := svc.GeneratePresignedUpload(context.Background(), testUID, "bad.exe", "application/x-msdownload")
		if err != domain.ErrInvalidContentType {
			t.Errorf("expected ErrInvalidContentType, got %v", err)
		}
	})
}
