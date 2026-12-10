package http_test

import (
	"context"

	"swt-backend/internal/repository/postgres"

	"github.com/jackc/pgx/v5/pgtype"
)

type mockQuerierForHandler struct {
	postgres.Querier
	consumePasswordResetOTPIfValid           func(ctx context.Context, id pgtype.UUID) (postgres.PasswordResetOtp, error)
	createPasswordResetOTP                   func(ctx context.Context, arg postgres.CreatePasswordResetOTPParams) (postgres.PasswordResetOtp, error)
	createRefreshToken                       func(ctx context.Context, arg postgres.CreateRefreshTokenParams) (postgres.RefreshToken, error)
	createSubscription                       func(ctx context.Context, arg postgres.CreateSubscriptionParams) (postgres.Subscription, error)
	createUser                               func(ctx context.Context, arg postgres.CreateUserParams) (postgres.CreateUserRow, error)
	createWarranty                           func(ctx context.Context, arg postgres.CreateWarrantyParams) (postgres.Warranty, error)
	deleteDispatchedNotificationsByUser      func(ctx context.Context, userID pgtype.UUID) error
	deleteSubscription                       func(ctx context.Context, arg postgres.DeleteSubscriptionParams) (int64, error)
	deleteUserByID                           func(ctx context.Context, id pgtype.UUID) (int64, error)
	deleteUserPushToken                      func(ctx context.Context, arg postgres.DeleteUserPushTokenParams) error
	deleteWarranty                           func(ctx context.Context, arg postgres.DeleteWarrantyParams) (int64, error)
	deleteWarrantyReturning                  func(ctx context.Context, arg postgres.DeleteWarrantyReturningParams) (pgtype.Text, error)
	getLatestActivePasswordResetOTPByEmail   func(ctx context.Context, email string) (postgres.PasswordResetOtp, error)
	getRefreshTokenByHash                    func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error)
	getSubscriptionByID                      func(ctx context.Context, arg postgres.GetSubscriptionByIDParams) (postgres.Subscription, error)
	getSubscriptionSummaryByUser             func(ctx context.Context, userID pgtype.UUID) ([]postgres.GetSubscriptionSummaryByUserRow, error)
	getUserAuthByID                          func(ctx context.Context, id pgtype.UUID) (postgres.GetUserAuthByIDRow, error)
	getUserByEmail                           func(ctx context.Context, lower string) (postgres.GetUserByEmailRow, error)
	getUserByID                              func(ctx context.Context, id pgtype.UUID) (postgres.GetUserByIDRow, error)
	getValidRefreshToken                     func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error)
	getWarrantyByID                          func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error)
	incrementPasswordResetOTPAttempts        func(ctx context.Context, id pgtype.UUID) (postgres.IncrementPasswordResetOTPAttemptsRow, error)
	invalidateActivePasswordResetOTPsByUser  func(ctx context.Context, userID pgtype.UUID) error
	listSubscriptionsByUser                  func(ctx context.Context, userID pgtype.UUID) ([]postgres.Subscription, error)
	listSubscriptionsByUserPaginated         func(ctx context.Context, arg postgres.ListSubscriptionsByUserPaginatedParams) ([]postgres.Subscription, error)
	listUserPushTokens                       func(ctx context.Context, userID pgtype.UUID) ([]string, error)
	listWarrantiesByUser                     func(ctx context.Context, userID pgtype.UUID) ([]postgres.Warranty, error)
	listWarrantiesByUserPaginated            func(ctx context.Context, arg postgres.ListWarrantiesByUserPaginatedParams) ([]postgres.Warranty, error)
	listWarrantyReceiptURLsByUser            func(ctx context.Context, userID pgtype.UUID) ([]pgtype.Text, error)
	revokeAllUserRefreshTokens               func(ctx context.Context, userID pgtype.UUID) error
	revokeRefreshToken                       func(ctx context.Context, tokenHash string) error
	revokeRefreshTokenIfValid                func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error)
	updateSubscription                       func(ctx context.Context, arg postgres.UpdateSubscriptionParams) (postgres.Subscription, error)
	updateUserPassword                       func(ctx context.Context, arg postgres.UpdateUserPasswordParams) error
	updateWarranty                           func(ctx context.Context, arg postgres.UpdateWarrantyParams) (postgres.Warranty, error)
	upsertUserPushToken                      func(ctx context.Context, arg postgres.UpsertUserPushTokenParams) (postgres.UserPushToken, error)
}

func (m *mockQuerierForHandler) ConsumePasswordResetOTPIfValid(ctx context.Context, id pgtype.UUID) (postgres.PasswordResetOtp, error) {
	if m.consumePasswordResetOTPIfValid != nil {
		return m.consumePasswordResetOTPIfValid(ctx, id)
	}
	return postgres.PasswordResetOtp{}, nil
}

func (m *mockQuerierForHandler) CreatePasswordResetOTP(ctx context.Context, arg postgres.CreatePasswordResetOTPParams) (postgres.PasswordResetOtp, error) {
	if m.createPasswordResetOTP != nil {
		return m.createPasswordResetOTP(ctx, arg)
	}
	return postgres.PasswordResetOtp{}, nil
}

