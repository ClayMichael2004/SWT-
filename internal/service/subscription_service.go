package service

import (
	"context"
	"errors"
	"math"
	"strings"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/repository/postgres"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type SubscriptionService struct {
	repo postgres.Querier
}

func NewSubscriptionService(repo postgres.Querier) *SubscriptionService {
	return &SubscriptionService{repo: repo}
}

type CreateSubscriptionRequest struct {
	Name               string    `json:"name" binding:"required,max=120"`
	Category           string    `json:"category" binding:"required,max=60"`
	Amount             float64   `json:"amount" binding:"required,gt=0"`
	Currency           string    `json:"currency" binding:"omitempty,len=3"`
	BillingCycle       string    `json:"billing_cycle" binding:"required"`
	NextBillingDate    time.Time `json:"next_billing_date"`
	ReminderDaysBefore int32     `json:"reminder_days_before"`
	ReminderTime       string    `json:"reminder_time"`
	ClientID           string    `json:"client_id,omitempty" binding:"omitempty,max=100"`
}

type UpdateSubscriptionRequest struct {
	Name               *string    `json:"name"`
	Category           *string    `json:"category"`
	Amount             *float64   `json:"amount"`
	Currency           *string    `json:"currency"`
	BillingCycle       *string    `json:"billing_cycle"`
	NextBillingDate    *time.Time `json:"next_billing_date"`
	ReminderDaysBefore *int32     `json:"reminder_days_before"`
	ReminderTime       *string    `json:"reminder_time"`
	IsActive           *bool      `json:"is_active"`
}

type SubscriptionSummary struct {
	TotalCount      int                `json:"total_count"`
	ActiveCount     int                `json:"active_count"`
	MonthlyBurnRate map[string]float64 `json:"monthly_burn_rate_by_currency"`
}

func (s *SubscriptionService) CreateSubscription(ctx context.Context, userID uuid.UUID, req CreateSubscriptionRequest) (*domain.Subscription, error) {
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		return nil, domain.ErrEmptyRequiredField
	}

	req.Category = strings.TrimSpace(req.Category)
	if req.Category == "" {
		return nil, domain.ErrEmptyRequiredField
	}

	if req.Amount <= 0 || req.Amount > 1000000000.00 || math.IsNaN(req.Amount) || math.IsInf(req.Amount, 0) {
		return nil, domain.ErrInvalidAmount
	}

	if !domain.IsValidBillingCycle(req.BillingCycle) {
		return nil, domain.ErrInvalidBillingCycle
	}
	req.BillingCycle = strings.ToLower(req.BillingCycle)

	if req.Currency == "" {
		req.Currency = "USD"
	} else {
		req.Currency = strings.ToUpper(strings.TrimSpace(req.Currency))
		if !domain.IsValidCurrency(req.Currency) {
			return nil, domain.ErrInvalidCurrency
		}
	}

	if req.NextBillingDate.IsZero() {
		req.NextBillingDate = domain.CalculateNextBillingDate(time.Now(), req.BillingCycle)
	}

	if req.ReminderDaysBefore <= 0 {
		req.ReminderDaysBefore = 3
	}

	req.ReminderTime = strings.TrimSpace(req.ReminderTime)
	if req.ReminderTime == "" {
		req.ReminderTime = "09:00"
	} else if !domain.IsValidReminderTime(req.ReminderTime) {
		return nil, domain.ErrInvalidReminderTime
	}

	sub, err := s.repo.CreateSubscription(ctx, postgres.CreateSubscriptionParams{
		UserID:             domain.UUIDToPgtype(userID),
		Name:               req.Name,
		Category:           req.Category,
		Amount:             domain.Float64ToNumeric(req.Amount),
		Currency:           req.Currency,
		BillingCycle:       req.BillingCycle,
		NextBillingDate:    domain.DateToPgtype(req.NextBillingDate),
		ReminderDaysBefore: req.ReminderDaysBefore,
		ReminderTime:       req.ReminderTime,
		ClientID:           domain.TextToPgtype(req.ClientID),
	})
	if err != nil {
		return nil, err
	}

	return mapSubscriptionFromDB(sub), nil
}

