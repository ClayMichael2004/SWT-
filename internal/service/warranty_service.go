package service

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/platform/storage"
	"swt-backend/internal/repository/postgres"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type WarrantyService struct {
	repo     postgres.Querier
	txRunner TxRunner
	storage  storage.StorageProvider
}

func NewWarrantyService(repo postgres.Querier, storageProvider storage.StorageProvider) *WarrantyService {
	return &WarrantyService{
		repo:    repo,
		storage: storageProvider,
	}
}

func (s *WarrantyService) WithTxRunner(txRunner TxRunner) *WarrantyService {
	s.txRunner = txRunner
	return s
}

func (s *WarrantyService) runInTx(ctx context.Context, fn func(q postgres.Querier) error) error {
	if s.txRunner != nil {
		return s.txRunner.RunInTx(ctx, fn)
	}
	return fn(s.repo)
}

type CreateWarrantyRequest struct {
	ItemName           string    `json:"item_name" binding:"required,max=150"`
	Brand              string    `json:"brand,omitempty" binding:"max=100"`
	Model              string    `json:"model,omitempty" binding:"max=120"`
	SerialNumber       string    `json:"serial_number,omitempty" binding:"max=100"`
	Price              float64   `json:"price,omitempty"`
	PurchaseDate       time.Time `json:"purchase_date" binding:"required"`
	ExpiryDate         time.Time `json:"expiry_date" binding:"required"`
	ReminderDaysBefore int32     `json:"reminder_days_before,omitempty"`
	ReminderTime       string    `json:"reminder_time,omitempty"`
	ReceiptURL         string    `json:"receipt_url,omitempty"`
	SupportContact     string    `json:"support_contact,omitempty"`
	SupportURL         string    `json:"support_url,omitempty"`
	Notes              string    `json:"notes,omitempty"`
	ClientID           string    `json:"client_id,omitempty" binding:"omitempty,max=100"`
}

type UpdateWarrantyRequest struct {
	ItemName           *string    `json:"item_name"`
	Brand              *string    `json:"brand"`
	Model              *string    `json:"model"`
	SerialNumber       *string    `json:"serial_number"`
	Price              *float64   `json:"price"`
	PurchaseDate       *time.Time `json:"purchase_date"`
	ExpiryDate         *time.Time `json:"expiry_date"`
	ReminderDaysBefore *int32     `json:"reminder_days_before"`
	ReminderTime       *string    `json:"reminder_time"`
	ReceiptURL         *string    `json:"receipt_url"`
	SupportContact     *string    `json:"support_contact"`
	SupportURL         *string    `json:"support_url"`
	Notes              *string    `json:"notes"`
}

type PresignedUploadResponse struct {
	UploadURL string `json:"upload_url"`
	Key       string `json:"key"`
	PublicURL string `json:"public_url"`
	ExpiresIn int    `json:"expires_in"` // seconds
}

func (s *WarrantyService) CreateWarranty(ctx context.Context, userID uuid.UUID, req CreateWarrantyRequest) (*domain.Warranty, error) {
	req.ItemName = strings.TrimSpace(req.ItemName)
	if req.ItemName == "" {
		return nil, domain.ErrEmptyRequiredField
	}

	if err := domain.ValidateWarrantyDates(req.PurchaseDate, req.ExpiryDate); err != nil {
		return nil, err
	}

	if req.Price < 0 || req.Price > 1000000000.00 || math.IsNaN(req.Price) || math.IsInf(req.Price, 0) {
		return nil, domain.ErrInvalidPrice
	}
	if len(req.Model) > 120 {
		return nil, domain.ErrInvalidInput
	}
	if err := domain.ValidateReceiptURL(req.ReceiptURL); err != nil {
		return nil, err
	}
	if err := domain.ValidateSupportURL(req.SupportURL); err != nil {
		return nil, err
	}
	if len(req.SupportContact) > 255 {
		return nil, domain.ErrInvalidInput
	}
	if len(req.Notes) > 5000 {
		return nil, domain.ErrInvalidInput
	}
	if req.ReminderDaysBefore <= 0 {
		req.ReminderDaysBefore = 30
	} else if req.ReminderDaysBefore > 365 {
		req.ReminderDaysBefore = 365
	}
	req.ReminderTime = strings.TrimSpace(req.ReminderTime)
	if req.ReminderTime == "" {
		req.ReminderTime = "09:00"
	} else if !domain.IsValidReminderTime(req.ReminderTime) {
		return nil, domain.ErrInvalidReminderTime
	}

	w, err := s.repo.CreateWarranty(ctx, postgres.CreateWarrantyParams{
		UserID:             domain.UUIDToPgtype(userID),
		ItemName:           req.ItemName,
		Brand:              domain.TextToPgtype(req.Brand),
		SerialNumber:       domain.TextToPgtype(req.SerialNumber),
		Model:              domain.TextToPgtype(req.Model),
		Price:              domain.Float64ToNumeric(req.Price),
		PurchaseDate:       domain.DateToPgtype(req.PurchaseDate),
		ExpiryDate:         domain.DateToPgtype(req.ExpiryDate),
		ReminderDaysBefore: req.ReminderDaysBefore,
		ReminderTime:       req.ReminderTime,
		ReceiptUrl:         domain.TextToPgtype(req.ReceiptURL),
		SupportContact:     domain.TextToPgtype(req.SupportContact),
		SupportUrl:         domain.TextToPgtype(req.SupportURL),
		Notes:              domain.TextToPgtype(req.Notes),
		ClientID:           domain.TextToPgtype(req.ClientID),
	})
	if err != nil {
		return nil, err
	}

	return mapWarrantyFromDB(w), nil
}

