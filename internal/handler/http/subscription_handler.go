package http

import (
	"errors"
	"net/http"
	"strconv"

	"swt-backend/internal/domain"
	"swt-backend/internal/handler/http/middleware"
	"swt-backend/internal/service"
	"swt-backend/pkg/response"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type SubscriptionHandler struct {
	subService *service.SubscriptionService
}

func NewSubscriptionHandler(subService *service.SubscriptionService) *SubscriptionHandler {
	return &SubscriptionHandler{subService: subService}
}

func (h *SubscriptionHandler) RegisterRoutes(rg *gin.RouterGroup) {
	subs := rg.Group("/subscriptions")
	{
		subs.POST("", h.Create)
		subs.GET("", h.List)
		subs.GET("/summary", h.Summary)
		subs.GET("/:id", h.GetByID)
		subs.PATCH("/:id", h.Update)
		subs.DELETE("/:id", h.Delete)
	}
}

func (h *SubscriptionHandler) Create(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	var req service.CreateSubscriptionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	sub, err := h.subService.CreateSubscription(c.Request.Context(), userID, req)
	if err != nil {
		if errors.Is(err, domain.ErrInvalidBillingCycle) ||
			errors.Is(err, domain.ErrInvalidCurrency) ||
			errors.Is(err, domain.ErrInvalidAmount) ||
			errors.Is(err, domain.ErrInvalidReminderTime) ||
			errors.Is(err, domain.ErrEmptyRequiredField) {
			response.BadRequest(c, err.Error())
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusCreated, sub)
}

func (h *SubscriptionHandler) List(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	limitStr := c.Query("limit")
	offsetStr := c.Query("offset")
	if limitStr != "" || offsetStr != "" {
		limit := int32(50)
		offset := int32(0)
		if limitStr != "" {
			parsedLimit, err := strconv.Atoi(limitStr)
			if err != nil || parsedLimit <= 0 {
				response.BadRequest(c, "Invalid limit parameter")
				return
			}
			limit = int32(parsedLimit)
		}
		if offsetStr != "" {
			parsedOffset, err := strconv.Atoi(offsetStr)
			if err != nil || parsedOffset < 0 {
				response.BadRequest(c, "Invalid offset parameter")
				return
			}
			offset = int32(parsedOffset)
		}
		subs, err := h.subService.ListSubscriptionsByUserPaginated(c.Request.Context(), userID, limit, offset)
		if err != nil {
			response.Internal(c)
			return
		}
		response.JSON(c, http.StatusOK, subs)
		return
	}

	subs, err := h.subService.ListSubscriptionsByUser(c.Request.Context(), userID)
	if err != nil {
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, subs)
}

func (h *SubscriptionHandler) Summary(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	subs, err := h.subService.ListSubscriptionsByUser(c.Request.Context(), userID)
	if err != nil {
		response.Internal(c)
		return
	}

	summary := h.subService.CalculateSummary(subs)
	response.JSON(c, http.StatusOK, summary)
}

func (h *SubscriptionHandler) GetByID(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	subID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.BadRequest(c, "Invalid subscription ID format")
		return
	}

	sub, err := h.subService.GetSubscriptionByID(c.Request.Context(), userID, subID)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			response.NotFound(c, "Subscription not found")
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, sub)
}

func (h *SubscriptionHandler) Update(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	subID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.BadRequest(c, "Invalid subscription ID format")
		return
	}

	var req service.UpdateSubscriptionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	sub, err := h.subService.UpdateSubscription(c.Request.Context(), userID, subID, req)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			response.NotFound(c, "Subscription not found")
			return
		}
		if errors.Is(err, domain.ErrInvalidBillingCycle) ||
			errors.Is(err, domain.ErrInvalidCurrency) ||
			errors.Is(err, domain.ErrInvalidAmount) ||
			errors.Is(err, domain.ErrInvalidReminderTime) ||
			errors.Is(err, domain.ErrEmptyRequiredField) {
			response.BadRequest(c, err.Error())
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, sub)
}

func (h *SubscriptionHandler) Delete(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	subID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.BadRequest(c, "Invalid subscription ID format")
		return
	}

	err = h.subService.DeleteSubscription(c.Request.Context(), userID, subID)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			response.NotFound(c, "Subscription not found")
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, gin.H{"deleted": true, "id": subID})
}
