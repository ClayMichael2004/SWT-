package middleware

import (
	"fmt"
	"math"
	"net/http"
	"strconv"
	"sync"
	"time"

	"swt-backend/pkg/response"

	"github.com/gin-gonic/gin"
)

const maxTrackedClients = 10000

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
	stopOnce     sync.Once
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
	rl.stopOnce.Do(func() {
		close(rl.stopChan)
	})
}

func (rl *RateLimiter) Allow(key string) (bool, float64) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	bucket, exists := rl.clients[key]
	if !exists {
		// Strictly bound maximum in-memory client buckets for 512 MB containers (CWE-400)
		if len(rl.clients) >= maxTrackedClients {
			for k, b := range rl.clients {
				if now.Sub(b.lastRefill) > 5*time.Minute {
					delete(rl.clients, k)
				}
				if len(rl.clients) < maxTrackedClients {
					break
				}
			}
			// If still at capacity under distributed flood, evict the oldest seen entry
			if len(rl.clients) >= maxTrackedClients {
				var oldestKey string
				var oldestTime time.Time
				first := true
				for k, b := range rl.clients {
					if first || b.lastRefill.Before(oldestTime) {
						oldestKey = k
						oldestTime = b.lastRefill
						first = false
					}
				}
				if oldestKey != "" {
					delete(rl.clients, oldestKey)
				}
			}
		}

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

func (rl *RateLimiter) RetryAfterSeconds(remainingTokens float64) int {
	if rl.rate <= 0 {
		return 1
	}
	needed := 1.0 - remainingTokens
	if needed <= 0 {
		return 1
	}
	secs := int(math.Ceil(needed / rl.rate))
	if secs < 1 {
		return 1
	}
	return secs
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
			c.Header("Retry-After", strconv.Itoa(rl.RetryAfterSeconds(remaining)))
			response.ErrorJSON(c, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED", "Too many requests. Please slow down.")
			return
		}

		c.Next()
	}
}