func (s *WarrantyService) GetWarrantyByID(ctx context.Context, userID, warrantyID uuid.UUID) (*domain.Warranty, error) {
	w, err := s.repo.GetWarrantyByID(ctx, postgres.GetWarrantyByIDParams{
		ID:     domain.UUIDToPgtype(warrantyID),
		UserID: domain.UUIDToPgtype(userID),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, domain.ErrNotFound
		}
		return nil, err
	}

	return mapWarrantyFromDB(w), nil
}

func (s *WarrantyService) ListWarrantiesByUser(ctx context.Context, userID uuid.UUID) ([]domain.Warranty, error) {
	warranties, err := s.repo.ListWarrantiesByUser(ctx, domain.UUIDToPgtype(userID))
	if err != nil {
		return nil, err
	}

	result := make([]domain.Warranty, len(warranties))
	for i, w := range warranties {
		result[i] = *mapWarrantyFromDB(w)
	}
	return result, nil
}

func (s *WarrantyService) ListWarrantiesByUserPaginated(ctx context.Context, userID uuid.UUID, limit, offset int32) ([]domain.Warranty, error) {
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	if offset < 0 {
		offset = 0
	}
	warranties, err := s.repo.ListWarrantiesByUserPaginated(ctx, postgres.ListWarrantiesByUserPaginatedParams{
		UserID: domain.UUIDToPgtype(userID),
		Limit:  limit,
		Offset: offset,
	})
	if err != nil {
		return nil, err
	}

	result := make([]domain.Warranty, len(warranties))
	for i, w := range warranties {
		result[i] = *mapWarrantyFromDB(w)
	}
	return result, nil
}

