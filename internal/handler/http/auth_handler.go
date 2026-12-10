package http

import (
	"errors"
	"log"
	"net/http"

	"swt-backend/internal/domain"
	"swt-backend/internal/handler/http/middleware"
	"swt-backend/internal/platform/mailer"
	"swt-backend/internal/platform/security"
	"swt-backend/internal/service"
	"swt-backend/pkg/response"

	"github.com/gin-gonic/gin"
)

type AuthHandler struct {
	authService *service.AuthService
}

func NewAuthHandler(authService *service.AuthService) *AuthHandler {
	return &AuthHandler{authService: authService}
}

type RegisterRequest struct {
	Email     string `json:"email" binding:"required,email,max=255"`
	Password  string `json:"password" binding:"required,min=8,max=128"`
	Currency  string `json:"currency" binding:"omitempty,len=3"`
	FirstName string `json:"first_name" binding:"omitempty,max=100"`
	LastName  string `json:"last_name" binding:"omitempty,max=100"`
	Username  string `json:"username" binding:"omitempty,max=100"`
}

type DeleteAccountRequest struct {
	Password     string `json:"password" binding:"required,max=128"`
	Confirmation string `json:"confirmation" binding:"required,max=16"`
}

type LoginRequest struct {
	Email    string `json:"email" binding:"required,email,max=255"`
	Password string `json:"password" binding:"required,max=128"`
}

type RefreshRequest struct {
	RefreshToken string `json:"refresh_token" binding:"required,max=256"`
}

type ChangePasswordRequest struct {
	CurrentPassword string `json:"current_password" binding:"required,max=128"`
	NewPassword     string `json:"new_password" binding:"required,min=8,max=128"`
}

type PushTokenRequest struct {
	ExpoPushToken string `json:"expo_push_token" binding:"required,max=255"`
	Platform      string `json:"platform" binding:"omitempty,max=16"`
}

type ForgotPasswordRequest struct {
	Email string `json:"email" binding:"required,email,max=255"`
}

type ResetPasswordRequest struct {
	Email       string `json:"email" binding:"required,email,max=255"`
	OTP         string `json:"otp" binding:"required,len=6"`
	NewPassword string `json:"new_password" binding:"required,min=8,max=128"`
}

