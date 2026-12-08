# Multi-stage production build for SubTrack & WarrantyVault (SWT) API
FROM golang:1.26-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache git ca-certificates tzdata

# Cache Go modules layer
COPY go.mod go.sum ./
RUN go mod download && go mod verify

# Copy full source tree
COPY . .

# Compile optimized static binary (no CGO, stripped symbols)
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build \
    -trimpath \
    -ldflags="-s -w -extldflags '-static'" \
    -o /app/bin/swt-api \
    ./backend/cmd/api/main.go

# Minimal production runtime image
FROM alpine:3.21

# Install runtime dependencies for TLS and timezone resolution
RUN apk --no-cache add ca-certificates tzdata

# Create dedicated non-root user and group
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

WORKDIR /home/appuser

# Copy static binary from builder stage
COPY --from=builder /app/bin/swt-api /usr/local/bin/swt-api

# Secure ownership
USER appuser:appgroup

# Default application port
EXPOSE 8080

# Health check probe
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:8080/healthz || exit 1

ENTRYPOINT ["/usr/local/bin/swt-api"]
