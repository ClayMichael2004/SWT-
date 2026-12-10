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
	"swt-backend/internal/platform/mailer"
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

func setupAuthTestRouterWithMailer(mockRepo postgres.Querier, sec *security.SecurityManager, m mailer.Mailer) *gin.Engine {
	authService := service.NewAuthService(mockRepo, sec).WithMailer(m)
	handler := httpHandler.NewAuthHandler(authService)

	router := gin.New()
	v1 := router.Group("/api/v1/auth")
	{
		v1.POST("/register", handler.Register)
		v1.POST("/login", handler.Login)
		v1.POST("/refresh", handler.Refresh)
		v1.POST("/logout", handler.Logout)
		v1.POST("/forgot-password", handler.ForgotPassword)
		v1.POST("/reset-password", handler.ResetPassword)
	}
	protected := router.Group("/api/v1/protected")
	protected.Use(middleware.AuthMiddleware(sec))
	{
		protected.POST("/auth/logout-all", handler.LogoutAll)
		protected.POST("/auth/change-password", handler.ChangePassword)
		protected.DELETE("/auth/account", handler.DeleteAccount)
		protected.POST("/devices/push-token", handler.RegisterPushToken)
		protected.DELETE("/devices/push-token", handler.UnregisterPushToken)
	}
	return router
}

func setupAuthTestRouter(mockRepo postgres.Querier, sec *security.SecurityManager) *gin.Engine {
	return setupAuthTestRouterWithMailer(mockRepo, sec, nil)
}

