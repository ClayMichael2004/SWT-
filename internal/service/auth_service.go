package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/mail"
	"strings"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/platform/security"
	"swt-backend/internal/repository/postgres"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

var (
	ErrUserAlreadyExists = errors.New("user with this email already exists")
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrInvalidRefreshToken = errors.New("invalid or expired refresh token")
)

type AuthService struct {
	repo       postgres.Querier
	txRunner   TxRunner
	secManager *security.SecurityManager
}

func NewAuthService(repo postgres.Querier, secManager *security.SecurityManager) *AuthService {
	return &AuthService{
		repo:       repo,
		secManager: secManager,
	}
}

func (s *AuthService) WithTxRunner(txRunner TxRunner) *AuthService {
	s.txRunner = txRunner
	return s
}

func (s *AuthService) runInTx(ctx context.Context, fn func(q postgres.Querier) error) error {
	if s.txRunner != nil {
		return s.txRunner.RunInTx(ctx, fn)
	}
	return fn(s.repo)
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

	if _, err := mail.ParseAddress(email); err != nil || !strings.Contains(email, "@") {
		return nil, errors.New("invalid email address format")
	}

	if len(password) < 8 {
		return nil, security.ErrPasswordTooShort
	}
	if len(password) > 128 {
		return nil, security.ErrPasswordTooLong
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
		var pgErr *pgconn.PgError
		if (errors.As(err, &pgErr) && pgErr.Code == "23505") ||
			strings.Contains(err.Error(), "duplicate key") ||
			strings.Contains(err.Error(), "23505") ||
			strings.Contains(err.Error(), "unique") {
			return nil, ErrUserAlreadyExists
		}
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
	rawRefreshToken = strings.TrimSpace(rawRefreshToken)
	if rawRefreshToken == "" || len(rawRefreshToken) > 512 {
		return nil, ErrInvalidRefreshToken
	}

	tokenHash := hashToken(rawRefreshToken)

	var newTokens *AuthTokens
	txErr := s.runInTx(ctx, func(q postgres.Querier) error {
		revokedToken, err := q.RevokeRefreshTokenIfValid(ctx, tokenHash)
		if err != nil {
			return err
		}
		tokens, err := s.issueTokenPairWithRepo(ctx, q, uuid.UUID(revokedToken.UserID.Bytes))
		if err != nil {
			return err
		}
		newTokens = tokens
		return nil
	})
	if txErr == nil && newTokens != nil {
		return newTokens, nil
	}

	// If atomic revocation failed, inspect the token to distinguish benign concurrent retries from replay theft.
	if errors.Is(txErr, pgx.ErrNoRows) {
		storedToken, errLookup := s.repo.GetRefreshTokenByHash(ctx, tokenHash)
		if errLookup == nil && storedToken.RevokedAt.Valid && time.Since(storedToken.RevokedAt.Time) > 10*time.Second {
			// Token theft detected beyond concurrent-retry grace window: revoke active family.
			_ = s.repo.RevokeAllUserRefreshTokens(ctx, storedToken.UserID)
		}
	}

	return nil, ErrInvalidRefreshToken
}

// Logout revokes a single refresh token session
func (s *AuthService) Logout(ctx context.Context, rawRefreshToken string) error {
	rawRefreshToken = strings.TrimSpace(rawRefreshToken)
	if rawRefreshToken == "" {
		return ErrInvalidRefreshToken
	}
	tokenHash := hashToken(rawRefreshToken)
	return s.repo.RevokeRefreshToken(ctx, tokenHash)
}

// LogoutAll revokes all active refresh tokens for a user (e.g. password reset or global sign-out)
func (s *AuthService) LogoutAll(ctx context.Context, userID uuid.UUID) error {
	if userID == uuid.Nil {
		return errors.New("invalid user ID")
	}
	return s.repo.RevokeAllUserRefreshTokens(ctx, domain.UUIDToPgtype(userID))
}

// ChangePassword verifies current credentials, hashes the new password with Argon2id, updates the user, and revokes all active refresh tokens.
func (s *AuthService) ChangePassword(ctx context.Context, userID uuid.UUID, currentPassword, newPassword string) error {
	if userID == uuid.Nil {
		return domain.ErrUnauthorized
	}
	if len(newPassword) < 8 {
		return security.ErrPasswordTooShort
	}
	if len(newPassword) > 128 {
		return security.ErrPasswordTooLong
	}

	user, err := s.repo.GetUserAuthByID(ctx, domain.UUIDToPgtype(userID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrNotFound
		}
		return err
	}

	if err := s.secManager.VerifyPassword(currentPassword, user.PasswordHash); err != nil {
		return ErrInvalidCredentials
	}

	newHash, err := s.secManager.HashPassword(newPassword)
	if err != nil {
		return err
	}

	return s.runInTx(ctx, func(q postgres.Querier) error {
		if err := q.UpdateUserPassword(ctx, postgres.UpdateUserPasswordParams{
			ID:           domain.UUIDToPgtype(userID),
			PasswordHash: newHash,
		}); err != nil {
			return err
		}
		return q.RevokeAllUserRefreshTokens(ctx, domain.UUIDToPgtype(userID))
	})
}

// RegisterPushToken stores or reassigns an Expo push token for the authenticated user.
func (s *AuthService) RegisterPushToken(ctx context.Context, userID uuid.UUID, expoPushToken, platform string) error {
	if userID == uuid.Nil {
		return domain.ErrUnauthorized
	}
	token := strings.TrimSpace(expoPushToken)
	if !domain.IsValidExpoPushToken(token) {
		return domain.ErrInvalidPushToken
	}
	p := strings.ToLower(strings.TrimSpace(platform))
	if p != "ios" && p != "android" {
		p = "android"
	}
	_, err := s.repo.UpsertUserPushToken(ctx, postgres.UpsertUserPushTokenParams{
		UserID:        domain.UUIDToPgtype(userID),
		ExpoPushToken: token,
		Platform:      p,
	})
	return err
}

// UnregisterPushToken removes an Expo push token owned by the authenticated user.
func (s *AuthService) UnregisterPushToken(ctx context.Context, userID uuid.UUID, expoPushToken string) error {
	if userID == uuid.Nil {
		return domain.ErrUnauthorized
	}
	token := strings.TrimSpace(expoPushToken)
	if token == "" {
		return domain.ErrInvalidPushToken
	}
	return s.repo.DeleteUserPushToken(ctx, postgres.DeleteUserPushTokenParams{
		UserID:        domain.UUIDToPgtype(userID),
		ExpoPushToken: token,
	})
}

func (s *AuthService) issueTokenPair(ctx context.Context, userID uuid.UUID) (*AuthTokens, error) {
	return s.issueTokenPairWithRepo(ctx, s.repo, userID)
}

func (s *AuthService) issueTokenPairWithRepo(ctx context.Context, q postgres.Querier, userID uuid.UUID) (*AuthTokens, error) {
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

	_, err = q.CreateRefreshToken(ctx, postgres.CreateRefreshTokenParams{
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