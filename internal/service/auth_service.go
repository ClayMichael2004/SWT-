package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"swt-backend/internal/platform/security"
	"swt-backend/internal/repository/postgres"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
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

type AuthTokens struct {
	AccessToken  string    `json:"access_token"`
	RefreshToken string    `json:"refresh_token"`
	ExpiresAt    time.Time `json:"expires_at"`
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

	// Verify email is not already registered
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

func (s *AuthService) Login(ctx context.Context, email, password string) (*AuthTokens, *UserProfile, error) {
	email = strings.ToLower(strings.TrimSpace(email))

	user, err := s.repo.GetUserByEmail(ctx, email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			// Defend against timing attacks: execute dummy Argon2id verification so duration matches
			_ = s.secManager.VerifyPassword(password, security.DummyArgon2idHash)
			return nil, nil, ErrInvalidCredentials
		}
		return nil, nil, err
	}

	if err := s.secManager.VerifyPassword(password, user.PasswordHash); err != nil {
		return nil, nil, ErrInvalidCredentials
	}

	tokens, err := s.issueTokenPair(ctx, uuid.UUID(user.ID.Bytes))
	if err != nil {
		return nil, nil, err
	}

	profile := &UserProfile{
		ID:        uuid.UUID(user.ID.Bytes),
		Email:     user.Email,
		Currency:  user.Currency,
		CreatedAt: user.CreatedAt.Time,
	}

	return tokens, profile, nil
}

func (s *AuthService) RefreshToken(ctx context.Context, rawRefreshToken string) (*AuthTokens, error) {
	tokenHash := hashToken(rawRefreshToken)

	// Atomic rotation: atomically revoke if active and not expired
	revokedToken, err := s.repo.RevokeRefreshTokenIfValid(ctx, tokenHash)
	if err == nil {
		// Successful atomic rotation -> issue new token pair
		return s.issueTokenPair(ctx, uuid.UUID(revokedToken.UserID.Bytes))
	}

	// If atomic revocation failed, check if token existed to detect token theft
	storedToken, errLookup := s.repo.GetRefreshTokenByHash(ctx, tokenHash)
	if errLookup == nil && storedToken.RevokedAt.Valid {
		// Token theft detected: an already-revoked token was replayed.
		// Invalidate the entire family of active refresh tokens for this compromised user.
		_ = s.repo.RevokeAllUserRefreshTokens(ctx, storedToken.UserID)
	}

	return nil, ErrInvalidRefreshToken
}

func (s *AuthService) issueTokenPair(ctx context.Context, userID uuid.UUID) (*AuthTokens, error) {
	accessToken, err := s.secManager.GenerateAccessToken(userID)
	if err != nil {
		return nil, err
	}

	rawRefreshToken, err := s.secManager.GenerateRandomToken(32)
	if err != nil {
		return nil, err
	}

	refreshTokenHash := hashToken(rawRefreshToken)
	refreshExpiresAt := time.Now().Add(7 * 24 * time.Hour)

	_, err = s.repo.CreateRefreshToken(ctx, postgres.CreateRefreshTokenParams{
		UserID:    pgtype.UUID{Bytes: userID, Valid: true},
		TokenHash: refreshTokenHash,
		ExpiresAt: pgtype.Timestamptz{Time: refreshExpiresAt, Valid: true},
	})
	if err != nil {
		return nil, err
	}

	return &AuthTokens{
		AccessToken:  accessToken,
		RefreshToken: rawRefreshToken,
		ExpiresAt:    refreshExpiresAt,
	}, nil
}

func hashToken(token string) string {
	digest := sha256.Sum256([]byte(token))
	return hex.EncodeToString(digest[:])
}