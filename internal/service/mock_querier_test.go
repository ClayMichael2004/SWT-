package service_test

import (
	"context"

	"swt-backend/internal/repository/postgres"

	"github.com/jackc/pgx/v5/pgtype"
)

type MockQuerier struct {
	ClaimNotificationDispatchFunc                 func(ctx context.Context, dedupKey string) (string, error)
	ConsumePasswordResetOTPIfValidFunc            func(ctx context.Context, id pgtype.UUID) (postgres.PasswordResetOtp, error)
	CreatePasswordResetOTPFunc                    func(ctx context.Context, arg postgres.CreatePasswordResetOTPParams) (postgres.PasswordResetOtp, error)
	CreateRefreshTokenFunc                        func(ctx context.Context, arg postgres.CreateRefreshTokenParams) (postgres.RefreshToken, error)
	CreateSubscriptionFunc                        func(ctx context.Context, arg postgres.CreateSubscriptionParams) (postgres.Subscription, error)
	CreateUserFunc                                func(ctx context.Context, arg postgres.CreateUserParams) (postgres.CreateUserRow, error)
	CreateWarrantyFunc                            func(ctx context.Context, arg postgres.CreateWarrantyParams) (postgres.Warranty, error)
	DeleteDispatchedNotificationsByUserFunc       func(ctx context.Context, userID pgtype.UUID) error
	DeleteSubscriptionFunc                        func(ctx context.Context, arg postgres.DeleteSubscriptionParams) (int64, error)
	DeleteUserByIDFunc                            func(ctx context.Context, id pgtype.UUID) (int64, error)
	DeleteUserPushTokenFunc                       func(ctx context.Context, arg postgres.DeleteUserPushTokenParams) error
	DeleteWarrantyFunc                            func(ctx context.Context, arg postgres.DeleteWarrantyParams) (int64, error)
	DeleteWarrantyReturningFunc                   func(ctx context.Context, arg postgres.DeleteWarrantyReturningParams) (pgtype.Text, error)
	GetExpiringWarrantiesFunc                     func(ctx context.Context, daysAhead int32) ([]postgres.Warranty, error)
	GetExpiringWarrantiesWithUserFunc             func(ctx context.Context, daysAhead int32) ([]postgres.GetExpiringWarrantiesWithUserRow, error)
	GetLatestActivePasswordResetOTPByEmailFunc    func(ctx context.Context, email string) (postgres.PasswordResetOtp, error)
	GetRefreshTokenByHashFunc                     func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error)
	GetSubscriptionByIDFunc                       func(ctx context.Context, arg postgres.GetSubscriptionByIDParams) (postgres.Subscription, error)
	GetSubscriptionSummaryByUserFunc              func(ctx context.Context, userID pgtype.UUID) ([]postgres.GetSubscriptionSummaryByUserRow, error)
	GetUpcomingRenewalsFunc                      func(ctx context.Context) ([]postgres.Subscription, error)
	GetUpcomingRenewalsWithUserFunc              func(ctx context.Context) ([]postgres.GetUpcomingRenewalsWithUserRow, error)
	GetUserAuthByIDFunc                          func(ctx context.Context, id pgtype.UUID) (postgres.GetUserAuthByIDRow, error)
	GetUserByEmailFunc                           func(ctx context.Context, lower string) (postgres.GetUserByEmailRow, error)
	GetUserByIDFunc                              func(ctx context.Context, id pgtype.UUID) (postgres.GetUserByIDRow, error)
	GetValidRefreshTokenFunc                     func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error)
	GetWarrantyByIDFunc                          func(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error)
	IncrementPasswordResetOTPAttemptsFunc        func(ctx context.Context, id pgtype.UUID) (postgres.IncrementPasswordResetOTPAttemptsRow, error)
	InvalidateActivePasswordResetOTPsByUserFunc  func(ctx context.Context, userID pgtype.UUID) error
	ListSubscriptionsByUserFunc                  func(ctx context.Context, userID pgtype.UUID) ([]postgres.Subscription, error)
	ListSubscriptionsByUserPaginatedFunc         func(ctx context.Context, arg postgres.ListSubscriptionsByUserPaginatedParams) ([]postgres.Subscription, error)
	ListUserPushTokensFunc                       func(ctx context.Context, userID pgtype.UUID) ([]string, error)
	ListWarrantiesByUserFunc                     func(ctx context.Context, userID pgtype.UUID) ([]postgres.Warranty, error)
	ListWarrantiesByUserPaginatedFunc            func(ctx context.Context, arg postgres.ListWarrantiesByUserPaginatedParams) ([]postgres.Warranty, error)
	ListWarrantyReceiptURLsByUserFunc            func(ctx context.Context, userID pgtype.UUID) ([]pgtype.Text, error)
	PruneDispatchedNotificationsFunc             func(ctx context.Context) error
	PruneExpiredPasswordResetOTPsFunc            func(ctx context.Context) error
	PruneExpiredRefreshTokensFunc                func(ctx context.Context) error
	ReleaseNotificationDispatchFunc              func(ctx context.Context, dedupKey string) error
	RevokeAllUserRefreshTokensFunc               func(ctx context.Context, userID pgtype.UUID) error
	RevokeRefreshTokenFunc                       func(ctx context.Context, tokenHash string) error
	RevokeRefreshTokenIfValidFunc                func(ctx context.Context, tokenHash string) (postgres.RefreshToken, error)
	UpdateSubscriptionFunc                       func(ctx context.Context, arg postgres.UpdateSubscriptionParams) (postgres.Subscription, error)
	UpdateUserPasswordFunc                       func(ctx context.Context, arg postgres.UpdateUserPasswordParams) error
	UpdateWarrantyFunc                           func(ctx context.Context, arg postgres.UpdateWarrantyParams) (postgres.Warranty, error)
	UpsertUserPushTokenFunc                      func(ctx context.Context, arg postgres.UpsertUserPushTokenParams) (postgres.UserPushToken, error)
}