func (s *WarrantyService) UpdateWarranty(ctx context.Context, userID, warrantyID uuid.UUID, req UpdateWarrantyRequest) (*domain.Warranty, error) {
	params := postgres.UpdateWarrantyParams{
		ID:     domain.UUIDToPgtype(warrantyID),
		UserID: domain.UUIDToPgtype(userID),
	}

	if req.ItemName != nil {
		name := strings.TrimSpace(*req.ItemName)
		if name == "" {
			return nil, domain.ErrEmptyRequiredField
		}
		params.ItemName = pgtype.Text{String: name, Valid: true}
	}

	if req.Brand != nil {
		if len(*req.Brand) > 100 {
			return nil, domain.ErrInvalidInput
		}
		params.SetBrand = true
		params.Brand = domain.TextToPgtype(*req.Brand)
	}

	if req.Model != nil {
		if len(*req.Model) > 120 {
			return nil, domain.ErrInvalidInput
		}
		params.SetModel = true
		params.Model = domain.TextToPgtype(*req.Model)
	}

	if req.SerialNumber != nil {
		if len(*req.SerialNumber) > 100 {
			return nil, domain.ErrInvalidInput
		}
		params.SetSerialNumber = true
		params.SerialNumber = domain.TextToPgtype(*req.SerialNumber)
	}

	if req.Price != nil {
		if *req.Price < 0 || *req.Price > 1000000000.00 || math.IsNaN(*req.Price) || math.IsInf(*req.Price, 0) {
			return nil, domain.ErrInvalidPrice
		}
		params.Price = domain.Float64ToNumeric(*req.Price)
	}

	if req.PurchaseDate != nil {
		params.PurchaseDate = domain.DateToPgtype(*req.PurchaseDate)
	}

	if req.ExpiryDate != nil {
		params.ExpiryDate = domain.DateToPgtype(*req.ExpiryDate)
	}

	if req.ReminderDaysBefore != nil {
		if *req.ReminderDaysBefore < 0 || *req.ReminderDaysBefore > 365 {
			return nil, domain.ErrInvalidInput
		}
		params.ReminderDaysBefore = pgtype.Int4{Int32: *req.ReminderDaysBefore, Valid: true}
	}

	if req.ReminderTime != nil {
		rt := strings.TrimSpace(*req.ReminderTime)
		if rt == "" {
			rt = "09:00"
		} else if !domain.IsValidReminderTime(rt) {
			return nil, domain.ErrInvalidReminderTime
		}
		params.ReminderTime = pgtype.Text{String: rt, Valid: true}
	}

	if req.ReceiptURL != nil {
		if err := domain.ValidateReceiptURL(*req.ReceiptURL); err != nil {
			return nil, err
		}
		params.SetReceiptUrl = true
		params.ReceiptUrl = domain.TextToPgtype(*req.ReceiptURL)
	}

	if req.SupportContact != nil {
		if len(*req.SupportContact) > 255 {
			return nil, domain.ErrInvalidInput
		}
		params.SetSupportContact = true
		params.SupportContact = domain.TextToPgtype(*req.SupportContact)
	}

	if req.SupportURL != nil {
		if err := domain.ValidateSupportURL(*req.SupportURL); err != nil {
			return nil, err
		}
		params.SetSupportUrl = true
		params.SupportUrl = domain.TextToPgtype(*req.SupportURL)
	}

	if req.Notes != nil {
		if len(*req.Notes) > 5000 {
			return nil, domain.ErrInvalidInput
		}
		params.SetNotes = true
		params.Notes = domain.TextToPgtype(*req.Notes)
	}

	var updated postgres.Warranty
	var previousReceiptURL string
	err := s.runInTx(ctx, func(q postgres.Querier) error {
		existingRow, err := q.GetWarrantyByID(ctx, postgres.GetWarrantyByIDParams{
			ID:     domain.UUIDToPgtype(warrantyID),
			UserID: domain.UUIDToPgtype(userID),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domain.ErrNotFound
			}
			return err
		}

		effectivePurchase := domain.PgtypeToDate(existingRow.PurchaseDate)
		effectiveExpiry := domain.PgtypeToDate(existingRow.ExpiryDate)
		if req.PurchaseDate != nil {
			effectivePurchase = *req.PurchaseDate
		}
		if req.ExpiryDate != nil {
			effectiveExpiry = *req.ExpiryDate
		}
		if err := domain.ValidateWarrantyDates(effectivePurchase, effectiveExpiry); err != nil {
			return err
		}

		previousReceiptURL = domain.PgtypeToText(existingRow.ReceiptUrl)

		w, err := q.UpdateWarranty(ctx, params)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domain.ErrNotFound
			}
			return err
		}
		updated = w
		return nil
	})
	if err != nil {
		return nil, err
	}

	if req.ReceiptURL != nil && previousReceiptURL != "" && previousReceiptURL != strings.TrimSpace(*req.ReceiptURL) {
		s.deleteOwnedReceiptAsync(userID, previousReceiptURL)
	}

	return mapWarrantyFromDB(updated), nil
}

func (s *WarrantyService) DeleteWarranty(ctx context.Context, userID, warrantyID uuid.UUID) error {
	receiptURL, err := s.repo.DeleteWarrantyReturning(ctx, postgres.DeleteWarrantyReturningParams{
		ID:     domain.UUIDToPgtype(warrantyID),
		UserID: domain.UUIDToPgtype(userID),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrNotFound
		}
		return err
	}

	if receiptStr := domain.PgtypeToText(receiptURL); receiptStr != "" {
		s.deleteOwnedReceiptAsync(userID, receiptStr)
	}

	return nil
}