func (s *SubscriptionService) GetSubscriptionByID(ctx context.Context, userID, subID uuid.UUID) (*domain.Subscription, error) {
	sub, err := s.repo.GetSubscriptionByID(ctx, postgres.GetSubscriptionByIDParams{
		ID:     domain.UUIDToPgtype(subID),
		UserID: domain.UUIDToPgtype(userID),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, domain.ErrNotFound
		}
		return nil, err
	}

	return mapSubscriptionFromDB(sub), nil
}

func (s *SubscriptionService) ListSubscriptionsByUser(ctx context.Context, userID uuid.UUID) ([]domain.Subscription, error) {
	subs, err := s.repo.ListSubscriptionsByUser(ctx, domain.UUIDToPgtype(userID))
	if err != nil {
		return nil, err
	}

	result := make([]domain.Subscription, len(subs))
	for i, sub := range subs {
		result[i] = *mapSubscriptionFromDB(sub)
	}
	return result, nil
}

func (s *SubscriptionService) ListSubscriptionsByUserPaginated(ctx context.Context, userID uuid.UUID, limit, offset int32) ([]domain.Subscription, error) {
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	if offset < 0 {
		offset = 0
	}
	subs, err := s.repo.ListSubscriptionsByUserPaginated(ctx, postgres.ListSubscriptionsByUserPaginatedParams{
		UserID: domain.UUIDToPgtype(userID),
		Limit:  limit,
		Offset: offset,
	})
	if err != nil {
		return nil, err
	}

	result := make([]domain.Subscription, len(subs))
	for i, sub := range subs {
		result[i] = *mapSubscriptionFromDB(sub)
	}
	return result, nil
}

func (s *SubscriptionService) UpdateSubscription(ctx context.Context, userID, subID uuid.UUID, req UpdateSubscriptionRequest) (*domain.Subscription, error) {
	params := postgres.UpdateSubscriptionParams{
		ID:     domain.UUIDToPgtype(subID),
		UserID: domain.UUIDToPgtype(userID),
	}

	if req.Name != nil {
		name := strings.TrimSpace(*req.Name)
		if name == "" {
			return nil, domain.ErrEmptyRequiredField
		}
		params.Name = pgtype.Text{String: name, Valid: true}
	}

	if req.Category != nil {
		category := strings.TrimSpace(*req.Category)
		if category == "" {
			return nil, domain.ErrEmptyRequiredField
		}
		params.Category = pgtype.Text{String: category, Valid: true}
	}

	if req.Amount != nil {
		if *req.Amount <= 0 || *req.Amount > 1000000000.00 || math.IsNaN(*req.Amount) || math.IsInf(*req.Amount, 0) {
			return nil, domain.ErrInvalidAmount
		}
		params.Amount = domain.Float64ToNumeric(*req.Amount)
	}

	if req.Currency != nil {
		curr := strings.ToUpper(strings.TrimSpace(*req.Currency))
		if !domain.IsValidCurrency(curr) {
			return nil, domain.ErrInvalidCurrency
		}
		params.Currency = pgtype.Text{String: curr, Valid: true}
	}

	if req.BillingCycle != nil {
		cycle := strings.ToLower(strings.TrimSpace(*req.BillingCycle))
		if !domain.IsValidBillingCycle(cycle) {
			return nil, domain.ErrInvalidBillingCycle
		}
		params.BillingCycle = pgtype.Text{String: cycle, Valid: true}
	}

	if req.NextBillingDate != nil {
		params.NextBillingDate = domain.DateToPgtype(*req.NextBillingDate)
	}

	if req.ReminderDaysBefore != nil {
		if *req.ReminderDaysBefore < 0 {
			return nil, errors.New("reminder days cannot be negative")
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

	if req.IsActive != nil {
		params.IsActive = pgtype.Bool{Bool: *req.IsActive, Valid: true}
	}

	sub, err := s.repo.UpdateSubscription(ctx, params)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, domain.ErrNotFound
		}
		return nil, err
	}

	return mapSubscriptionFromDB(sub), nil
}