var _ postgres.Querier = (*MockQuerier)(nil)

func (m *MockQuerier) ClaimNotificationDispatch(ctx context.Context, dedupKey string) (string, error) {
	if m.ClaimNotificationDispatchFunc != nil {
		return m.ClaimNotificationDispatchFunc(ctx, dedupKey)
	}
	return dedupKey, nil
}

func (m *MockQuerier) ConsumePasswordResetOTPIfValid(ctx context.Context, id pgtype.UUID) (postgres.PasswordResetOtp, error) {
	if m.ConsumePasswordResetOTPIfValidFunc != nil {
		return m.ConsumePasswordResetOTPIfValidFunc(ctx, id)
	}
	return postgres.PasswordResetOtp{}, nil
}

func (m *MockQuerier) CreatePasswordResetOTP(ctx context.Context, arg postgres.CreatePasswordResetOTPParams) (postgres.PasswordResetOtp, error) {
	if m.CreatePasswordResetOTPFunc != nil {
		return m.CreatePasswordResetOTPFunc(ctx, arg)
	}
	return postgres.PasswordResetOtp{}, nil
}

func (m *MockQuerier) CreateRefreshToken(ctx context.Context, arg postgres.CreateRefreshTokenParams) (postgres.RefreshToken, error) {
	if m.CreateRefreshTokenFunc != nil {
		return m.CreateRefreshTokenFunc(ctx, arg)
	}
	return postgres.RefreshToken{}, nil
}

func (m *MockQuerier) CreateSubscription(ctx context.Context, arg postgres.CreateSubscriptionParams) (postgres.Subscription, error) {
	if m.CreateSubscriptionFunc != nil {
		return m.CreateSubscriptionFunc(ctx, arg)
	}
	return postgres.Subscription{}, nil
}

func (m *MockQuerier) CreateUser(ctx context.Context, arg postgres.CreateUserParams) (postgres.CreateUserRow, error) {
	if m.CreateUserFunc != nil {
		return m.CreateUserFunc(ctx, arg)
	}
	return postgres.CreateUserRow{}, nil
}

