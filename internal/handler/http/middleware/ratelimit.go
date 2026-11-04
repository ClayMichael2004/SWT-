package middleware

import (
	"fmt"
	"net/http"
	"sync"
	"time"

	"swt-backend/pkg/response"

	"github.com/gin-gonic/gin"
)

type clientBucket struct {
	tokens     float64
	lastRefill time.Time
}

type RateLimiter struct {
	mu           sync.Mutex
	rate         float64 // tokens added per second
	burst        float64 // maximum tokens in bucket
	clients      map[string]*clientBucket
	cleanupTimer *time.Ticker
	stopChan     chan struct{}
}

// NewRateLimiter creates a token bucket rate limiter
// requestsPerSec: sustained rate, burst: maximum burst allowance
func NewRateLimiter(requestsPerSec float64, burst float64) *RateLimiter {
	rl := &RateLimiter{
		rate:         requestsPerSec,
		burst:        burst,
		clients:      make(map[string]*clientBucket),
		cleanupTimer: time.NewTicker(5 * time.Minute),
		stopChan:     make(chan struct{}),
	}

	go rl.cleanupRoutine()
	return rl
}

func (rl *RateLimiter) cleanupRoutine() {
	for {
		select {
		case <-rl.cleanupTimer.C:
			rl.mu.Lock()
			now := time.Now()
			for key, bucket := range rl.clients {
				// Evict buckets idle for > 15 minutes
				if now.Sub(bucket.lastRefill) > 15*time.Minute {
					delete(rl.clients, key)
				}
			}
			rl.mu.Unlock()
		case <-rl.stopChan:
			rl.cleanupTimer.Stop()
			return
		}
	}
}

func (rl *RateLimiter) Stop() {
	close(rl.stopChan)
}

func (rl *RateLimiter) Allow(key string) (bool, float64) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	bucket, exists := rl.clients[key]
	if !exists {
		rl.clients[key] = &clientBucket{
			tokens:     rl.burst - 1,
			lastRefill: now,
		}
		return true, rl.burst - 1
	}

	// Refill tokens based on elapsed time
	elapsed := now.Sub(bucket.lastRefill).Seconds()
	bucket.tokens += elapsed * rl.rate
	if bucket.tokens > rl.burst {
		bucket.tokens = rl.burst
	}
	bucket.lastRefill = now

	if bucket.tokens >= 1.0 {
		bucket.tokens -= 1.0
		return true, bucket.tokens
	}

	return false, 0
}

// Middleware returns a Gin HandlerFunc enforcing rate limiting per UserID or IP
func (rl *RateLimiter) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		key := c.ClientIP()
		if uid, ok := GetUserIDFromContext(c); ok && uid.String() != "" {
			key = "usr_" + uid.String()
		}

		allowed, remaining := rl.Allow(key)
		c.Header("X-RateLimit-Limit", fmt.Sprintf("%.0f", rl.burst))
		c.Header("X-RateLimit-Remaining", fmt.Sprintf("%.0f", remaining))

		if !allowed {
			c.Header("Retry-After", "1")
			response.ErrorJSON(c, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED", "Too many requests. Please slow down.")
			return
		}

		c.Next()
	}
}
