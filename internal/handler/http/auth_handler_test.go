package http_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"swt-backend/internal/domain"
	httpHandler "swt-backend/internal/handler/http"
	"swt-backend/internal/platform/security"
	"swt-backend/internal/repository/postgres"
	"swt-backend/internal/service"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func setupAuthTestRouter(mockRepo postgres.Querier, sec *security.SecurityManager) *gin.Engine {
	authService := service.NewAuthService(mockRepo, sec)
	handler := httpHandler.NewAuthHandler(authService)

	router := gin.New()
	v1 := router.Group("/api/v1/auth")
	{
		v1.POST("/register", handler.Register)
		v1.POST("/login", handler.Login)
		v1.POST("/refresh", handler.Refresh)
	}
	return router
}

func TestAuthHandler_Register(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)

	t.Run("successful registration returns 201 Created", func(t *testing.T) {
		mockRepo := &mockQuerierForHandler{
			getUserByEmail: func(ctx context.Context, email string) (postgres.User, error) {
				return postgres.User{}, pgx.ErrNoRows
			},
			createUser: func(ctx context.Context, arg postgres.CreateUserParams) (postgres.CreateUserRow, error) {
				return postgres.CreateUserRow{
					ID:        domain.UUIDToPgtype(uuid.New()),
					Email:     arg.Email,
					Currency:  arg.Currency,
					CreatedAt: domain.TimestamptzToPgtype(time.Now()),
				}, nil
			},
		}

		router := setupAuthTestRouter(mockRepo, sec)
		body, _ := json.Marshal(map[string]string{
			"email":    "alice@example.com",
			"password": "StrongPassword123!",
			"currency": "USD",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/register", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusCreated {
			t.Errorf("expected status 201, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("conflict registration returns 409 Conflict", func(t *testing.T) {
		mockRepo := &mockQuerierForHandler{
			getUserByEmail: func(ctx context.Context, email string) (postgres.User, error) {
				return postgres.User{Email: email}, nil // already exists
			},
		}

		router := setupAuthTestRouter(mockRepo, sec)
		body, _ := json.Marshal(map[string]string{
			"email":    "existing@example.com",
			"password": "StrongPassword123!",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/register", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusConflict {
			t.Errorf("expected status 409, got %d", w.Code)
		}
	})

	t.Run("rejects password exceeding 128 chars (DoS defense)", func(t *testing.T) {
		router := setupAuthTestRouter(&mockQuerierForHandler{}, sec)
		body, _ := json.Marshal(map[string]string{
			"email":    "user@example.com",
			"password": strings.Repeat("a", 129),
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/register", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusBadRequest {
			t.Errorf("expected status 400 Bad Request, got %d", w.Code)
		}
	})
}

func TestAuthHandler_Login(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	rawPass := "MyPassword123!"
	hashedPass, _ := sec.HashPassword(rawPass)
	testUID := uuid.New()

	mockRepo := &mockQuerierForHandler{
		getUserByEmail: func(ctx context.Context, email string) (postgres.User, error) {
			if email == "valid@example.com" {
				return postgres.User{
					ID:           domain.UUIDToPgtype(testUID),
					Email:        email,
					PasswordHash: hashedPass,
					Currency:     "USD",
					CreatedAt:    domain.TimestamptzToPgtype(time.Now()),
				}, nil
			}
			return postgres.User{}, pgx.ErrNoRows
		},
		createRefreshToken: func(ctx context.Context, arg postgres.CreateRefreshTokenParams) (postgres.RefreshToken, error) {
			return postgres.RefreshToken{}, nil
		},
	}

	router := setupAuthTestRouter(mockRepo, sec)

	t.Run("valid login returns 200 OK with tokens", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{
			"email":    "valid@example.com",
			"password": rawPass,
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected status 200, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("invalid password returns 401 Unauthorized", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{
			"email":    "valid@example.com",
			"password": "WrongPassword!",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusUnauthorized {
			t.Errorf("expected status 401, got %d", w.Code)
		}
	})
}

func TestAuthHandler_Refresh(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	testUID := uuid.New()

	t.Run("successful refresh returns 200 OK with fresh tokens", func(t *testing.T) {
		mockRepo := &mockQuerierForHandler{
			revokeRefreshTokenIfValid: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{
					UserID:    domain.UUIDToPgtype(testUID),
					ExpiresAt: domain.TimestamptzToPgtype(time.Now().Add(7 * 24 * time.Hour)),
					RevokedAt: domain.TimestamptzToPgtype(time.Now()),
				}, nil
			},
			createRefreshToken: func(ctx context.Context, arg postgres.CreateRefreshTokenParams) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{}, nil
			},
		}

		router := setupAuthTestRouter(mockRepo, sec)
		body, _ := json.Marshal(map[string]string{
			"refresh_token": "valid_refresh_token_string_32_bytes_ok",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/refresh", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected status 200, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("replayed already-revoked token returns 401 Unauthorized", func(t *testing.T) {
		allTokensRevoked := false
		mockRepo := &mockQuerierForHandler{
			revokeRefreshTokenIfValid: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{}, pgx.ErrNoRows // atomic revocation fails
			},
			getRefreshTokenByHash: func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
				return postgres.RefreshToken{
					UserID:    domain.UUIDToPgtype(testUID),
					RevokedAt: domain.TimestamptzToPgtype(time.Now().Add(-1 * time.Hour)), // ALREADY REVOKED!
					ExpiresAt: domain.TimestamptzToPgtype(time.Now().Add(24 * time.Hour)),
				}, nil
			},
			revokeAllUserRefreshTokens: func(ctx context.Context, userID pgtype.UUID) error {
				allTokensRevoked = true
				return nil
			},
		}

		router := setupAuthTestRouter(mockRepo, sec)
		body, _ := json.Marshal(map[string]string{
			"refresh_token": "replayed_already_revoked_token",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/refresh", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusUnauthorized {
			t.Errorf("expected status 401 Unauthorized, got %d", w.Code)
		}
		if !allTokensRevoked {
			t.Errorf("expected token theft handler to revoke user token family")
		}
	})
}
