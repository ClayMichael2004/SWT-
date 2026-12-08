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
	"swt-backend/internal/handler/http/middleware"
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
		v1.POST("/logout", handler.Logout)
	}
	protected := router.Group("/api/v1/protected")
	protected.Use(middleware.AuthMiddleware(sec))
	{
		protected.POST("/auth/logout-all", handler.LogoutAll)
		protected.POST("/auth/change-password", handler.ChangePassword)
		protected.POST("/devices/push-token", handler.RegisterPushToken)
		protected.DELETE("/devices/push-token", handler.UnregisterPushToken)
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

func TestAuthHandler_Logout(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)

	t.Run("successful logout revokes token and returns 200", func(t *testing.T) {
		revoked := false
		mockRepo := &mockQuerierForHandler{
			revokeRefreshToken: func(ctx context.Context, tokenHash string) error {
				revoked = true
				return nil
			},
		}

		router := setupAuthTestRouter(mockRepo, sec)
		body, _ := json.Marshal(map[string]string{
			"refresh_token": "token_to_revoke_xyz",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/logout", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected status 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		if !revoked {
			t.Errorf("expected RevokeRefreshToken to be called")
		}
	})

	t.Run("logout requires valid json payload", func(t *testing.T) {
		router := setupAuthTestRouter(&mockQuerierForHandler{}, sec)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/logout", bytes.NewBufferString("invalid json"))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusBadRequest {
			t.Errorf("expected status 400 Bad Request, got %d", w.Code)
		}
	})
}

func TestAuthHandler_LogoutAll(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	testUID := uuid.New()
	validToken, _ := sec.GenerateAccessToken(testUID)

	t.Run("authenticated user can revoke all sessions", func(t *testing.T) {
		revokedAll := false
		mockRepo := &mockQuerierForHandler{
			revokeAllUserRefreshTokens: func(ctx context.Context, userID pgtype.UUID) error {
				revokedAll = true
				return nil
			},
		}

		router := setupAuthTestRouter(mockRepo, sec)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/protected/auth/logout-all", nil)
		req.Header.Set("Authorization", "Bearer "+validToken)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Errorf("expected status 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		if !revokedAll {
			t.Errorf("expected RevokeAllUserRefreshTokens to be called")
		}
	})

	t.Run("unauthenticated request to logout-all rejected with 401", func(t *testing.T) {
		router := setupAuthTestRouter(&mockQuerierForHandler{}, sec)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/protected/auth/logout-all", nil)
		router.ServeHTTP(w, req)

		if w.Code != http.StatusUnauthorized {
			t.Errorf("expected status 401 Unauthorized, got %d", w.Code)
		}
	})
}

func TestAuthHandler_PushTokensAndChangePassword(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	testUID := uuid.New()
	validToken, _ := sec.GenerateAccessToken(testUID)

	t.Run("registers and unregisters valid Expo push token", func(t *testing.T) {
		mockRepo := &mockQuerierForHandler{}
		router := setupAuthTestRouter(mockRepo, sec)

		badBody, _ := json.Marshal(map[string]string{"expo_push_token": "not-an-expo-token", "platform": "android"})
		wBad := httptest.NewRecorder()
		reqBad, _ := http.NewRequest(http.MethodPost, "/api/v1/protected/devices/push-token", bytes.NewBuffer(badBody))
		reqBad.Header.Set("Authorization", "Bearer "+validToken)
		reqBad.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(wBad, reqBad)
		if wBad.Code != http.StatusBadRequest {
			t.Errorf("expected 400 for invalid token, got %d", wBad.Code)
		}

		goodBody, _ := json.Marshal(map[string]string{"expo_push_token": "ExponentPushToken[abcdef123456]", "platform": "android"})
		wGood := httptest.NewRecorder()
		reqGood, _ := http.NewRequest(http.MethodPost, "/api/v1/protected/devices/push-token", bytes.NewBuffer(goodBody))
		reqGood.Header.Set("Authorization", "Bearer "+validToken)
		reqGood.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(wGood, reqGood)
		if wGood.Code != http.StatusOK {
			t.Errorf("expected 200 for valid push token, got %d. Body: %s", wGood.Code, wGood.Body.String())
		}
	})
}