func (m *mockQuerierForHandler) CreateRefreshToken(ctx context.Context, arg postgres.CreateRefreshTokenParams) (postgres.RefreshToken, error) {
	if m.createRefreshToken != nil {
		return m.createRefreshToken(ctx, arg)
	}
	return postgres.RefreshToken{}, nil
}

func (m *mockQuerierForHandler) CreateSubscription(ctx context.Context, arg postgres.CreateSubscriptionParams) (postgres.Subscription, error) {
	if m.createSubscription != nil {
		return m.createSubscription(ctx, arg)
	}
	return postgres.Subscription{}, nil
}

func (m *mockQuerierForHandler) CreateUser(ctx context.Context, arg postgres.CreateUserParams) (postgres.CreateUserRow, error) {
	if m.createUser != nil {
		return m.createUser(ctx, arg)
	}
	return postgres.CreateUserRow{}, nil
}

func (m *mockQuerierForHandler) CreateWarranty(ctx context.Context, arg postgres.CreateWarrantyParams) (postgres.Warranty, error) {
	if m.createWarranty != nil {
		return m.createWarranty(ctx, arg)
	}
	return postgres.Warranty{}, nil
}

func (m *mockQuerierForHandler) DeleteDispatchedNotificationsByUser(ctx context.Context, userID pgtype.UUID) error {
	if m.deleteDispatchedNotificationsByUser != nil {
		return m.deleteDispatchedNotificationsByUser(ctx, userID)
	}
	return nil
}

func (m *mockQuerierForHandler) DeleteSubscription(ctx context.Context, arg postgres.DeleteSubscriptionParams) (int64, error) {
	if m.deleteSubscription != nil {
		return m.deleteSubscription(ctx, arg)
	}
	return 1, nil
}

func (m *mockQuerierForHandler) DeleteUserByID(ctx context.Context, id pgtype.UUID) (int64, error) {
	if m.deleteUserByID != nil {
		return m.deleteUserByID(ctx, id)
	}
	return 1, nil
}

func (m *mockQuerierForHandler) DeleteUserPushToken(ctx context.Context, arg postgres.DeleteUserPushTokenParams) error {
	if m.deleteUserPushToken != nil {
		return m.deleteUserPushToken(ctx, arg)
	}
	return nil
}

func (m *mockQuerierForHandler) DeleteWarranty(ctx context.Context, arg postgres.DeleteWarrantyParams) (int64, error) {
	if m.deleteWarranty != nil {
		return m.deleteWarranty(ctx, arg)
	}
	return 1, nil
}

func (m *mockQuerierForHandler) DeleteWarrantyReturning(ctx context.Context, arg postgres.DeleteWarrantyReturningParams) (pgtype.Text, error) {
	if m.deleteWarrantyReturning != nil {
		return m.deleteWarrantyReturning(ctx, arg)
	}
	return pgtype.Text{}, nil
}

func (m *mockQuerierForHandler) GetLatestActivePasswordResetOTPByEmail(ctx context.Context, email string) (postgres.PasswordResetOtp, error) {
	if m.getLatestActivePasswordResetOTPByEmail != nil {
		return m.getLatestActivePasswordResetOTPByEmail(ctx, email)
	}
	return postgres.PasswordResetOtp{}, nil
}

func (m *mockQuerierForHandler) GetRefreshTokenByHash(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
	if m.getRefreshTokenByHash != nil {
		return m.getRefreshTokenByHash(ctx, tokenHash)
	}
	return postgres.RefreshToken{}, nil
}

func (m *mockQuerierForHandler) GetSubscriptionByID(ctx context.Context, arg postgres.GetSubscriptionByIDParams) (postgres.Subscription, error) {
	if m.getSubscriptionByID != nil {
		return m.getSubscriptionByID(ctx, arg)
	}
	return postgres.Subscription{}, nil
}

func (m *mockQuerierForHandler) GetSubscriptionSummaryByUser(ctx context.Context, userID pgtype.UUID) ([]postgres.GetSubscriptionSummaryByUserRow, error) {
	if m.getSubscriptionSummaryByUser != nil {
		return m.getSubscriptionSummaryByUser(ctx, userID)
	}
	return nil, nil
}

func (m *mockQuerierForHandler) GetUserAuthByID(ctx context.Context, id pgtype.UUID) (postgres.GetUserAuthByIDRow, error) {
	if m.getUserAuthByID != nil {
		return m.getUserAuthByID(ctx, id)
	}
	return postgres.GetUserAuthByIDRow{}, nil
}

func (m *mockQuerierForHandler) GetUserByEmail(ctx context.Context, lower string) (postgres.GetUserByEmailRow, error) {
	if m.getUserByEmail != nil {
		return m.getUserByEmail(ctx, lower)
	}
	return postgres.GetUserByEmailRow{}, nil
}

func (m *mockQuerierForHandler) GetUserByID(ctx context.Context, id pgtype.UUID) (postgres.GetUserByIDRow, error) {
	if m.getUserByID != nil {
		return m.getUserByID(ctx, id)
	}
	return postgres.GetUserByIDRow{}, nil
}

