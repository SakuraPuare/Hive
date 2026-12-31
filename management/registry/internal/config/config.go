package config

import (
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config holds all application configuration loaded from environment variables.
type Config struct {
	ListenAddr         string
	APISecret          string
	AdminAPISecret     string
	AdminUser          string
	AdminPass          string
	AdminSessionSecret string
	// GatewaySecretKey derives per-node gateway (mihomo) secrets. Empty falls
	// back to AdminSessionSecret so existing deployments keep their derivation.
	GatewaySecretKey    string
	AdminSessionTTL     time.Duration
	AdminCookieName     string
	CORSAllowedOrigins  []string
	AdminCookieSameSite http.SameSite
	XrayPath            string
	// CFPreferredHost is the Cloudflare 优选 endpoint written into subscription
	// configs as the TCP destination. TLS SNI and the WebSocket Host header keep
	// pointing at the node's own tunnel hostname, so Cloudflare still routes to
	// the right tunnel. Empty → clients connect to the node hostname directly.
	CFPreferredHost  string
	FRPServerAddr    string // public FRP host for admin SSH commands; empty disables
	PrometheusURL    string
	OTAArtifactDir   string
	OTARetentionDays int

	// DB
	MySQLHost     string
	MySQLPort     string
	MySQLUser     string
	MySQLPassword string
	MySQLDB       string
	DBMaxOpen     int
	DBMaxIdle     int

	// SMTP
	SMTPHost    string
	SMTPPort    string
	SMTPUser    string
	SMTPPass    string
	SMTPFrom    string
	MailEnabled bool

	// Referral
	ReferralRate int // 返利比例百分比，默认 10 表示 10%
}

// Load reads configuration from environment variables with sensible defaults.
func Load() *Config {
	maxOpen, _ := strconv.Atoi(Getenv("DB_MAX_OPEN", "10"))
	maxIdle, _ := strconv.Atoi(Getenv("DB_MAX_IDLE", "3"))
	referralRate, _ := strconv.Atoi(Getenv("REFERRAL_RATE", "10"))

	return &Config{
		ListenAddr:          listenAddr(Getenv("LISTEN_ADDR", ""), Getenv("PORT", "8080")),
		APISecret:           Getenv("API_SECRET", ""),
		AdminAPISecret:      Getenv("ADMIN_API_SECRET", ""),
		AdminUser:           Getenv("ADMIN_USER", "admin"),
		AdminPass:           Getenv("ADMIN_PASS", ""),
		AdminSessionSecret:  Getenv("ADMIN_SESSION_SECRET", ""),
		GatewaySecretKey:    Getenv("GATEWAY_SECRET_KEY", ""),
		AdminSessionTTL:     12 * time.Hour,
		AdminCookieName:     "hive_admin_session",
		CORSAllowedOrigins:  splitCSV(Getenv("CORS_ALLOW_ORIGINS", "")),
		AdminCookieSameSite: parseSameSite(Getenv("ADMIN_COOKIE_SAMESITE", "lax")),
		XrayPath:            Getenv("XRAY_PATH", "ray"),
		CFPreferredHost:     Getenv("CF_PREFERRED_HOST", ""),
		FRPServerAddr:       Getenv("FRP_SERVER_ADDR", ""),
		PrometheusURL:       Getenv("PROMETHEUS_URL", "http://127.0.0.1:4230"),
		OTAArtifactDir:      Getenv("OTA_ARTIFACT_DIR", "/var/lib/hive-registry/ota"),
		OTARetentionDays:    otaRetentionDays(Getenv("OTA_RETENTION_DAYS", "30")),

		MySQLHost:     Getenv("MYSQL_HOST", "127.0.0.1"),
		MySQLPort:     Getenv("MYSQL_PORT", "3306"),
		MySQLUser:     Getenv("MYSQL_USER", "hive"),
		MySQLPassword: Getenv("MYSQL_PASSWORD", ""),
		MySQLDB:       Getenv("MYSQL_DB", "hive_registry"),
		DBMaxOpen:     maxOpen,
		DBMaxIdle:     maxIdle,

		SMTPHost:    Getenv("SMTP_HOST", ""),
		SMTPPort:    Getenv("SMTP_PORT", "587"),
		SMTPUser:    Getenv("SMTP_USER", ""),
		SMTPPass:    Getenv("SMTP_PASS", ""),
		SMTPFrom:    Getenv("SMTP_FROM", ""),
		MailEnabled: Getenv("MAIL_ENABLED", "false") == "true",

		ReferralRate: referralRate,
	}
}

// Invalid retention settings disable artifact deletion instead of falling back
// to a potentially shorter retention period. Stale upload cleanup is independent.
func otaRetentionDays(value string) int {
	days, err := strconv.Atoi(value)
	if err != nil || days < 0 || days > 36500 {
		return 0
	}
	return days
}

// Getenv returns the environment variable value or a default.
func Getenv(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func splitCSV(v string) []string {
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		p := strings.TrimSpace(part)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

// listenAddr resolves the listen address from LISTEN_ADDR and PORT.
// LISTEN_ADDR takes precedence; if unset, falls back to ":PORT".
func listenAddr(addr, port string) string {
	if addr != "" {
		return addr
	}
	return ":" + port
}

func parseSameSite(v string) http.SameSite {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "none":
		return http.SameSiteNoneMode
	case "strict":
		return http.SameSiteStrictMode
	default:
		return http.SameSiteLaxMode
	}
}
