package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	httpHandler "swt-backend/internal/handler/http"
	"swt-backend/internal/handler/http/middleware"
	"swt-backend/internal/platform/mailer"
	"swt-backend/internal/platform/notification"
	"swt-backend/internal/platform/security"
	"swt-backend/internal/platform/storage"
	"swt-backend/internal/platform/worker"
	"swt-backend/internal/repository/postgres"
	"swt-backend/internal/service"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	isRelease := os.Getenv("GIN_MODE") == "release"

	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		if isRelease {
			log.Fatal("FATAL: DATABASE_URL environment variable must be set in release mode")
		}
		dbURL = "postgres://postgres:postgres@localhost:5433/tracker_db?sslmode=disable"
		log.Println("[SECURITY WARNING] Running with development fallback DATABASE_URL. Do NOT use in production!")
	} else if isRelease && strings.Contains(dbURL, "sslmode=disable") {
		log.Println("[SECURITY WARNING] DATABASE_URL in release mode has sslmode=disable. Production should enforce encrypted TLS transport (sslmode=require or verify-full)")
	}

	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		if isRelease {
			log.Fatal("FATAL: JWT_SECRET environment variable must be set in release mode")
		}
		jwtSecret = "your-super-secret-jwt-key-minimum-32-chars-swt-vault"
		log.Println("[SECURITY WARNING] Running with development fallback JWT_SECRET. Do NOT use in production!")
	} else if isRelease && jwtSecret == "your-super-secret-jwt-key-minimum-32-chars-swt-vault" {
		log.Fatal("FATAL: Production cannot run with known insecure default JWT_SECRET (CWE-798)")
	}
	if len(jwtSecret) < 32 {
		log.Fatal("FATAL: JWT_SECRET must be at least 32 characters long for secure HS256 operation")
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// PostgreSQL connection pool tuned for Neon Free scale-to-zero and low memory
	poolConfig, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		log.Fatalf("Unable to parse DB config: %v", err)
	}
	poolConfig.MaxConns = 6
	poolConfig.MinConns = 0
	poolConfig.MaxConnIdleTime = 2 * time.Minute
	poolConfig.MaxConnLifetime = 30 * time.Minute
	poolConfig.HealthCheckPeriod = 2 * time.Minute
	poolConfig.ConnConfig.ConnectTimeout = 10 * time.Second

	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		log.Fatalf("Unable to connect to database: %v", err)
	}
	defer pool.Close()

	if err := pool.Ping(ctx); err != nil {
		log.Fatalf("Database ping failed: %v", err)
	}
	log.Println("Database connection pool established successfully")

	if err := ensureSchemaUpgrades(ctx, pool); err != nil {
		log.Printf("[DB WARN] Startup schema upgrade notice: %v", err)
	}

	// Storage & Notifications
	storageProvider := storage.NewStorageFromEnv()

	dispatchers := []notification.Dispatcher{
		notification.NewLoggerDispatcher(),
		notification.NewExpoPushDispatcher(os.Getenv("EXPO_PUSH_ENDPOINT"), os.Getenv("EXPO_ACCESS_TOKEN")),
	}
	if webhookURL := os.Getenv("NOTIFICATION_WEBHOOK_URL"); webhookURL != "" {
		dispatchers = append(dispatchers, notification.NewWebhookDispatcher(webhookURL))
	}
	var dispatcher notification.Dispatcher = notification.NewMultiDispatcher(dispatchers...)

	// Security & Services
	queries := postgres.New(pool)
	txRunner := service.NewPGXTxRunner(pool)
	mailProvider := mailer.NewMailerFromEnv()
	secManager := security.NewSecurityManager(jwtSecret, 15*time.Minute)
	authService := service.NewAuthService(queries, secManager).WithTxRunner(txRunner).WithMailer(mailProvider).WithStorage(storageProvider)
	subService := service.NewSubscriptionService(queries)
	warrantyService := service.NewWarrantyService(queries, storageProvider).WithTxRunner(txRunner)

	// HTTP Handlers
	authHandler := httpHandler.NewAuthHandler(authService)
	subHandler := httpHandler.NewSubscriptionHandler(subService)
	warrantyHandler := httpHandler.NewWarrantyHandler(warrantyService)

	// Rate Limiters:
	// 1. General IP Rate Limiter: 30 requests/sec, burst 60
	generalRateLimiter := middleware.NewRateLimiter(30, 60)
	defer generalRateLimiter.Stop()

	// 2. Strict Auth Rate Limiter: 10 requests/minute, burst 10 (mitigates brute-force & Argon2 CPU exhaustion)
	authRateLimiter := middleware.NewRateLimiter(10.0/60.0, 10)
	defer authRateLimiter.Stop()

	// 3. User Rate Limiter on Protected Routes: 20 requests/sec, burst 40 per user_id
	userRateLimiter := middleware.NewRateLimiter(20, 40)
	defer userRateLimiter.Stop()

	// Setup Gin Engine
	if isRelease {
		gin.SetMode(gin.ReleaseMode)
	}
	router := gin.New()

	// Defend against X-Forwarded-For IP spoofing while supporting Render's reverse proxy
	if trustedProxies := os.Getenv("TRUSTED_PROXIES"); trustedProxies != "" {
		proxies := strings.Split(trustedProxies, ",")
		for i := range proxies {
			proxies[i] = strings.TrimSpace(proxies[i])
		}
		_ = router.SetTrustedProxies(proxies)
	} else if os.Getenv("RENDER") == "true" {
		_ = router.SetTrustedProxies([]string{"10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "127.0.0.1/32"})
	} else {
		_ = router.SetTrustedProxies(nil)
	}

	router.Use(gin.Recovery())
	router.Use(gin.Logger())
	router.Use(middleware.MaxBodySizeMiddleware(1 << 20)) // 1 MB request body limit (mitigates memory exhaustion DoS)
	router.Use(middleware.SecurityHeadersMiddleware())

	// Configure CORS: explicit whitelist if configured, otherwise wildcard with credentials strictly disabled
	var allowedOrigins []string
	if originsEnv := os.Getenv("ALLOWED_ORIGINS"); originsEnv != "" {
		allowedOrigins = strings.Split(originsEnv, ",")
		for i := range allowedOrigins {
			allowedOrigins[i] = strings.TrimSpace(allowedOrigins[i])
		}
	}
	router.Use(middleware.CORSMiddleware(allowedOrigins...))
	router.Use(generalRateLimiter.Middleware())

	// Health check
	router.GET("/healthz", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":    "healthy",
			"timestamp": time.Now().UTC().Format(time.RFC3339),
			"version":   "1.0.0",
		})
	})

	// API v1 Routes
	v1 := router.Group("/api/v1")
	{
		// Public Auth routes protected by strict auth rate limiter
		auth := v1.Group("/auth")
		auth.Use(authRateLimiter.Middleware())
		{
			auth.POST("/register", authHandler.Register)
			auth.POST("/login", authHandler.Login)
			auth.POST("/refresh", authHandler.Refresh)
			auth.POST("/logout", authHandler.Logout)
			auth.POST("/forgot-password", authHandler.ForgotPassword)
			auth.POST("/reset-password", authHandler.ResetPassword)
		}

		// Protected Domain routes
		protected := v1.Group("")
		protected.Use(middleware.AuthMiddleware(secManager))
		protected.Use(userRateLimiter.Middleware())
		{
			protected.POST("/auth/logout-all", authHandler.LogoutAll)
			protected.POST("/auth/change-password", authHandler.ChangePassword)
			protected.DELETE("/auth/account", authHandler.DeleteAccount)
			protected.POST("/devices/push-token", authHandler.RegisterPushToken)
			protected.DELETE("/devices/push-token", authHandler.UnregisterPushToken)
			subHandler.RegisterRoutes(protected)
			warrantyHandler.RegisterRoutes(protected)
		}
	}

	// Background Lookahead Worker
	workerInterval := 24 * time.Hour
	if intervalStr := os.Getenv("WORKER_INTERVAL_HOURS"); intervalStr != "" {
		if h, err := strconv.Atoi(intervalStr); err == nil && h > 0 {
			workerInterval = time.Duration(h) * time.Hour
		}
	}
	lookaheadDays := int32(30)
	if daysStr := os.Getenv("WORKER_LOOKAHEAD_DAYS"); daysStr != "" {
		if d, err := strconv.Atoi(daysStr); err == nil && d > 0 {
			lookaheadDays = int32(d)
		}
	}

	renewalWorker := worker.NewRenewalWorker(queries, dispatcher, workerInterval, lookaheadDays)
	renewalWorker.Start(ctx)
	defer renewalWorker.Stop()

	// HTTP Server
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		log.Printf("SubTrack & Warranty (SWT) API server listening on :%s\n", port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Server listen failed: %v\n", err)
		}
	}()

	<-ctx.Done()
	log.Println("Shutting down server gracefully...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Fatalf("Server forced to shutdown: %v", err)
	}
	log.Println("Server exited cleanly")
}