func (s *WarrantyService) deleteOwnedReceiptAsync(userID uuid.UUID, receiptURL string) {
	if receiptURL == "" || s.storage == nil {
		return
	}
	expectedPrefix := fmt.Sprintf("receipts/%s/", userID.String())
	if !strings.Contains(receiptURL, expectedPrefix) {
		return
	}
	idx := strings.Index(receiptURL, expectedPrefix)
	key := receiptURL[idx:]
	if qIdx := strings.IndexAny(key, "?#"); qIdx != -1 {
		key = key[:qIdx]
	}
	if !strings.Contains(key, "..") && strings.HasPrefix(key, expectedPrefix) {
		go func(storageKey string) {
			delCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			if err := s.storage.DeleteObject(delCtx, storageKey); err != nil {
				log.Printf("[STORAGE WARN] Failed to delete receipt object %q: %v", storageKey, err)
			}
		}(key)
	}
}

func (s *WarrantyService) GeneratePresignedUpload(ctx context.Context, userID uuid.UUID, filename, contentType string) (*PresignedUploadResponse, error) {
	if !domain.IsValidReceiptContentType(contentType) {
		return nil, domain.ErrInvalidContentType
	}

	// Strictly derive canonical safe extension from verified MIME type (ignoring client-provided extension)
	var ext string
	switch strings.ToLower(strings.TrimSpace(contentType)) {
	case "image/jpeg", "image/jpg":
		ext = ".jpg"
	case "image/png":
		ext = ".png"
	case "image/webp":
		ext = ".webp"
	case "image/heic", "image/heif":
		ext = ".heic"
	case "application/pdf":
		ext = ".pdf"
	default:
		return nil, domain.ErrInvalidContentType
	}

	// Strictly tenant-scoped storage key: receipts/{userID}/{randomID}{ext}
	key := fmt.Sprintf("receipts/%s/%s%s", userID.String(), uuid.New().String(), ext)
	expiry := 5 * time.Minute

	uploadURL, err := s.storage.GeneratePresignedUploadURL(ctx, key, contentType, expiry)
	if err != nil {
		return nil, err
	}

	publicURL := s.storage.GetPublicURL(key)

	return &PresignedUploadResponse{
		UploadURL: uploadURL,
		Key:       key,
		PublicURL: publicURL,
		ExpiresIn: int(expiry.Seconds()),
	}, nil
}

func (s *WarrantyService) GetExpiringWarranties(ctx context.Context, daysAhead int32) ([]domain.Warranty, error) {
	if daysAhead <= 0 {
		daysAhead = 30
	}
	warranties, err := s.repo.GetExpiringWarranties(ctx, daysAhead)
	if err != nil {
		return nil, err
	}

	result := make([]domain.Warranty, len(warranties))
	for i, w := range warranties {
		result[i] = *mapWarrantyFromDB(w)
	}
	return result, nil
}

func mapWarrantyFromDB(w postgres.Warranty) *domain.Warranty {
	reminderDays := w.ReminderDaysBefore
	if reminderDays < 0 {
		reminderDays = 30
	}
	reminderTime := w.ReminderTime
	if reminderTime == "" {
		reminderTime = "09:00"
	}
	return &domain.Warranty{
		ID:                 domain.PgtypeToUUID(w.ID),
		UserID:             domain.PgtypeToUUID(w.UserID),
		ItemName:           w.ItemName,
		Brand:              domain.PgtypeToText(w.Brand),
		Model:              domain.PgtypeToText(w.Model),
		SerialNumber:       domain.PgtypeToText(w.SerialNumber),
		Price:              domain.NumericToFloat64(w.Price),
		PurchaseDate:       domain.PgtypeToDate(w.PurchaseDate),
		ExpiryDate:         domain.PgtypeToDate(w.ExpiryDate),
		ReminderDaysBefore: reminderDays,
		ReminderTime:       reminderTime,
		ReceiptURL:         domain.PgtypeToText(w.ReceiptUrl),
		SupportContact:     domain.PgtypeToText(w.SupportContact),
		SupportURL:         domain.PgtypeToText(w.SupportUrl),
		Notes:              domain.PgtypeToText(w.Notes),
		CreatedAt:          domain.PgtypeToTimestamptz(w.CreatedAt),
		UpdatedAt:          domain.PgtypeToTimestamptz(w.UpdatedAt),
	}
}