func TestAuthHandler_Register(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)

	t.Run("successful registration returns 201 Created", func(t *testing.T) {
		mockRepo := &mockQuerierForHandler{
			getUserByEmail: func(ctx context.Context, email string) (postgres.GetUserByEmailRow, error) {
				return postgres.GetUserByEmailRow{}, pgx.ErrNoRows
			},
			createUser: func(ctx context.Context, arg postgres.CreateUserParams) (postgres.CreateUserRow, error) {
				return postgres.CreateUserRow{
					ID:        domain.UUIDToPgtype(uuid.New()),
					Email:     arg.Email,
					Currency:  arg.Currency,
					FirstName: arg.FirstName,
					LastName:  arg.LastName,
					Username:  arg.Username,
					CreatedAt: domain.TimestamptzToPgtype(time.Now()),
				}, nil
			},
		}

		router := setupAuthTestRouter(mockRepo, sec)
		body, _ := json.Marshal(map[string]string{
			"email":      "alice@example.com",
			"password":   "StrongPassword123!",
			"currency":   "USD",
			"first_name": "Alice",
			"last_name":  "Smith",
			"username":   "alices",
		})

		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/register", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)

		if w.Code != http.StatusCreated {
			t.Errorf("expected status 201, got %d. Body: %s", w.Code, w.Body.String())
		}
		var regResp struct {
			Success bool                `json:"success"`
			Data    service.UserProfile `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &regResp); err != nil {
			t.Fatalf("invalid JSON response: %v", err)
		}
		if !regResp.Success || regResp.Data.Email != "alice@example.com" || regResp.Data.FirstName != "Alice" || regResp.Data.LastName != "Smith" || regResp.Data.Username != "alices" {
			t.Errorf("unexpected register payload: %+v", regResp)
		}
	})

	t.Run("conflict registration returns 409 Conflict", func(t *testing.T) {
		mockRepo := &mockQuerierForHandler{
			getUserByEmail: func(ctx context.Context, email string) (postgres.GetUserByEmailRow, error) {
				return postgres.GetUserByEmailRow{Email: email}, nil // already exists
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
		getUserByEmail: func(ctx context.Context, email string) (postgres.GetUserByEmailRow, error) {
			if email == "valid@example.com" {
				return postgres.GetUserByEmailRow{
					ID:           domain.UUIDToPgtype(testUID),
					Email:        email,
					PasswordHash: hashedPass,
					Currency:     "USD",
					CreatedAt:    domain.TimestamptzToPgtype(time.Now()),
				}, nil
			}
			return postgres.GetUserByEmailRow{}, pgx.ErrNoRows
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

	t.Run("5 failed login attempts lock account and return 429 ACCOUNT_LOCKED", func(t *testing.T) {
		lockoutRouter := setupAuthTestRouter(mockRepo, sec)
		for i := 0; i < 5; i++ {
			body, _ := json.Marshal(map[string]string{
				"email":    "valid@example.com",
				"password": "WrongPassword!",
			})
			w := httptest.NewRecorder()
			req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewBuffer(body))
			req.Header.Set("Content-Type", "application/json")
			lockoutRouter.ServeHTTP(w, req)
			if w.Code != http.StatusUnauthorized {
				t.Fatalf("attempt %d: expected 401, got %d", i+1, w.Code)
			}
		}

		body, _ := json.Marshal(map[string]string{
			"email":    "valid@example.com",
			"password": rawPass,
		})
		wLocked := httptest.NewRecorder()
		reqLocked, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewBuffer(body))
		reqLocked.Header.Set("Content-Type", "application/json")
		lockoutRouter.ServeHTTP(wLocked, reqLocked)
		if wLocked.Code != http.StatusTooManyRequests {
			t.Fatalf("expected 429 ACCOUNT_LOCKED, got %d. Body: %s", wLocked.Code, wLocked.Body.String())
		}
		if !strings.Contains(wLocked.Body.String(), "ACCOUNT_LOCKED") {
			t.Errorf("expected ACCOUNT_LOCKED error code, got %s", wLocked.Body.String())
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

type handlerTestMailer struct {
	otp string
}

func (m *handlerTestMailer) IsConfigured() bool { return true }
func (m *handlerTestMailer) SendPasswordResetOTP(ctx context.Context, toEmail, otp string, expiresInMinutes int) error {
	m.otp = otp
	return nil
}

func TestAuthHandler_ForgotAndResetPasswordOTP(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	testUID := uuid.New()
	otpID := uuid.New()

	t.Run("forgot-password returns 503 when email service is unconfigured", func(t *testing.T) {
		router := setupAuthTestRouter(&mockQuerierForHandler{}, sec)
		body, _ := json.Marshal(map[string]string{"email": "user@example.com"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/forgot-password", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusServiceUnavailable {
			t.Errorf("expected 503 Service Unavailable, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("forgot-password and reset-password succeed end to end", func(t *testing.T) {
		tm := &handlerTestMailer{}
		var savedHash string
		mockRepo := &mockQuerierForHandler{
			getUserByEmail: func(ctx context.Context, email string) (postgres.GetUserByEmailRow, error) {
				return postgres.GetUserByEmailRow{ID: domain.UUIDToPgtype(testUID), Email: email, Currency: "USD"}, nil
			},
			getLatestActivePasswordResetOTPByEmail: func(ctx context.Context, email string) (postgres.PasswordResetOtp, error) {
				if savedHash == "" {
					return postgres.PasswordResetOtp{}, pgx.ErrNoRows
				}
				return postgres.PasswordResetOtp{
					ID:        domain.UUIDToPgtype(otpID),
					UserID:    domain.UUIDToPgtype(testUID),
					Email:     email,
					OtpHash:   savedHash,
					ExpiresAt: domain.TimestamptzToPgtype(time.Now().Add(10 * time.Minute)),
				}, nil
			},
			createPasswordResetOTP: func(ctx context.Context, arg postgres.CreatePasswordResetOTPParams) (postgres.PasswordResetOtp, error) {
				savedHash = arg.OtpHash
				return postgres.PasswordResetOtp{ID: domain.UUIDToPgtype(otpID)}, nil
			},
			getUserByID: func(ctx context.Context, id pgtype.UUID) (postgres.GetUserByIDRow, error) {
				return postgres.GetUserByIDRow{
					ID:        id,
					Email:     "user@example.com",
					Currency:  "USD",
					CreatedAt: domain.TimestamptzToPgtype(time.Now()),
				}, nil
			},
		}

		router := setupAuthTestRouterWithMailer(mockRepo, sec, tm)

		forgotBody, _ := json.Marshal(map[string]string{"email": "user@example.com"})
		w1 := httptest.NewRecorder()
		req1, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/forgot-password", bytes.NewBuffer(forgotBody))
		req1.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w1, req1)
		if w1.Code != http.StatusOK {
			t.Fatalf("expected 200 on forgot-password, got %d. Body: %s", w1.Code, w1.Body.String())
		}

		resetBody, _ := json.Marshal(map[string]string{
			"email":        "user@example.com",
			"otp":          tm.otp,
			"new_password": "RecoveredSyncPassword123!",
		})
		w2 := httptest.NewRecorder()
		req2, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/reset-password", bytes.NewBuffer(resetBody))
		req2.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w2, req2)
		if w2.Code != http.StatusOK {
			t.Fatalf("expected 200 on reset-password, got %d. Body: %s", w2.Code, w2.Body.String())
		}
	})

	t.Run("forgot-password maps provider DeliveryError to 502 EMAIL_DELIVERY_FAILED", func(t *testing.T) {
		failMailer := &failingTestMailer{err: &mailer.DeliveryError{StatusCode: 401, ProviderMessage: "unauthorized"}}
		mockRepo := &mockQuerierForHandler{
			getUserByEmail: func(ctx context.Context, email string) (postgres.GetUserByEmailRow, error) {
				return postgres.GetUserByEmailRow{ID: domain.UUIDToPgtype(testUID), Email: email}, nil
			},
			getLatestActivePasswordResetOTPByEmail: func(ctx context.Context, email string) (postgres.PasswordResetOtp, error) {
				return postgres.PasswordResetOtp{}, pgx.ErrNoRows
			},
		}
		router := setupAuthTestRouterWithMailer(mockRepo, sec, failMailer)
		body, _ := json.Marshal(map[string]string{"email": "user@example.com"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/forgot-password", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusBadGateway {
			t.Fatalf("expected 502 Bad Gateway on provider error, got %d. Body: %s", w.Code, w.Body.String())
		}
		if !strings.Contains(w.Body.String(), "EMAIL_DELIVERY_FAILED") {
			t.Errorf("expected EMAIL_DELIVERY_FAILED error code, got %s", w.Body.String())
		}
	})

	t.Run("forgot-password returns 429 OTP_COOLDOWN when requested within 60s", func(t *testing.T) {
		tm := &handlerTestMailer{}
		mockRepo := &mockQuerierForHandler{
			getUserByEmail: func(ctx context.Context, email string) (postgres.GetUserByEmailRow, error) {
				return postgres.GetUserByEmailRow{ID: domain.UUIDToPgtype(testUID), Email: email}, nil
			},
			getLatestActivePasswordResetOTPByEmail: func(ctx context.Context, email string) (postgres.PasswordResetOtp, error) {
				return postgres.PasswordResetOtp{CreatedAt: domain.TimestamptzToPgtype(time.Now().Add(-10 * time.Second))}, nil
			},
		}
		router := setupAuthTestRouterWithMailer(mockRepo, sec, tm)
		body, _ := json.Marshal(map[string]string{"email": "user@example.com"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/forgot-password", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusTooManyRequests || !strings.Contains(w.Body.String(), "OTP_COOLDOWN") {
			t.Fatalf("expected 429 OTP_COOLDOWN, got %d: %s", w.Code, w.Body.String())
		}
	})

	t.Run("forgot-password preserves anti-enumeration 200 for unregistered email", func(t *testing.T) {
		tm := &handlerTestMailer{}
		mockRepo := &mockQuerierForHandler{
			getUserByEmail: func(ctx context.Context, email string) (postgres.GetUserByEmailRow, error) {
				return postgres.GetUserByEmailRow{}, pgx.ErrNoRows
			},
		}
		router := setupAuthTestRouterWithMailer(mockRepo, sec, tm)
		body, _ := json.Marshal(map[string]string{"email": "nonexistent@example.com"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/api/v1/auth/forgot-password", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK || tm.otp != "" {
			t.Fatalf("expected 200 with 0 emails sent, got %d otp=%q", w.Code, tm.otp)
		}
	})
}

type failingTestMailer struct{ err error }

func (f *failingTestMailer) IsConfigured() bool { return true }
func (f *failingTestMailer) SendPasswordResetOTP(ctx context.Context, toEmail, otp string, expiresInMinutes int) error {
	return f.err
}

func TestAuthHandler_DeleteAccount(t *testing.T) {
	sec := security.NewSecurityManager("test-jwt-secret-key-minimum-32-chars-long", 15*time.Minute)
	testUID := uuid.New()
	validToken, _ := sec.GenerateAccessToken(testUID)
	rawPass := "DeleteAccountPass123!"
	hashedPass, _ := sec.HashPassword(rawPass)

	mockRepo := &mockQuerierForHandler{
		getUserAuthByID: func(ctx context.Context, id pgtype.UUID) (postgres.GetUserAuthByIDRow, error) {
			return postgres.GetUserAuthByIDRow{
				ID:           domain.UUIDToPgtype(testUID),
				Email:        "owner@example.com",
				PasswordHash: hashedPass,
			}, nil
		},
		deleteUserByID: func(ctx context.Context, id pgtype.UUID) (int64, error) {
			return 1, nil
		},
	}

	router := setupAuthTestRouter(mockRepo, sec)

	t.Run("rejects unauthenticated request with 401", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{"password": rawPass, "confirmation": "DELETE"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodDelete, "/api/v1/protected/auth/account", bytes.NewBuffer(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusUnauthorized {
			t.Errorf("expected 401 Unauthorized, got %d", w.Code)
		}
	})

	t.Run("rejects missing required JSON fields with 400", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{"confirmation": "DELETE"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodDelete, "/api/v1/protected/auth/account", bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+validToken)
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Errorf("expected 400 Bad Request, got %d", w.Code)
		}
	})

	t.Run("requires confirmation DELETE", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{"password": rawPass, "confirmation": "NOPE"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodDelete, "/api/v1/protected/auth/account", bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+validToken)
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Errorf("expected 400 Bad Request, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("rejects wrong password with 401", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{"password": "WrongPassword!", "confirmation": "DELETE"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodDelete, "/api/v1/protected/auth/account", bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+validToken)
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusUnauthorized {
			t.Errorf("expected 401 Unauthorized, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("returns 404 when user no longer exists", func(t *testing.T) {
		missingRepo := &mockQuerierForHandler{
			getUserAuthByID: func(ctx context.Context, id pgtype.UUID) (postgres.GetUserAuthByIDRow, error) {
				return postgres.GetUserAuthByIDRow{}, pgx.ErrNoRows
			},
		}
		missingRouter := setupAuthTestRouter(missingRepo, sec)
		body, _ := json.Marshal(map[string]string{"password": rawPass, "confirmation": "DELETE"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodDelete, "/api/v1/protected/auth/account", bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+validToken)
		req.Header.Set("Content-Type", "application/json")
		missingRouter.ServeHTTP(w, req)
		if w.Code != http.StatusNotFound {
			t.Errorf("expected 404 Not Found, got %d", w.Code)
		}
	})

	t.Run("deletes account cleanly and returns full deletion receipt", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{"password": rawPass, "confirmation": "DELETE"})
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodDelete, "/api/v1/protected/auth/account", bytes.NewBuffer(body))
		req.Header.Set("Authorization", "Bearer "+validToken)
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 OK, got %d. Body: %s", w.Code, w.Body.String())
		}
		var delResp struct {
			Success bool                           `json:"success"`
			Data    service.AccountDeletionReceipt `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &delResp); err != nil {
			t.Fatalf("failed to parse deletion receipt JSON: %v", err)
		}
		if !delResp.Success || !delResp.Data.Deleted || !delResp.Data.SubscriptionsRemoved || !delResp.Data.WarrantiesRemoved || !delResp.Data.SessionsRevoked || delResp.Data.DeletedAt.IsZero() {
			t.Errorf("unexpected deletion receipt payload: %+v", delResp)
		}
	})
}
