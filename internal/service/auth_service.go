package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net/mail"
	"strings"
	"sync"
	"time"

	"swt-backend/internal/domain"
	"swt-backend/internal/platform/mailer"
	"swt-backend/internal/platform/security"
	"swt-backend/internal/platform/storage"
	"swt-backend/internal/repository/postgres"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

var (
	ErrUserAlreadyExists          = errors.New("user with this email already exists")
	ErrInvalidCredentials         = errors.New("invalid email or password")
	ErrInvalidRefreshToken        = errors.New("invalid or expired refresh token")
	ErrInvalidOrExpiredOTP        = errors.New("invalid or expired verification code")
	ErrOTPTooManyAttempts         = errors.New("too many invalid code attempts; please request a new code")
	ErrOTPResendCooldown          = errors.New("please wait a moment before requesting another code")
	ErrEmailServiceUnavailable    = errors.New("email verification service is not configured")
	ErrAccountLocked              = errors.New("too many failed login attempts; please try again in 15 minutes or reset via email")
	ErrDeleteConfirmationRequired = errors.New("type DELETE to confirm permanent account deletion")
)

const (
	maxLoginFailuresBeforeLockout = 5
	loginLockoutDuration          = 15 * time.Minute
	maxLoginTrackEntries          = 5000
)

type loginAttemptState struct {
	count       int
	lockedUntil time.Time
	lastSeen    time.Time
}

type AuthService struct {
	repo          postgres.Querier
	txRunner      TxRunner
	secManager    *security.SecurityManager
	mailer        mailer.Mailer
	storage       storage.StorageProvider
	mu            sync.Mutex
	loginFailures map[string]loginAttemptState
}

func NewAuthService(repo postgres.Querier, secManager *security.SecurityManager) *AuthService {
	return &AuthService{
		repo:          repo,
		secManager:    secManager,
		mailer:        &mailer.NoopMailer{},
		loginFailures: make(map[string]loginAttemptState),
	}
}

func (s *AuthService) WithTxRunner(txRunner TxRunner) *AuthService {
	s.txRunner = txRunner
	return s
}

func (s *AuthService) WithMailer(m mailer.Mailer) *AuthService {
	if m != nil {
		s.mailer = m
	}
	return s
}

func (s *AuthService) WithStorage(st storage.StorageProvider) *AuthService {
	if st != nil {
		s.storage = st
	}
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
	FirstName string    `json:"first_name,omitempty"`
	LastName  string    `json:"last_name,omitempty"`
	Username  string    `json:"username,omitempty"`
	CreatedAt time.Time `json:"created_at"`
}

type AccountDeletionReceipt struct {
	Deleted              bool      `json:"deleted"`
	DeletedAt            time.Time `json:"deleted_at"`
	SubscriptionsRemoved bool      `json:"subscriptions_removed"`
	WarrantiesRemoved    bool      `json:"warranties_removed"`
	ReceiptsRemoved      int       `json:"receipts_removed"`
	SessionsRevoked      bool      `json:"sessions_revoked"`
}

func truncateField(v string, maxLen int) string {
	v = strings.TrimSpace(v)
	if len(v) > maxLen {
		return v[:maxLen]
	}
	return v
}

func (s *AuthService) isEmailLocked(email string, now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	state, ok := s.loginFailures[email]
	if !ok {
		return false
	}
	if !state.lockedUntil.IsZero() && now.Before(state.lockedUntil) {
		return true
	}
	if !state.lockedUntil.IsZero() && !now.Before(state.lockedUntil) {
		delete(s.loginFailures, email)
	}
	return false
}

func (s *AuthService) recordLoginFailure(email string, now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.loginFailures) >= maxLoginTrackEntries {
		for k, st := range s.loginFailures {
			if now.Sub(st.lastSeen) > loginLockoutDuration {
				delete(s.loginFailures, k)
			}
		}
		if len(s.loginFailures) >= maxLoginTrackEntries {
			for k := range s.loginFailures {
				delete(s.loginFailures, k)
				break
			}
		}
	}
	state := s.loginFailures[email]
	if now.Sub(state.lastSeen) > loginLockoutDuration {
		state.count = 0
		state.lockedUntil = time.Time{}
	}
	state.count++
	state.lastSeen = now
	if state.count >= maxLoginFailuresBeforeLockout {
		state.lockedUntil = now.Add(loginLockoutDuration)
	}
	s.loginFailures[email] = state
}

func (s *AuthService) clearLoginFailures(email string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.loginFailures, strings.ToLower(strings.TrimSpace(email)))
}

func (s *AuthService) Register(ctx context.Context, email, password, currency string) (*UserProfile, error) {
	return s.RegisterWithProfile(ctx, email, password, currency, "", "", "")
}