func (h *AuthHandler) Register(c *gin.Context) {
	var req RegisterRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	user, err := h.authService.RegisterWithProfile(
		c.Request.Context(),
		req.Email,
		req.Password,
		req.Currency,
		req.FirstName,
		req.LastName,
		req.Username,
	)
	if err != nil {
		if errors.Is(err, service.ErrUserAlreadyExists) {
			response.ErrorJSON(c, http.StatusConflict, "USER_EXISTS", err.Error())
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusCreated, user)
}

func (h *AuthHandler) Login(c *gin.Context) {
	var req LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	tokens, user, err := h.authService.Login(c.Request.Context(), req.Email, req.Password)
	if err != nil {
		if errors.Is(err, service.ErrAccountLocked) {
			response.ErrorJSON(c, http.StatusTooManyRequests, "ACCOUNT_LOCKED", err.Error())
			return
		}
		if errors.Is(err, service.ErrInvalidCredentials) {
			response.Unauthorized(c, "Invalid email or password")
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, gin.H{
		"user":   user,
		"tokens": tokens,
	})
}

func (h *AuthHandler) Refresh(c *gin.Context) {
	var req RefreshRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	tokens, err := h.authService.RefreshToken(c.Request.Context(), req.RefreshToken)
	if err != nil {
		response.Unauthorized(c, "Refresh token is expired or revoked")
		return
	}

	response.JSON(c, http.StatusOK, tokens)
}

func (h *AuthHandler) Logout(c *gin.Context) {
	var req RefreshRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	if err := h.authService.Logout(c.Request.Context(), req.RefreshToken); err != nil {
		response.Unauthorized(c, "Failed to revoke token")
		return
	}

	response.JSON(c, http.StatusOK, gin.H{"logged_out": true})
}

func (h *AuthHandler) LogoutAll(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	if err := h.authService.LogoutAll(c.Request.Context(), userID); err != nil {
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, gin.H{"logged_out_all": true})
}

func (h *AuthHandler) ChangePassword(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	var req ChangePasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	err := h.authService.ChangePassword(c.Request.Context(), userID, req.CurrentPassword, req.NewPassword)
	if err != nil {
		if errors.Is(err, service.ErrInvalidCredentials) {
			response.Unauthorized(c, "Current password is incorrect")
			return
		}
		if errors.Is(err, security.ErrPasswordTooShort) || errors.Is(err, security.ErrPasswordTooLong) {
			response.BadRequest(c, err.Error())
			return
		}
		if errors.Is(err, domain.ErrNotFound) {
			response.NotFound(c, "User not found")
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, gin.H{"password_updated": true})
}

func (h *AuthHandler) RegisterPushToken(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	var req PushTokenRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	if err := h.authService.RegisterPushToken(c.Request.Context(), userID, req.ExpoPushToken, req.Platform); err != nil {
		if errors.Is(err, domain.ErrInvalidPushToken) {
			response.BadRequest(c, err.Error())
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, gin.H{"registered": true})
}

func (h *AuthHandler) UnregisterPushToken(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	var req PushTokenRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	if err := h.authService.UnregisterPushToken(c.Request.Context(), userID, req.ExpoPushToken); err != nil {
		if errors.Is(err, domain.ErrInvalidPushToken) {
			response.BadRequest(c, err.Error())
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, gin.H{"unregistered": true})
}

func (h *AuthHandler) ForgotPassword(c *gin.Context) {
	var req ForgotPasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	err := h.authService.RequestPasswordReset(c.Request.Context(), req.Email)
	if err != nil {
		if errors.Is(err, service.ErrEmailServiceUnavailable) {
			response.ErrorJSON(c, http.StatusServiceUnavailable, "EMAIL_NOT_CONFIGURED", "Email verification is not configured on the server yet.")
			return
		}
		if errors.Is(err, service.ErrOTPResendCooldown) {
			response.ErrorJSON(c, http.StatusTooManyRequests, "OTP_COOLDOWN", err.Error())
			return
		}
		log.Printf("[AUTH ERROR] forgot-password failed: %v", err)
		if errors.Is(err, mailer.ErrEmailDeliveryFailed) {
			response.ErrorJSON(c, http.StatusBadGateway, "EMAIL_DELIVERY_FAILED", "Could not send verification email right now. Please try again shortly.")
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, gin.H{
		"sent":    true,
		"message": "If an account exists for that email, we sent a 6-digit code.",
	})
}

func (h *AuthHandler) ResetPassword(c *gin.Context) {
	var req ResetPasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	tokens, user, err := h.authService.ResetPasswordWithOTP(c.Request.Context(), req.Email, req.OTP, req.NewPassword)
	if err != nil {
		if errors.Is(err, service.ErrOTPTooManyAttempts) {
			response.ErrorJSON(c, http.StatusTooManyRequests, "OTP_TOO_MANY_ATTEMPTS", err.Error())
			return
		}
		if errors.Is(err, service.ErrInvalidOrExpiredOTP) {
			response.ErrorJSON(c, http.StatusBadRequest, "INVALID_OTP", err.Error())
			return
		}
		if errors.Is(err, security.ErrPasswordTooShort) || errors.Is(err, security.ErrPasswordTooLong) {
			response.BadRequest(c, err.Error())
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, gin.H{
		"user":   user,
		"tokens": tokens,
	})
}

func (h *AuthHandler) DeleteAccount(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	var req DeleteAccountRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	receipt, err := h.authService.DeleteAccount(c.Request.Context(), userID, req.Password, req.Confirmation)
	if err != nil {
		if errors.Is(err, service.ErrDeleteConfirmationRequired) {
			response.BadRequest(c, err.Error())
			return
		}
		if errors.Is(err, service.ErrInvalidCredentials) {
			response.Unauthorized(c, "Incorrect password or PIN verification")
			return
		}
		if errors.Is(err, domain.ErrNotFound) {
			response.NotFound(c, "Account not found")
			return
		}
		log.Printf("[AUTH ERROR] delete-account failed: %v", err)
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, receipt)
}