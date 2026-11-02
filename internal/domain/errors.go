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
)