func (m *MockQuerier) CreateWarranty(ctx context.Context, arg postgres.CreateWarrantyParams) (postgres.Warranty, error) {
	if m.CreateWarrantyFunc != nil {
		return m.CreateWarrantyFunc(ctx, arg)
	}
	return postgres.Warranty{}, nil
}

func (m *MockQuerier) DeleteDispatchedNotificationsByUser(ctx context.Context, userID pgtype.UUID) error {
	if m.DeleteDispatchedNotificationsByUserFunc != nil {
		return m.DeleteDispatchedNotificationsByUserFunc(ctx, userID)
	}
	return nil
}

func (m *MockQuerier) DeleteSubscription(ctx context.Context, arg postgres.DeleteSubscriptionParams) (int64, error) {
	if m.DeleteSubscriptionFunc != nil {
		return m.DeleteSubscriptionFunc(ctx, arg)
	}
	return 1, nil
}

func (m *MockQuerier) DeleteUserByID(ctx context.Context, id pgtype.UUID) (int64, error) {
	if m.DeleteUserByIDFunc != nil {
		return m.DeleteUserByIDFunc(ctx, id)
	}
	return 1, nil
}

func (m *MockQuerier) DeleteUserPushToken(ctx context.Context, arg postgres.DeleteUserPushTokenParams) error {
	if m.DeleteUserPushTokenFunc != nil {
		return m.DeleteUserPushTokenFunc(ctx, arg)
	}
	return nil
}

func (m *MockQuerier) DeleteWarranty(ctx context.Context, arg postgres.DeleteWarrantyParams) (int64, error) {
	if m.DeleteWarrantyFunc != nil {
		return m.DeleteWarrantyFunc(ctx, arg)
	}
	return 1, nil
}

func (m *MockQuerier) DeleteWarrantyReturning(ctx context.Context, arg postgres.DeleteWarrantyReturningParams) (pgtype.Text, error) {
	if m.DeleteWarrantyReturningFunc != nil {
		return m.DeleteWarrantyReturningFunc(ctx, arg)
	}
	return pgtype.Text{}, nil
}

func (m *MockQuerier) GetExpiringWarranties(ctx context.Context, daysAhead int32) ([]postgres.Warranty, error) {
	if m.GetExpiringWarrantiesFunc != nil {
		return m.GetExpiringWarrantiesFunc(ctx, daysAhead)
	}
	return nil, nil
}

func (m *MockQuerier) GetExpiringWarrantiesWithUser(ctx context.Context, daysAhead int32) ([]postgres.GetExpiringWarrantiesWithUserRow, error) {
	if m.GetExpiringWarrantiesWithUserFunc != nil {
		return m.GetExpiringWarrantiesWithUserFunc(ctx, daysAhead)
	}
	return nil, nil
}

func (m *MockQuerier) GetLatestActivePasswordResetOTPByEmail(ctx context.Context, email string) (postgres.PasswordResetOtp, error) {
	if m.GetLatestActivePasswordResetOTPByEmailFunc != nil {
		return m.GetLatestActivePasswordResetOTPByEmailFunc(ctx, email)
	}
	return postgres.PasswordResetOtp{}, nil
}

func (m *MockQuerier) GetRefreshTokenByHash(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
	if m.GetRefreshTokenByHashFunc != nil {
		return m.GetRefreshTokenByHashFunc(ctx, tokenHash)
	}
	return postgres.RefreshToken{}, nil
}

func (m *MockQuerier) GetSubscriptionByID(ctx context.Context, arg postgres.GetSubscriptionByIDParams) (postgres.Subscription, error) {
	if m.GetSubscriptionByIDFunc != nil {
		return m.GetSubscriptionByIDFunc(ctx, arg)
	}
	return postgres.Subscription{}, nil
}

func (m *MockQuerier) GetSubscriptionSummaryByUser(ctx context.Context, userID pgtype.UUID) ([]postgres.GetSubscriptionSummaryByUserRow, error) {
	if m.GetSubscriptionSummaryByUserFunc != nil {
		return m.GetSubscriptionSummaryByUserFunc(ctx, userID)
	}
	return nil, nil
}