func (m *mockQuerierForHandler) GetValidRefreshToken(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
	if m.getValidRefreshToken != nil {
		return m.getValidRefreshToken(ctx, tokenHash)
	}
	return postgres.RefreshToken{}, nil
}

func (m *mockQuerierForHandler) GetWarrantyByID(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
	if m.getWarrantyByID != nil {
		return m.getWarrantyByID(ctx, arg)
	}
	return postgres.Warranty{}, nil
}

func (m *mockQuerierForHandler) IncrementPasswordResetOTPAttempts(ctx context.Context, id pgtype.UUID) (postgres.IncrementPasswordResetOTPAttemptsRow, error) {
	if m.incrementPasswordResetOTPAttempts != nil {
		return m.incrementPasswordResetOTPAttempts(ctx, id)
	}
	return postgres.IncrementPasswordResetOTPAttemptsRow{}, nil
}

func (m *mockQuerierForHandler) InvalidateActivePasswordResetOTPsByUser(ctx context.Context, userID pgtype.UUID) error {
	if m.invalidateActivePasswordResetOTPsByUser != nil {
		return m.invalidateActivePasswordResetOTPsByUser(ctx, userID)
	}
	return nil
}

func (m *mockQuerierForHandler) ListSubscriptionsByUser(ctx context.Context, userID pgtype.UUID) ([]postgres.Subscription, error) {
	if m.listSubscriptionsByUser != nil {
		return m.listSubscriptionsByUser(ctx, userID)
	}
	return nil, nil
}

func (m *mockQuerierForHandler) ListSubscriptionsByUserPaginated(ctx context.Context, arg postgres.ListSubscriptionsByUserPaginatedParams) ([]postgres.Subscription, error) {
	if m.listSubscriptionsByUserPaginated != nil {
		return m.listSubscriptionsByUserPaginated(ctx, arg)
	}
	return nil, nil
}

func (m *mockQuerierForHandler) ListUserPushTokens(ctx context.Context, userID pgtype.UUID) ([]string, error) {
	if m.listUserPushTokens != nil {
		return m.listUserPushTokens(ctx, userID)
	}
	return nil, nil
}

func (m *mockQuerierForHandler) ListWarrantiesByUser(ctx context.Context, userID pgtype.UUID) ([]postgres.Warranty, error) {
	if m.listWarrantiesByUser != nil {
		return m.listWarrantiesByUser(ctx, userID)
	}
	return nil, nil
}

func (m *mockQuerierForHandler) ListWarrantiesByUserPaginated(ctx context.Context, arg postgres.ListWarrantiesByUserPaginatedParams) ([]postgres.Warranty, error) {
	if m.listWarrantiesByUserPaginated != nil {
		return m.listWarrantiesByUserPaginated(ctx, arg)
	}
	return nil, nil
}

func (m *mockQuerierForHandler) ListWarrantyReceiptURLsByUser(ctx context.Context, userID pgtype.UUID) ([]pgtype.Text, error) {
	if m.listWarrantyReceiptURLsByUser != nil {
		return m.listWarrantyReceiptURLsByUser(ctx, userID)
	}
	return nil, nil
}

func (m *mockQuerierForHandler) RevokeAllUserRefreshTokens(ctx context.Context, userID pgtype.UUID) error {
	if m.revokeAllUserRefreshTokens != nil {
		return m.revokeAllUserRefreshTokens(ctx, userID)
	}
	return nil
}

func (m *mockQuerierForHandler) RevokeRefreshToken(ctx context.Context, tokenHash string) error {
	if m.revokeRefreshToken != nil {
		return m.revokeRefreshToken(ctx, tokenHash)
	}
	return nil
}

func (m *mockQuerierForHandler) RevokeRefreshTokenIfValid(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
	if m.revokeRefreshTokenIfValid != nil {
		return m.revokeRefreshTokenIfValid(ctx, tokenHash)
	}
	return postgres.RefreshToken{}, nil
}

func (m *mockQuerierForHandler) UpdateSubscription(ctx context.Context, arg postgres.UpdateSubscriptionParams) (postgres.Subscription, error) {
	if m.updateSubscription != nil {
		return m.updateSubscription(ctx, arg)
	}
	return postgres.Subscription{}, nil
}

func (m *mockQuerierForHandler) UpdateUserPassword(ctx context.Context, arg postgres.UpdateUserPasswordParams) error {
	if m.updateUserPassword != nil {
		return m.updateUserPassword(ctx, arg)
	}
	return nil
}

func (m *mockQuerierForHandler) UpdateWarranty(ctx context.Context, arg postgres.UpdateWarrantyParams) (postgres.Warranty, error) {
	if m.updateWarranty != nil {
		return m.updateWarranty(ctx, arg)
	}
	return postgres.Warranty{}, nil
}

func (m *mockQuerierForHandler) UpsertUserPushToken(ctx context.Context, arg postgres.UpsertUserPushTokenParams) (postgres.UserPushToken, error) {
	if m.upsertUserPushToken != nil {
		return m.upsertUserPushToken(ctx, arg)
	}
	return postgres.UserPushToken{}, nil
}
