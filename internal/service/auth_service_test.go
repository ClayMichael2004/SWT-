package service_test

import (
	"context"
	"testing"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/platform/security"
	"swt-backend/internal/repository/postgres"
	"swt-backend/internal/service"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func TestAuthService_Register(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)

	t.Run("successfully registers new user", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetUserByEmailFunc: func(ctx context.Context, email string) (postgres.User, error) {
				return postgres.User{}, pgx.ErrNoRows
			},
			CreateUserFunc: func(ctx context.Context, arg postgres.CreateUserParams) (postgres.CreateUserRow, error) {
				return postgres.CreateUserRow{
					ID:        domain.UUIDToPgtype(uuid.New()),
					Email:     arg.Email,
					Currency:  arg.Currency,
					CreatedAt: domain.TimestamptzToPgtype(time.Now()),
				}, nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		profile, err := svc.Register(context.Background(), "NewUser@EXAMPLE.Com", "SecurePassword123!", "EUR")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if profile.Email != "newuser@example.com" || profile.Currency != "EUR" {
			t.Errorf("expected normalized email newuser@example.com, got %+v", profile)
		}
	})

	t.Run("fails when user already exists", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetUserByEmailFunc: func(ctx context.Context, email string) (postgres.User, error) {
				return postgres.User{Email: email}, nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		_, err := svc.Register(context.Background(), "existing@example.com", "Password123!", "USD")
		if err != service.ErrUserAlreadyExists {
			t.Errorf("expected ErrUserAlreadyExists, got %v", err)
		}
	})
}

func TestAuthService_Login(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	rawPassword := "ValidPassword123!"
	hashed, _ := sec.HashPassword(rawPassword)
	testUID := uuid.New()

	t.Run("successful login", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetUserByEmailFunc: func(ctx context.Context, email string) (postgres.User, error) {
				return postgres.User{
					ID:           domain.UUIDToPgtype(testUID),
					Email:        email,
					PasswordHash: hashed,
					Currency:     "USD",
					CreatedAt:    domain.TimestamptzToPgtype(time.Now()),
				}, nil
			},
			CreateRefreshTokenFunc: func(ctx context.Context, arg postgres.CreateRefreshTokenParams) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{}, nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		tokens, profile, err := svc.Login(context.Background(), "user@example.com", rawPassword)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if tokens.AccessToken == "" || tokens.RefreshToken == "" {
			t.Errorf("expected non-empty tokens, got %+v", tokens)
		}
		if profile.ID != testUID {
			t.Errorf("expected profile ID %v, got %v", testUID, profile.ID)
		}
	})

	t.Run("login with wrong password returns ErrInvalidCredentials", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetUserByEmailFunc: func(ctx context.Context, email string) (postgres.User, error) {
				return postgres.User{
					PasswordHash: hashed,
				}, nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		_, _, err := svc.Login(context.Background(), "user@example.com", "WrongPassword!")
		if err != service.ErrInvalidCredentials {
			t.Errorf("expected ErrInvalidCredentials, got %v", err)
		}
	})

	t.Run("login with non-existent email returns ErrInvalidCredentials", func(t *testing.T) {
		mockRepo := &MockQuerier{
			GetUserByEmailFunc: func(ctx context.Context, email string) (postgres.User, error) {
				return postgres.User{}, pgx.ErrNoRows
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		_, _, err := svc.Login(context.Background(), "unknown@example.com", rawPassword)
		if err != service.ErrInvalidCredentials {
			t.Errorf("expected ErrInvalidCredentials, got %v", err)
		}
	})
}

func TestAuthService_RefreshToken(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	testUID := uuid.New()

	t.Run("successful refresh token rotation", func(t *testing.T) {
		atomicRevokeCalled := false
		createdCalled := false

		mockRepo := &MockQuerier{
			RevokeRefreshTokenIfValidFunc: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				atomicRevokeCalled = true
				return postgres.RefreshToken{
					UserID:    domain.UUIDToPgtype(testUID),
					RevokedAt: pgtype.Timestamptz{Time: time.Now(), Valid: true},
					ExpiresAt: pgtype.Timestamptz{Time: time.Now().Add(24 * time.Hour), Valid: true},
				}, nil
			},
			CreateRefreshTokenFunc: func(ctx context.Context, arg postgres.CreateRefreshTokenParams) (postgres.RefreshToken, error) {
				createdCalled = true
				return postgres.RefreshToken{}, nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		tokens, err := svc.RefreshToken(context.Background(), "valid_raw_refresh_token")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !atomicRevokeCalled || !createdCalled {
			t.Errorf("expected token to be atomically revoked and new token created; revoked=%v, created=%v", atomicRevokeCalled, createdCalled)
		}
		if tokens.AccessToken == "" || tokens.RefreshToken == "" {
			t.Errorf("expected new token pair")
		}
	})

	t.Run("token theft detection: replaying revoked token invalidates all family tokens", func(t *testing.T) {
		allTokensRevoked := false

		mockRepo := &MockQuerier{
			RevokeRefreshTokenIfValidFunc: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				// Atomic revocation returns ErrNoRows because it was already revoked
				return postgres.RefreshToken{}, pgx.ErrNoRows
			},
			GetRefreshTokenByHashFunc: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{
					UserID:    domain.UUIDToPgtype(testUID),
					RevokedAt: pgtype.Timestamptz{Time: time.Now().Add(-1 * time.Hour), Valid: true}, // ALREADY REVOKED!
					ExpiresAt: pgtype.Timestamptz{Time: time.Now().Add(24 * time.Hour), Valid: true},
				}, nil
			},
			RevokeAllUserRefreshTokensFunc: func(ctx context.Context, userID pgtype.UUID) error {
				allTokensRevoked = true
				return nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		_, err := svc.RefreshToken(context.Background(), "replayed_already_used_token")
		if err != service.ErrInvalidRefreshToken {
			t.Errorf("expected ErrInvalidRefreshToken, got %v", err)
		}
		if !allTokensRevoked {
			t.Errorf("SECURITY FAILURE: token theft was detected but RevokeAllUserRefreshTokens was NOT called")
		}
	})

	t.Run("expired refresh token rejected", func(t *testing.T) {
		mockRepo := &MockQuerier{
			RevokeRefreshTokenIfValidFunc: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{}, pgx.ErrNoRows
			},
			GetRefreshTokenByHashFunc: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{
					UserID:    domain.UUIDToPgtype(testUID),
					RevokedAt: pgtype.Timestamptz{Valid: false},
					ExpiresAt: pgtype.Timestamptz{Time: time.Now().Add(-10 * time.Minute), Valid: true}, // EXPIRED!
				}, nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		_, err := svc.RefreshToken(context.Background(), "expired_token")
		if err != service.ErrInvalidRefreshToken {
			t.Errorf("expected ErrInvalidRefreshToken for expired token, got %v", err)
		}
	})
}
