package handler

import (
	"encoding/json"
	"fmt"
	"log"
	"mime"
	"net/http"
	"reflect"

	"gorm.io/gorm"

	"hive/registry/internal/config"
	"hive/registry/internal/mailer"
	"hive/registry/internal/middleware"
	"hive/registry/internal/model"
)

// Handler holds shared dependencies for all HTTP handlers.
type Handler struct {
	DB     *gorm.DB
	Config *config.Config
	Auth   *middleware.Auth
	Mailer *mailer.Mailer

	// Rate limiters, populated by RegisterRoutes. Exposed so tests can reset
	// their shared state between cases.
	loginRL         *middleware.RateLimiter
	registerRL      *middleware.RateLimiter
	forgotPwRL      *middleware.RateLimiter
	enrollRL        *middleware.RateLimiter
	loginAccountRL  *middleware.RateLimiter
	portalAccountRL *middleware.RateLimiter
}

// ResetRateLimiters clears the request windows of all rate limiters. Intended
// for tests where a single server instance is shared across many cases.
func (h *Handler) ResetRateLimiters() {
	if h.loginRL != nil {
		h.loginRL.Reset()
	}
	if h.registerRL != nil {
		h.registerRL.Reset()
	}
	if h.forgotPwRL != nil {
		h.forgotPwRL.Reset()
	}
	if h.enrollRL != nil {
		h.enrollRL.Reset()
	}
	if h.loginAccountRL != nil {
		h.loginAccountRL.Reset()
	}
	if h.portalAccountRL != nil {
		h.portalAccountRL.Reset()
	}
}

// requireJSON rejects browser-facing auth POSTs that do not declare a JSON
// body. Requiring application/json (with optional media-type parameters such
// as charset) forces a CORS preflight on cross-site fetch() and blocks simple
// text/plain form posts, closing the login-CSRF vector that content-type
// agnostic handlers allow.
func (h *Handler) requireJSON(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || mediaType != "application/json" {
			h.jsonErr(w, http.StatusUnsupportedMediaType, "Content-Type must be application/json")
			return
		}
		next(w, r)
	}
}

// HandleNotFound is the catch-all for unregistered paths. Registered as "/" so
// unknown paths return the same JSON error envelope instead of the mux's
// default text/plain 404. Because "/" is less specific than every method+path
// pattern, requests to a registered path with the wrong method fall through
// here too, returning 404 instead of ServeMux's text/plain 405 with an Allow
// header (which leaked which methods exist on a path).
func (h *Handler) HandleNotFound(w http.ResponseWriter, r *http.Request) {
	h.jsonErr(w, http.StatusNotFound, "not found")
}

func (h *Handler) jsonOK(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(nonNilSlice(v)); err != nil {
		log.Printf("jsonOK: encode error: %v", err)
	}
}

// nonNilSlice turns a nil slice into an empty slice of the same type so that it
// encodes as [] instead of null. Every list endpoint is declared `{array}` in
// the OpenAPI spec and clients index the response directly, so a null body is a
// contract violation: GET /admin/lines returned null on a fresh install and
// crashed the admin plans page with "Cannot read properties of null".
func nonNilSlice(v any) any {
	rv := reflect.ValueOf(v)
	if rv.Kind() == reflect.Slice && rv.IsNil() {
		return reflect.MakeSlice(rv.Type(), 0, 0).Interface()
	}
	return v
}

func (h *Handler) jsonErr(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	fmt.Fprintf(w, "{\"error\":%q}\n", msg)
}

// queryAllNodes returns all nodes with probe status via LEFT JOIN.
func (h *Handler) queryAllNodes() ([]model.Node, error) {
	var nodes []model.Node
	err := h.DB.Raw("SELECT " + model.NodeCols + " FROM nodes n LEFT JOIN node_status_checks nsc ON n.mac = nsc.mac ORDER BY n.hostname").Scan(&nodes).Error
	return nodes, err
}

// queryNodesByMACs queries nodes by MAC list.
func (h *Handler) queryNodesByMACs(macs []string) ([]model.Node, error) {
	if len(macs) == 0 {
		return nil, nil
	}
	var nodes []model.Node
	if err := h.DB.Raw("SELECT "+model.NodeCols+" FROM nodes n LEFT JOIN node_status_checks nsc ON n.mac = nsc.mac WHERE n.mac IN ? ORDER BY n.hostname", macs).Scan(&nodes).Error; err != nil {
		return nil, err
	}
	return nodes, nil
}
