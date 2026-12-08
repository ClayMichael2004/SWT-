package domain

import "errors"

var (
	ErrNotFound            = errors.New("resource not found")
	ErrUnauthorized        = errors.New("unauthorized access")
	ErrForbidden           = errors.New("access forbidden")
	ErrInvalidInput        = errors.New("invalid input data")
	ErrUserAlreadyExists   = errors.New("user with this email already exists")
	ErrInvalidCredentials  = errors.New("invalid email or password")
	ErrInvalidRefreshToken = errors.New("invalid or expired refresh token")
	ErrInvalidBillingCycle = errors.New("invalid billing cycle: must be weekly, monthly, quarterly, or yearly")
	ErrInvalidCurrency     = errors.New("invalid currency code: must be a 3-letter ISO-4217 code")
	ErrInvalidDateRange    = errors.New("expiry date cannot be before purchase date")
	ErrInvalidContentType  = errors.New("unsupported file content type for receipt upload")
	ErrEmptyRequiredField  = errors.New("required field cannot be empty")
	ErrInvalidReceiptURL   = errors.New("invalid receipt URL: unsafe scheme or invalid format")
	ErrInvalidSupportURL   = errors.New("invalid support URL: unsafe scheme or invalid format")
	ErrInvalidAmount       = errors.New("amount must be a positive number up to 1,000,000,000")
	ErrInvalidPrice        = errors.New("price must be between 0 and 1,000,000,000")
	ErrInvalidReminderTime = errors.New("invalid reminder time: expected HH:MM in 24-hour format")
	ErrInvalidPushToken    = errors.New("invalid Expo push token format")
)
