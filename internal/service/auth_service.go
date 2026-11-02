package service

import (
	"context"
	"errors"
	"strings"
	"time"

	"swt-backend/internal/platform/security"
	"swt-backend/internal/repository/postgres"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var (
	ErrUserAlreadyExists = errors.New("user with this email already exists")
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrInvalidRefreshToken = errors.New("invalid or expired refresh token")
)

type AuthService struct {
	repo       postgres.Querier
	secManager *security.SecurityManager
}

func NewAuthService(repo postgres.Querier, secManager *security.SecurityManager) *AuthService {
	return &AuthService{
		repo:       repo,
		secManager: secManager,
	}
}

type UserProfile struct {
	ID        uuid.UUID `json:"id"`
	Email     string    `json:"email"`
	Currency  string    `json:"currency"`
	CreatedAt time.Time `json:"created_at"`
}

func (s *AuthService) Register(ctx context.Context, email, password, currency string) (*UserProfile, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		return nil, errors.New("email cannot be empty")
	}

	if currency == "" {
		currency = "USD"
	}

	_, err := s.repo.GetUserByEmail(ctx, email)
	if err == nil {
		return nil, ErrUserAlreadyExists
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	hash, err := s.secManager.HashPassword(password)
	if err != nil {
		return nil, err
	}

	user, err := s.repo.CreateUser(ctx, postgres.CreateUserParams{
		Email:        email,
		PasswordHash: hash,
		Currency:     currency,
	})
	if err != nil {
		return nil, err
	}

	return &UserProfile{
		ID:        uuid.UUID(user.ID.Bytes),
		Email:     user.Email,
		Currency:  user.Currency,
		CreatedAt: user.CreatedAt.Time,
	}, nil
}