func (s *AuthService) RegisterWithProfile(ctx context.Context, email, password, currency, firstName, lastName, username string) (*UserProfile, error) {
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

	firstName = truncateField(firstName, 100)
	lastName = truncateField(lastName, 100)
	username = strings.ToLower(truncateField(username, 100))

	// Verify email is not already registered (case-insensitive)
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
		FirstName:    firstName,
		LastName:     lastName,
		Username:     username,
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
		FirstName: user.FirstName,
		LastName:  user.LastName,
		Username:  user.Username,
		CreatedAt: user.CreatedAt.Time,
	}, nil
}

func (s *AuthService) Login(ctx context.Context, email, password string) (*AuthTokens, *UserProfile, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	now := time.Now()
	if s.isEmailLocked(email, now) {
		return nil, nil, ErrAccountLocked
	}

	user, err := s.repo.GetUserByEmail(ctx, email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			// Defend against timing attacks: execute dummy Argon2id verification so duration matches
			_ = s.secManager.VerifyPassword(password, security.DummyArgon2idHash)
			s.recordLoginFailure(email, now)
			return nil, nil, ErrInvalidCredentials
		}
		return nil, nil, err
	}

	if err := s.secManager.VerifyPassword(password, user.PasswordHash); err != nil {
		s.recordLoginFailure(email, now)
		return nil, nil, ErrInvalidCredentials
	}

	tokens, err := s.issueTokenPair(ctx, uuid.UUID(user.ID.Bytes))
	if err != nil {
		return nil, nil, err
	}

	s.clearLoginFailures(email)

	profile := &UserProfile{
		ID:        uuid.UUID(user.ID.Bytes),
		Email:     user.Email,
		Currency:  user.Currency,
		FirstName: user.FirstName,
		LastName:  user.LastName,
		Username:  user.Username,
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

// RequestPasswordReset generates a single-use 6-digit OTP and emails it via the configured mailer.
// Returns nil when the email is unregistered so callers cannot enumerate existing accounts.
func (s *AuthService) RequestPasswordReset(ctx context.Context, email string) error {
	if s.mailer == nil || !s.mailer.IsConfigured() {
		return ErrEmailServiceUnavailable
	}

	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		return errors.New("email cannot be empty")
	}
	if _, err := mail.ParseAddress(email); err != nil || !strings.Contains(email, "@") {
		return errors.New("invalid email address format")
	}

	user, err := s.repo.GetUserByEmail(ctx, email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	}

	latest, errLatest := s.repo.GetLatestActivePasswordResetOTPByEmail(ctx, user.Email)
	if errLatest == nil && latest.CreatedAt.Valid && time.Since(latest.CreatedAt.Time) < 60*time.Second {
		return ErrOTPResendCooldown
	}
	if errLatest != nil && !errors.Is(errLatest, pgx.ErrNoRows) {
		return errLatest
	}

	otp, err := security.GenerateNumericOTP(6)
	if err != nil {
		return err
	}

	otpHash := s.secManager.HashOTP(user.Email, otp)
	expiresAt := time.Now().Add(10 * time.Minute)

	if err := s.repo.InvalidateActivePasswordResetOTPsByUser(ctx, user.ID); err != nil {
		return err
	}

	if _, err := s.repo.CreatePasswordResetOTP(ctx, postgres.CreatePasswordResetOTPParams{
		UserID:    user.ID,
		Email:     user.Email,
		OtpHash:   otpHash,
		ExpiresAt: domain.TimestamptzToPgtype(expiresAt),
	}); err != nil {
		return err
	}

	if err := s.mailer.SendPasswordResetOTP(ctx, user.Email, otp, 10); err != nil {
		_ = s.repo.InvalidateActivePasswordResetOTPsByUser(ctx, user.ID)
		return err
	}
	return nil
}