func (s *SubscriptionService) DeleteSubscription(ctx context.Context, userID, subID uuid.UUID) error {
	rowsAffected, err := s.repo.DeleteSubscription(ctx, postgres.DeleteSubscriptionParams{
		ID:     domain.UUIDToPgtype(subID),
		UserID: domain.UUIDToPgtype(userID),
	})
	if err != nil {
		return err
	}
	if rowsAffected == 0 {
		return domain.ErrNotFound
	}
	return nil
}

func (s *SubscriptionService) GetUpcomingRenewals(ctx context.Context) ([]domain.Subscription, error) {
	subs, err := s.repo.GetUpcomingRenewals(ctx)
	if err != nil {
		return nil, err
	}

	result := make([]domain.Subscription, len(subs))
	for i, sub := range subs {
		result[i] = *mapSubscriptionFromDB(sub)
	}
	return result, nil
}

// GetSummary aggregates subscription counts and normalized monthly spend in PostgreSQL.
func (s *SubscriptionService) GetSummary(ctx context.Context, userID uuid.UUID) (*SubscriptionSummary, error) {
	rows, err := s.repo.GetSubscriptionSummaryByUser(ctx, domain.UUIDToPgtype(userID))
	if err != nil {
		return nil, err
	}

	summary := &SubscriptionSummary{
		TotalCount:      0,
		ActiveCount:     0,
		MonthlyBurnRate: make(map[string]float64),
	}
	for _, row := range rows {
		summary.TotalCount += int(row.TotalCount)
		summary.ActiveCount += int(row.ActiveCount)
		if row.ActiveCount > 0 || row.MonthlyBurn > 0 {
			curr := row.Currency
			if curr == "" {
				curr = "USD"
			}
			summary.MonthlyBurnRate[curr] += row.MonthlyBurn
		}
	}
	return summary, nil
}

func (s *SubscriptionService) CalculateSummary(subs []domain.Subscription) SubscriptionSummary {
	summary := SubscriptionSummary{
		TotalCount:      len(subs),
		ActiveCount:     0,
		MonthlyBurnRate: make(map[string]float64),
	}

	for _, sub := range subs {
		if sub.IsActive {
			summary.ActiveCount++
			burnRate := domain.CalculateMonthlyBurnRate(sub.Amount, sub.BillingCycle)
			curr := sub.Currency
			if curr == "" {
				curr = "USD"
			}
			summary.MonthlyBurnRate[curr] += burnRate
		}
	}

	return summary
}

func mapSubscriptionFromDB(sub postgres.Subscription) *domain.Subscription {
	reminderTime := sub.ReminderTime
	if reminderTime == "" {
		reminderTime = "09:00"
	}
	return &domain.Subscription{
		ID:                 domain.PgtypeToUUID(sub.ID),
		UserID:             domain.PgtypeToUUID(sub.UserID),
		Name:               sub.Name,
		Category:           sub.Category,
		Amount:             domain.NumericToFloat64(sub.Amount),
		Currency:           sub.Currency,
		BillingCycle:       sub.BillingCycle,
		NextBillingDate:    domain.PgtypeToDate(sub.NextBillingDate),
		ReminderDaysBefore: sub.ReminderDaysBefore,
		ReminderTime:       reminderTime,
		IsActive:           sub.IsActive,
		CreatedAt:          domain.PgtypeToTimestamptz(sub.CreatedAt),
		UpdatedAt:          domain.PgtypeToTimestamptz(sub.UpdatedAt),
	}
}
