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

type WarrantyHandler struct {
	warrantyService *service.WarrantyService
}

func NewWarrantyHandler(warrantyService *service.WarrantyService) *WarrantyHandler {
	return &WarrantyHandler{warrantyService: warrantyService}
}

func (h *WarrantyHandler) RegisterRoutes(rg *gin.RouterGroup) {
	warranties := rg.Group("/warranties")
	{
		warranties.POST("", h.Create)
		warranties.GET("", h.List)
		warranties.POST("/presigned-upload", h.PresignedUpload)
		warranties.GET("/:id", h.GetByID)
		warranties.PATCH("/:id", h.Update)
		warranties.DELETE("/:id", h.Delete)
	}
}

type PresignedUploadRequest struct {
	Filename    string `json:"filename" binding:"required"`
	ContentType string `json:"content_type" binding:"required"`
}

func (h *WarrantyHandler) Create(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	var req service.CreateWarrantyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	w, err := h.warrantyService.CreateWarranty(c.Request.Context(), userID, req)
	if err != nil {
		if errors.Is(err, domain.ErrInvalidDateRange) ||
			errors.Is(err, domain.ErrEmptyRequiredField) ||
			errors.Is(err, domain.ErrInvalidReceiptURL) ||
			errors.Is(err, domain.ErrInvalidSupportURL) ||
			errors.Is(err, domain.ErrInvalidPrice) ||
			errors.Is(err, domain.ErrInvalidReminderTime) ||
			errors.Is(err, domain.ErrInvalidInput) {
			response.BadRequest(c, err.Error())
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusCreated, w)
}

func (h *WarrantyHandler) List(c *gin.Context) {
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
		warranties, err := h.warrantyService.ListWarrantiesByUserPaginated(c.Request.Context(), userID, limit, offset)
		if err != nil {
			response.Internal(c)
			return
		}
		response.JSON(c, http.StatusOK, warranties)
		return
	}

	warranties, err := h.warrantyService.ListWarrantiesByUser(c.Request.Context(), userID)
	if err != nil {
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, warranties)
}

func (h *WarrantyHandler) PresignedUpload(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	var req PresignedUploadRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	uploadData, err := h.warrantyService.GeneratePresignedUpload(c.Request.Context(), userID, req.Filename, req.ContentType)
	if err != nil {
		if errors.Is(err, domain.ErrInvalidContentType) {
			response.BadRequest(c, err.Error())
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, uploadData)
}

func (h *WarrantyHandler) GetByID(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	wID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.BadRequest(c, "Invalid warranty ID format")
		return
	}

	w, err := h.warrantyService.GetWarrantyByID(c.Request.Context(), userID, wID)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			response.NotFound(c, "Warranty not found")
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, w)
}

func (h *WarrantyHandler) Update(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	wID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.BadRequest(c, "Invalid warranty ID format")
		return
	}

	var req service.UpdateWarrantyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	w, err := h.warrantyService.UpdateWarranty(c.Request.Context(), userID, wID, req)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			response.NotFound(c, "Warranty not found")
			return
		}
		if errors.Is(err, domain.ErrInvalidDateRange) ||
			errors.Is(err, domain.ErrEmptyRequiredField) ||
			errors.Is(err, domain.ErrInvalidReceiptURL) ||
			errors.Is(err, domain.ErrInvalidSupportURL) ||
			errors.Is(err, domain.ErrInvalidPrice) ||
			errors.Is(err, domain.ErrInvalidReminderTime) ||
			errors.Is(err, domain.ErrInvalidInput) {
			response.BadRequest(c, err.Error())
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, w)
}

func (h *WarrantyHandler) Delete(c *gin.Context) {
	userID, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		response.Unauthorized(c, "Authentication required")
		return
	}

	wID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		response.BadRequest(c, "Invalid warranty ID format")
		return
	}

	err = h.warrantyService.DeleteWarranty(c.Request.Context(), userID, wID)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			response.NotFound(c, "Warranty not found")
			return
		}
		response.Internal(c)
		return
	}

	response.JSON(c, http.StatusOK, gin.H{"deleted": true, "id": wID})
}