// ResetPasswordWithOTP verifies the single-use email OTP, updates the Argon2id password hash,
// revokes prior refresh tokens, and issues a fresh session inside a single transaction.
func (s *AuthService) ResetPasswordWithOTP(ctx context.Context, email, otp, newPassword string) (*AuthTokens, *UserProfile, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	otp = strings.TrimSpace(otp)
	if email == "" || len(otp) != 6 {
		return nil, nil, ErrInvalidOrExpiredOTP
	}
	for _, r := range otp {
		if r < '0' || r > '9' {
			return nil, nil, ErrInvalidOrExpiredOTP
		}
	}

	if len(newPassword) < 8 {
		return nil, nil, security.ErrPasswordTooShort
	}
	if len(newPassword) > 128 {
		return nil, nil, security.ErrPasswordTooLong
	}

	rec, err := s.repo.GetLatestActivePasswordResetOTPByEmail(ctx, email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, ErrInvalidOrExpiredOTP
		}
		return nil, nil, err
	}

	if rec.ConsumedAt.Valid || !rec.ExpiresAt.Valid || time.Now().After(rec.ExpiresAt.Time) || rec.Attempts >= 5 {
		return nil, nil, ErrInvalidOrExpiredOTP
	}

	if !s.secManager.VerifyOTPHash(email, otp, rec.OtpHash) {
		updatedAttempt, incErr := s.repo.IncrementPasswordResetOTPAttempts(ctx, rec.ID)
		if incErr == nil && updatedAttempt.Attempts >= 5 {
			return nil, nil, ErrOTPTooManyAttempts
		}
		return nil, nil, ErrInvalidOrExpiredOTP
	}

	newHash, err := s.secManager.HashPassword(newPassword)
	if err != nil {
		return nil, nil, err
	}

	userUUID := uuid.UUID(rec.UserID.Bytes)
	var newTokens *AuthTokens
	var profile *UserProfile

	txErr := s.runInTx(ctx, func(q postgres.Querier) error {
		if _, err := q.ConsumePasswordResetOTPIfValid(ctx, rec.ID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrInvalidOrExpiredOTP
			}
			return err
		}
		if err := q.UpdateUserPassword(ctx, postgres.UpdateUserPasswordParams{
			ID:           rec.UserID,
			PasswordHash: newHash,
		}); err != nil {
			return err
		}
		if err := q.RevokeAllUserRefreshTokens(ctx, rec.UserID); err != nil {
			return err
		}
		tokens, err := s.issueTokenPairWithRepo(ctx, q, userUUID)
		if err != nil {
			return err
		}
		userRow, err := q.GetUserByID(ctx, rec.UserID)
		if err != nil {
			return err
		}
		newTokens = tokens
		profile = &UserProfile{
			ID:        uuid.UUID(userRow.ID.Bytes),
			Email:     userRow.Email,
			Currency:  userRow.Currency,
			FirstName: userRow.FirstName,
			LastName:  userRow.LastName,
			Username:  userRow.Username,
			CreatedAt: userRow.CreatedAt.Time,
		}
		return nil
	})
	if txErr != nil {
		return nil, nil, txErr
	}

	s.clearLoginFailures(email)
	return newTokens, profile, nil
}

// DeleteAccount verifies user credentials and confirmation phrase, then permanently erases
// the user account, cascading subscriptions, warranties, tokens, OTPs, notification dedup keys,
// and owned receipt files in cloud object storage.
func (s *AuthService) DeleteAccount(ctx context.Context, userID uuid.UUID, password, confirmation string) (*AccountDeletionReceipt, error) {
	if userID == uuid.Nil {
		return nil, domain.ErrUnauthorized
	}
	if !strings.EqualFold(strings.TrimSpace(confirmation), "DELETE") {
		return nil, ErrDeleteConfirmationRequired
	}

	pgUID := domain.UUIDToPgtype(userID)
	user, err := s.repo.GetUserAuthByID(ctx, pgUID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, domain.ErrNotFound
		}
		return nil, err
	}

	if err := s.secManager.VerifyPassword(password, user.PasswordHash); err != nil {
		return nil, ErrInvalidCredentials
	}

	var receiptURLs []pgtype.Text
	txErr := s.runInTx(ctx, func(q postgres.Querier) error {
		urls, err := q.ListWarrantyReceiptURLsByUser(ctx, pgUID)
		if err != nil {
			return err
		}
		receiptURLs = urls

		if err := q.DeleteDispatchedNotificationsByUser(ctx, pgUID); err != nil {
			return err
		}

		deletedRows, err := q.DeleteUserByID(ctx, pgUID)
		if err != nil {
			return err
		}
		if deletedRows == 0 {
			return domain.ErrNotFound
		}
		return nil
	})
	if txErr != nil {
		return nil, txErr
	}

	s.clearLoginFailures(user.Email)

	receiptsRemoved := 0
	if s.storage != nil && len(receiptURLs) > 0 {
		expectedPrefix := fmt.Sprintf("receipts/%s/", userID.String())
		delCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		for _, rawURL := range receiptURLs {
			u := domain.PgtypeToText(rawURL)
			if u == "" || !strings.Contains(u, expectedPrefix) {
				continue
			}
			idx := strings.Index(u, expectedPrefix)
			key := u[idx:]
			if qIdx := strings.IndexAny(key, "?#"); qIdx != -1 {
				key = key[:qIdx]
			}
			if strings.Contains(key, "..") || !strings.HasPrefix(key, expectedPrefix) {
				continue
			}
			if err := s.storage.DeleteObject(delCtx, key); err != nil {
				log.Printf("[STORAGE WARN] Account deletion failed to delete receipt object %q: %v", key, err)
				continue
			}
			receiptsRemoved++
		}
	}

	return &AccountDeletionReceipt{
		Deleted:              true,
		DeletedAt:            time.Now().UTC(),
		SubscriptionsRemoved: true,
		WarrantiesRemoved:    true,
		ReceiptsRemoved:      receiptsRemoved,
		SessionsRevoked:      true,
	}, nil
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