func (m *MockQuerier) GetUpcomingRenewals(ctx context.Context) ([]postgres.Subscription, error) {
	if m.GetUpcomingRenewalsFunc != nil {
		return m.GetUpcomingRenewalsFunc(ctx)
	}
	return nil, nil
}

func (m *MockQuerier) GetUpcomingRenewalsWithUser(ctx context.Context) ([]postgres.GetUpcomingRenewalsWithUserRow, error) {
	if m.GetUpcomingRenewalsWithUserFunc != nil {
		return m.GetUpcomingRenewalsWithUserFunc(ctx)
	}
	return nil, nil
}

func (m *MockQuerier) GetUserAuthByID(ctx context.Context, id pgtype.UUID) (postgres.GetUserAuthByIDRow, error) {
	if m.GetUserAuthByIDFunc != nil {
		return m.GetUserAuthByIDFunc(ctx, id)
	}
	return postgres.GetUserAuthByIDRow{}, nil
}

func (m *MockQuerier) GetUserByEmail(ctx context.Context, lower string) (postgres.GetUserByEmailRow, error) {
	if m.GetUserByEmailFunc != nil {
		return m.GetUserByEmailFunc(ctx, lower)
	}
	return postgres.GetUserByEmailRow{}, nil
}

func (m *MockQuerier) GetUserByID(ctx context.Context, id pgtype.UUID) (postgres.GetUserByIDRow, error) {
	if m.GetUserByIDFunc != nil {
		return m.GetUserByIDFunc(ctx, id)
	}
	return postgres.GetUserByIDRow{}, nil
}

func (m *MockQuerier) GetValidRefreshToken(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
	if m.GetValidRefreshTokenFunc != nil {
		return m.GetValidRefreshTokenFunc(ctx, tokenHash)
	}
	return postgres.RefreshToken{}, nil
}

func (m *MockQuerier) GetWarrantyByID(ctx context.Context, arg postgres.GetWarrantyByIDParams) (postgres.Warranty, error) {
	if m.GetWarrantyByIDFunc != nil {
		return m.GetWarrantyByIDFunc(ctx, arg)
	}
	return postgres.Warranty{}, nil
}

func (m *MockQuerier) IncrementPasswordResetOTPAttempts(ctx context.Context, id pgtype.UUID) (postgres.IncrementPasswordResetOTPAttemptsRow, error) {
	if m.IncrementPasswordResetOTPAttemptsFunc != nil {
		return m.IncrementPasswordResetOTPAttemptsFunc(ctx, id)
	}
	return postgres.IncrementPasswordResetOTPAttemptsRow{}, nil
}

func (m *MockQuerier) InvalidateActivePasswordResetOTPsByUser(ctx context.Context, userID pgtype.UUID) error {
	if m.InvalidateActivePasswordResetOTPsByUserFunc != nil {
		return m.InvalidateActivePasswordResetOTPsByUserFunc(ctx, userID)
	}
	return nil
}

func (m *MockQuerier) ListSubscriptionsByUser(ctx context.Context, userID pgtype.UUID) ([]postgres.Subscription, error) {
	if m.ListSubscriptionsByUserFunc != nil {
		return m.ListSubscriptionsByUserFunc(ctx, userID)
	}
	return nil, nil
}

func (m *MockQuerier) ListSubscriptionsByUserPaginated(ctx context.Context, arg postgres.ListSubscriptionsByUserPaginatedParams) ([]postgres.Subscription, error) {
	if m.ListSubscriptionsByUserPaginatedFunc != nil {
		return m.ListSubscriptionsByUserPaginatedFunc(ctx, arg)
	}
	return nil, nil
}

func (m *MockQuerier) ListUserPushTokens(ctx context.Context, userID pgtype.UUID) ([]string, error) {
	if m.ListUserPushTokensFunc != nil {
		return m.ListUserPushTokensFunc(ctx, userID)
	}
	return nil, nil
}

func (m *MockQuerier) ListWarrantiesByUser(ctx context.Context, userID pgtype.UUID) ([]postgres.Warranty, error) {
	if m.ListWarrantiesByUserFunc != nil {
		return m.ListWarrantiesByUserFunc(ctx, userID)
	}
	return nil, nil
}

