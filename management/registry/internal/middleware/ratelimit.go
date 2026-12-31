package middleware

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// RateLimiter provides IP-based rate limiting using a sliding window.
type RateLimiter struct {
	mu      sync.Mutex
	windows map[string][]time.Time
	limit   int
	window  time.Duration
}

// NewRateLimiter creates a rate limiter that allows limit requests per window
// duration for each unique client IP.
func NewRateLimiter(limit int, window time.Duration) *RateLimiter {
	rl := &RateLimiter{
		windows: make(map[string][]time.Time),
		limit:   limit,
		window:  window,
	}
	go rl.cleanup()
	return rl
}

// cleanup periodically removes stale entries to prevent unbounded memory growth.
func (rl *RateLimiter) cleanup() {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		rl.mu.Lock()
		now := time.Now()
		for ip, timestamps := range rl.windows {
			valid := timestamps[:0]
			for _, t := range timestamps {
				if now.Sub(t) <= rl.window {
					valid = append(valid, t)
				}
			}
			if len(valid) == 0 {
				delete(rl.windows, ip)
			} else {
				rl.windows[ip] = valid
			}
		}
		rl.mu.Unlock()
	}
}

// allow checks whether the given IP is within the rate limit.
// Returns true if the request is allowed, false if it should be rejected.
func (rl *RateLimiter) allow(ip string) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	cutoff := now.Add(-rl.window)

	timestamps := rl.windows[ip]
	// Slide the window: keep only timestamps within the current window.
	valid := timestamps[:0]
	for _, t := range timestamps {
		if t.After(cutoff) {
			valid = append(valid, t)
		}
	}

	if len(valid) >= rl.limit {
		rl.windows[ip] = valid
		return false
	}

	rl.windows[ip] = append(valid, now)
	return true
}

// AllowKey checks the rate limit for an arbitrary caller-chosen key. Keys live
// in the same window map as client IPs, so callers must namespace them (e.g.
// "acct:admin:<username>") to keep them distinct from IP keys.
func (rl *RateLimiter) AllowKey(key string) bool {
	return rl.allow(key)
}

// Reset clears all tracked windows. Intended for use in tests so that a
// shared limiter does not leak state across test cases.
func (rl *RateLimiter) Reset() {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	rl.windows = make(map[string][]time.Time)
}

// Wrap returns middleware that rate-limits the wrapped handler by client IP.
func (rl *RateLimiter) Wrap(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ip := extractIP(r)
		if !rl.allow(ip) {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Retry-After", "60")
			w.WriteHeader(http.StatusTooManyRequests)
			w.Write([]byte(`{"error":"too many requests, please try again later"}`))
			return
		}
		next(w, r)
	}
}

// MaxBodyBytes wraps a handler so that request bodies larger than limit are
// rejected on read. Used to bound browser-facing auth POSTs.
func MaxBodyBytes(limit int64) func(http.HandlerFunc) http.HandlerFunc {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			r.Body = http.MaxBytesReader(w, r.Body, limit)
			next(w, r)
		}
	}
}

// ClientIP returns the client's real IP. X-Forwarded-For is only honored when
// the direct peer is loopback/private/link-local (a reverse proxy on the LAN);
// a public peer could forge the header and is ignored. When trusted, the
// rightmost X-Forwarded-For entry that is a valid non-private/loopback/
// link-local IP wins; if none qualifies, the peer IP is returned.
func ClientIP(r *http.Request) string {
	peer := remoteHost(r.RemoteAddr)
	if isTrustedPeer(peer) {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			parts := strings.Split(xff, ",")
			for i := len(parts) - 1; i >= 0; i-- {
				candidate := strings.TrimSpace(parts[i])
				if candidate == "" {
					continue
				}
				ip := net.ParseIP(candidate)
				if ip == nil {
					continue
				}
				if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() {
					continue
				}
				return candidate
			}
		}
	}
	return peer
}

// extractIP delegates to ClientIP.
func extractIP(r *http.Request) string {
	return ClientIP(r)
}

func remoteHost(remoteAddr string) string {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		return remoteAddr
	}
	return host
}

func isTrustedPeer(host string) bool {
	ip := net.ParseIP(host)
	if ip == nil {
		return false
	}
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast()
}
