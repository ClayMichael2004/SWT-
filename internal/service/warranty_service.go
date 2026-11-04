package service

import (
	"context"
	"errors"
	"fmt"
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
	repo    postgres.Querier
	storage storage.StorageProvider
}

func NewWarrantyService(repo postgres.Querier, storageProvider storage.StorageProvider) *WarrantyService {
	return &WarrantyService{
		repo:    repo,
		storage: storageProvider,
	}
}

type CreateWarrantyRequest struct {
	ItemName       string    `json:"item_name" binding:"required,max=150"`
	Brand          string    `json:"brand,omitempty" binding:"max=100"`
	SerialNumber   string    `json:"serial_number,omitempty" binding:"max=100"`
	PurchaseDate   time.Time `json:"purchase_date" binding:"required"`
	ExpiryDate     time.Time `json:"expiry_date" binding:"required"`
	ReceiptURL     string    `json:"receipt_url,omitempty"`
	SupportContact string    `json:"support_contact,omitempty"`
	Notes          string    `json:"notes,omitempty"`
}

type UpdateWarrantyRequest struct {
	ItemName       *string    `json:"item_name"`
	Brand          *string    `json:"brand"`
	SerialNumber   *string    `json:"serial_number"`
	PurchaseDate   *time.Time `json:"purchase_date"`
	ExpiryDate     *time.Time `json:"expiry_date"`
	ReceiptURL     *string    `json:"receipt_url"`
	SupportContact *string    `json:"support_contact"`
	Notes          *string    `json:"notes"`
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

	w, err := s.repo.CreateWarranty(ctx, postgres.CreateWarrantyParams{
		UserID:         domain.UUIDToPgtype(userID),
		ItemName:       req.ItemName,
		Brand:          domain.TextToPgtype(req.Brand),
		SerialNumber:   domain.TextToPgtype(req.SerialNumber),
		PurchaseDate:   domain.DateToPgtype(req.PurchaseDate),
		ExpiryDate:     domain.DateToPgtype(req.ExpiryDate),
		ReceiptUrl:     domain.TextToPgtype(req.ReceiptURL),
		SupportContact: domain.TextToPgtype(req.SupportContact),
		Notes:          domain.TextToPgtype(req.Notes),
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

func (s *WarrantyService) UpdateWarranty(ctx context.Context, userID, warrantyID uuid.UUID, req UpdateWarrantyRequest) (*domain.Warranty, error) {
	existing, err := s.GetWarrantyByID(ctx, userID, warrantyID)
	if err != nil {
		return nil, err
	}

	// Validate date ordering if either date is updated
	effectivePurchase := existing.PurchaseDate
	effectiveExpiry := existing.ExpiryDate
	if req.PurchaseDate != nil {
		effectivePurchase = *req.PurchaseDate
	}
	if req.ExpiryDate != nil {
		effectiveExpiry = *req.ExpiryDate
	}
	if err := domain.ValidateWarrantyDates(effectivePurchase, effectiveExpiry); err != nil {
		return nil, err
	}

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
		params.Brand = domain.TextToPgtype(*req.Brand)
	}

	if req.SerialNumber != nil {
		params.SerialNumber = domain.TextToPgtype(*req.SerialNumber)
	}

	if req.PurchaseDate != nil {
		params.PurchaseDate = domain.DateToPgtype(*req.PurchaseDate)
	}

	if req.ExpiryDate != nil {
		params.ExpiryDate = domain.DateToPgtype(*req.ExpiryDate)
	}

	if req.ReceiptURL != nil {
		params.ReceiptUrl = domain.TextToPgtype(*req.ReceiptURL)
	}

	if req.SupportContact != nil {
		params.SupportContact = domain.TextToPgtype(*req.SupportContact)
	}

	if req.Notes != nil {
		params.Notes = domain.TextToPgtype(*req.Notes)
	}

	w, err := s.repo.UpdateWarranty(ctx, params)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, domain.ErrNotFound
		}
		return nil, err
	}

	return mapWarrantyFromDB(w), nil
}

func (s *WarrantyService) DeleteWarranty(ctx context.Context, userID, warrantyID uuid.UUID) error {
	existing, err := s.GetWarrantyByID(ctx, userID, warrantyID)
	if err != nil {
		return err
	}

	rowsAffected, err := s.repo.DeleteWarranty(ctx, postgres.DeleteWarrantyParams{
		ID:     domain.UUIDToPgtype(warrantyID),
		UserID: domain.UUIDToPgtype(userID),
	})
	if err != nil {
		return err
	}
	if rowsAffected == 0 {
		return domain.ErrNotFound
	}

	// Securely clean up storage object if receipt URL is set and scoped to this tenant
	if existing.ReceiptURL != "" && s.storage != nil {
		expectedPrefix := fmt.Sprintf("receipts/%s/", userID.String())
		if strings.Contains(existing.ReceiptURL, expectedPrefix) {
			idx := strings.Index(existing.ReceiptURL, expectedPrefix)
			key := existing.ReceiptURL[idx:]
			// Ensure no path traversal and strictly scoped to tenant folder
			if !strings.Contains(key, "..") && strings.HasPrefix(key, expectedPrefix) {
				go func(storageKey string) {
					_ = s.storage.DeleteObject(context.Background(), storageKey)
				}(key)
			}
		}
	}

	return nil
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
	return &domain.Warranty{
		ID:             domain.PgtypeToUUID(w.ID),
		UserID:         domain.PgtypeToUUID(w.UserID),
		ItemName:       w.ItemName,
		Brand:          domain.PgtypeToText(w.Brand),
		SerialNumber:   domain.PgtypeToText(w.SerialNumber),
		PurchaseDate:   domain.PgtypeToDate(w.PurchaseDate),
		ExpiryDate:     domain.PgtypeToDate(w.ExpiryDate),
		ReceiptURL:     domain.PgtypeToText(w.ReceiptUrl),
		SupportContact: domain.PgtypeToText(w.SupportContact),
		Notes:          domain.PgtypeToText(w.Notes),
		CreatedAt:      domain.PgtypeToTimestamptz(w.CreatedAt),
		UpdatedAt:      domain.PgtypeToTimestamptz(w.UpdatedAt),
	}
}