func (m *MockQuerier) ListWarrantiesByUserPaginated(ctx context.Context, arg postgres.ListWarrantiesByUserPaginatedParams) ([]postgres.Warranty, error) {
	if m.ListWarrantiesByUserPaginatedFunc != nil {
		return m.ListWarrantiesByUserPaginatedFunc(ctx, arg)
	}
	return nil, nil
}

func (m *MockQuerier) ListWarrantyReceiptURLsByUser(ctx context.Context, userID pgtype.UUID) ([]pgtype.Text, error) {
	if m.ListWarrantyReceiptURLsByUserFunc != nil {
		return m.ListWarrantyReceiptURLsByUserFunc(ctx, userID)
	}
	return nil, nil
}

func (m *MockQuerier) PruneDispatchedNotifications(ctx context.Context) error {
	if m.PruneDispatchedNotificationsFunc != nil {
		return m.PruneDispatchedNotificationsFunc(ctx)
	}
	return nil
}

func (m *MockQuerier) PruneExpiredPasswordResetOTPs(ctx context.Context) error {
	if m.PruneExpiredPasswordResetOTPsFunc != nil {
		return m.PruneExpiredPasswordResetOTPsFunc(ctx)
	}
	return nil
}

func (m *MockQuerier) PruneExpiredRefreshTokens(ctx context.Context) error {
	if m.PruneExpiredRefreshTokensFunc != nil {
		return m.PruneExpiredRefreshTokensFunc(ctx)
	}
	return nil
}

func (m *MockQuerier) ReleaseNotificationDispatch(ctx context.Context, dedupKey string) error {
	if m.ReleaseNotificationDispatchFunc != nil {
		return m.ReleaseNotificationDispatchFunc(ctx, dedupKey)
	}
	return nil
}

func (m *MockQuerier) RevokeAllUserRefreshTokens(ctx context.Context, userID pgtype.UUID) error {
	if m.RevokeAllUserRefreshTokensFunc != nil {
		return m.RevokeAllUserRefreshTokensFunc(ctx, userID)
	}
	return nil
}

func (m *MockQuerier) RevokeRefreshToken(ctx context.Context, tokenHash string) error {
	if m.RevokeRefreshTokenFunc != nil {
		return m.RevokeRefreshTokenFunc(ctx, tokenHash)
	}
	return nil
}

func (m *MockQuerier) RevokeRefreshTokenIfValid(ctx context.Context, tokenHash string) (postgres.RefreshToken, error) {
	if m.RevokeRefreshTokenIfValidFunc != nil {
		return m.RevokeRefreshTokenIfValidFunc(ctx, tokenHash)
	}
	return postgres.RefreshToken{}, nil
}

func (m *MockQuerier) UpdateSubscription(ctx context.Context, arg postgres.UpdateSubscriptionParams) (postgres.Subscription, error) {
	if m.UpdateSubscriptionFunc != nil {
		return m.UpdateSubscriptionFunc(ctx, arg)
	}
	return postgres.Subscription{}, nil
}

func (m *MockQuerier) UpdateUserPassword(ctx context.Context, arg postgres.UpdateUserPasswordParams) error {
	if m.UpdateUserPasswordFunc != nil {
		return m.UpdateUserPasswordFunc(ctx, arg)
	}
	return nil
}

func (m *MockQuerier) UpdateWarranty(ctx context.Context, arg postgres.UpdateWarrantyParams) (postgres.Warranty, error) {
	if m.UpdateWarrantyFunc != nil {
		return m.UpdateWarrantyFunc(ctx, arg)
	}
	return postgres.Warranty{}, nil
}

func (m *MockQuerier) UpsertUserPushToken(ctx context.Context, arg postgres.UpsertUserPushTokenParams) (postgres.UserPushToken, error) {
	if m.UpsertUserPushTokenFunc != nil {
		return m.UpsertUserPushTokenFunc(ctx, arg)
	}
	return postgres.UserPushToken{}, nil
}
