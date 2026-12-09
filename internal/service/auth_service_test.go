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

	t.Run("benign concurrent retry within 10s grace window rejects request without wiping all sessions", func(t *testing.T) {
		allTokensRevoked := false
		mockRepo := &MockQuerier{
			RevokeRefreshTokenIfValidFunc: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{}, pgx.ErrNoRows
			},
			GetRefreshTokenByHashFunc: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{
					UserID:    domain.UUIDToPgtype(testUID),
					RevokedAt: pgtype.Timestamptz{Time: time.Now().Add(-2 * time.Second), Valid: true},
					ExpiresAt: pgtype.Timestamptz{Time: time.Now().Add(24 * time.Hour), Valid: true},
				}, nil
			},
			RevokeAllUserRefreshTokensFunc: func(ctx context.Context, userID pgtype.UUID) error {
				allTokensRevoked = true
				return nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		_, err := svc.RefreshToken(context.Background(), "just_rotated_token")
		if err != service.ErrInvalidRefreshToken {
			t.Errorf("expected ErrInvalidRefreshToken, got %v", err)
		}
		if allTokensRevoked {
			t.Errorf("expected concurrent retry within 10s grace window NOT to revoke all sessions")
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

func TestAuthService_Logout(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	testUID := uuid.New()

	t.Run("successfully revokes refresh token on logout", func(t *testing.T) {
		revoked := false
		mockRepo := &MockQuerier{
			RevokeRefreshTokenFunc: func(ctx context.Context, tokenHash string) error {
				revoked = true
				return nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		err := svc.Logout(context.Background(), "valid_refresh_token_to_revoke")
		if err != nil {
			t.Fatalf("unexpected error on logout: %v", err)
		}
		if !revoked {
			t.Errorf("expected RevokeRefreshToken to be called")
		}
	})

	t.Run("fails on empty refresh token", func(t *testing.T) {
		svc := service.NewAuthService(&MockQuerier{}, sec)
		err := svc.Logout(context.Background(), "   ")
		if err != service.ErrInvalidRefreshToken {
			t.Errorf("expected ErrInvalidRefreshToken, got %v", err)
		}
	})

	t.Run("successfully revokes all user tokens on LogoutAll", func(t *testing.T) {
		revokedAll := false
		mockRepo := &MockQuerier{
			RevokeAllUserRefreshTokensFunc: func(ctx context.Context, userID pgtype.UUID) error {
				revokedAll = true
				return nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		err := svc.LogoutAll(context.Background(), testUID)
		if err != nil {
			t.Fatalf("unexpected error on LogoutAll: %v", err)
		}
		if !revokedAll {
			t.Errorf("expected RevokeAllUserRefreshTokens to be called")
		}
	})

	t.Run("LogoutAll fails on nil UUID", func(t *testing.T) {
		svc := service.NewAuthService(&MockQuerier{}, sec)
		err := svc.LogoutAll(context.Background(), uuid.Nil)
		if err == nil {
			t.Errorf("expected error on nil UUID")
		}
	})

	t.Run("ChangePassword verifies current password, updates hash, and revokes tokens", func(t *testing.T) {
		oldPass := "OldSecret123!"
		oldHash, _ := sec.HashPassword(oldPass)
		passwordUpdated := false
		tokensRevoked := false
		var savedHash string

		mockRepo := &MockQuerier{
			GetUserAuthByIDFunc: func(ctx context.Context, id pgtype.UUID) (postgres.User, error) {
				return postgres.User{
					ID:           id,
					Email:        "user@example.com",
					PasswordHash: oldHash,
				}, nil
			},
			UpdateUserPasswordFunc: func(ctx context.Context, arg postgres.UpdateUserPasswordParams) error {
				passwordUpdated = true
				savedHash = arg.PasswordHash
				return nil
			},
			RevokeAllUserRefreshTokensFunc: func(ctx context.Context, userID pgtype.UUID) error {
				tokensRevoked = true
				return nil
			},
		}

		svc := service.NewAuthService(mockRepo, sec)
		if err := svc.ChangePassword(context.Background(), testUID, "WrongCurrent!", "NewSecret123!"); err != service.ErrInvalidCredentials {
			t.Fatalf("expected ErrInvalidCredentials, got %v", err)
		}
		if err := svc.ChangePassword(context.Background(), testUID, oldPass, "NewSecret123!"); err != nil {
			t.Fatalf("unexpected error on ChangePassword: %v", err)
		}
		if !passwordUpdated || !tokensRevoked {
			t.Errorf("expected password update and refresh token revocation")
		}
		if err := sec.VerifyPassword("NewSecret123!", savedHash); err != nil {
			t.Errorf("new password hash did not verify: %v", err)
		}
	})

	t.Run("RegisterPushToken validates Expo token format", func(t *testing.T) {
		svc := service.NewAuthService(&MockQuerier{}, sec)
		if err := svc.RegisterPushToken(context.Background(), testUID, "invalid-token", "android"); err != domain.ErrInvalidPushToken {
			t.Errorf("expected ErrInvalidPushToken, got %v", err)
		}
		if err := svc.RegisterPushToken(context.Background(), testUID, "ExponentPushToken[valid1234567890]", "android"); err != nil {
			t.Errorf("expected valid token to succeed, got %v", err)
		}
	})
}