// ensureSchemaUpgrades idempotently applies 000003 performance indexes and client_id columns on boot.
func ensureSchemaUpgrades(ctx context.Context, pool *pgxpool.Pool) error {
	upgradeCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	statements := []string{
		`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS client_id TEXT`,
		`ALTER TABLE warranties ADD COLUMN IF NOT EXISTS client_id TEXT`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_user_client_id ON subscriptions(user_id, client_id) WHERE client_id IS NOT NULL`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_warranties_user_client_id ON warranties(user_id, client_id) WHERE client_id IS NOT NULL`,
		`CREATE INDEX IF NOT EXISTS idx_subscriptions_active_remind_date ON subscriptions ((next_billing_date - reminder_days_before)) WHERE is_active = TRUE`,
		`CREATE INDEX IF NOT EXISTS idx_warranties_expiry_date ON warranties(expiry_date)`,
		`CREATE INDEX IF NOT EXISTS idx_refresh_tokens_active_user ON refresh_tokens(user_id) WHERE revoked_at IS NULL`,
		`CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON refresh_tokens(expires_at)`,
		`DO $$ BEGIN ALTER TABLE warranties ADD CONSTRAINT chk_warranties_expiry_gte_purchase CHECK (expiry_date >= purchase_date) NOT VALID; EXCEPTION WHEN duplicate_object THEN null; END $$`,
		`CREATE TABLE IF NOT EXISTS password_reset_otps (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, email VARCHAR(255) NOT NULL, otp_hash VARCHAR(64) NOT NULL, attempts INT NOT NULL DEFAULT 0, expires_at TIMESTAMPTZ NOT NULL, consumed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
		`CREATE INDEX IF NOT EXISTS idx_password_reset_otps_active_email ON password_reset_otps(email, created_at DESC) WHERE consumed_at IS NULL`,
		`CREATE INDEX IF NOT EXISTS idx_password_reset_otps_expires_at ON password_reset_otps(expires_at)`,
		`ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name VARCHAR(100) NOT NULL DEFAULT ''`,
		`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name VARCHAR(100) NOT NULL DEFAULT ''`,
		`ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(100) NOT NULL DEFAULT ''`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email))`,
	}

	var firstErr error
	for _, stmt := range statements {
		if _, err := pool.Exec(upgradeCtx, stmt); err != nil {
			log.Printf("[DB WARN] Schema upgrade statement notice: %v", err)
			if firstErr == nil {
				firstErr = err
			}
		}
	}
	return firstErr
}
