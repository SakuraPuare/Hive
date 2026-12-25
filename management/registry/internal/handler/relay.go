package handler

import (
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"hive/registry/internal/middleware"
	"hive/registry/internal/model"

	"gorm.io/gorm"
)

// RelayNodeInput is the create/update payload for admin-only relay nodes.
// All fields are optional pointers so PATCH can change one field at a time.
// When URL is provided, a vless:// share link seeds the other fields first.
type RelayNodeInput struct {
	Name    *string `json:"name"`
	UUID    *string `json:"uuid"`
	Server  *string `json:"server"`
	Port    *int    `json:"port"`
	SNI     *string `json:"sni"`
	Host    *string `json:"host"`
	Path    *string `json:"path"`
	Enabled *bool   `json:"enabled"`
	URL     *string `json:"url"`
}

// RelaySubscriptionTokenResponse is the admin-facing relay subscription token.
type RelaySubscriptionTokenResponse struct {
	Token string `json:"token"`
}

type relayFields struct {
	Name   string
	UUID   string
	Server string
	Port   int
	SNI    string
	Host   string
	Path   string
}

func parseRelayVLESSURL(raw string) (relayFields, error) {
	var out relayFields
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return out, fmt.Errorf("invalid VLESS link")
	}
	if !strings.EqualFold(u.Scheme, "vless") {
		return out, fmt.Errorf("link must use the vless:// scheme")
	}
	if u.User == nil {
		return out, fmt.Errorf("VLESS link is missing the UUID")
	}
	out.UUID = u.User.Username()
	out.Server = u.Hostname()
	if p := u.Port(); p != "" {
		port, err := strconv.Atoi(p)
		if err != nil {
			return out, fmt.Errorf("invalid port")
		}
		out.Port = port
	}
	q := u.Query()
	if typ := q.Get("type"); typ != "" && !strings.EqualFold(typ, "ws") {
		return out, fmt.Errorf("only VLESS websocket relays are supported")
	}
	if sec := q.Get("security"); sec != "" && !strings.EqualFold(sec, "tls") {
		return out, fmt.Errorf("relay must use TLS")
	}
	out.Name = strings.TrimSpace(u.Fragment)
	out.SNI = strings.TrimSpace(q.Get("sni"))
	out.Host = strings.TrimSpace(q.Get("host"))
	out.Path = strings.TrimSpace(q.Get("path"))
	if out.Path == "" {
		out.Path = "/"
	}
	return out, nil
}

func validateRelayNode(r model.RelayNode) error {
	if strings.TrimSpace(r.Name) == "" {
		return fmt.Errorf("name is required")
	}
	if len(r.Name) > 128 {
		return fmt.Errorf("name is too long")
	}
	if r.UUID == "" || len(r.UUID) > 64 || strings.ContainsAny(r.UUID, " \t\r\n/@?#") {
		return fmt.Errorf("uuid is required")
	}
	if r.Server == "" || len(r.Server) > 255 || strings.ContainsAny(r.Server, " \t\r\n/@?#") {
		return fmt.Errorf("server is required")
	}
	if r.Port < 1 || r.Port > 65535 {
		return fmt.Errorf("port must be between 1 and 65535")
	}
	if r.SNI == "" || len(r.SNI) > 255 || strings.ContainsAny(r.SNI, " \t\r\n/@?#") {
		return fmt.Errorf("sni is required")
	}
	if r.Host == "" || len(r.Host) > 255 || strings.ContainsAny(r.Host, " \t\r\n/@?#") {
		return fmt.Errorf("host is required")
	}
	if r.Path == "" || len(r.Path) > 255 || r.Path[0] != '/' || strings.ContainsAny(r.Path, " \t\r\n") {
		return fmt.Errorf("path must start with / and contain no whitespace")
	}
	return nil
}

func relayFromFields(f relayFields, enabled bool) model.RelayNode {
	if f.Port == 0 {
		f.Port = 443
	}
	if f.Host == "" {
		f.Host = f.SNI
	}
	if f.SNI == "" {
		f.SNI = f.Host
	}
	if f.Path == "" {
		f.Path = "/"
	}
	return model.RelayNode{
		Name:    strings.TrimSpace(f.Name),
		UUID:    strings.TrimSpace(f.UUID),
		Server:  strings.TrimSpace(f.Server),
		Port:    f.Port,
		SNI:     strings.TrimSpace(f.SNI),
		Host:    strings.TrimSpace(f.Host),
		Path:    strings.TrimSpace(f.Path),
		Enabled: enabled,
	}
}

func applyRelayInput(base model.RelayNode, in RelayNodeInput) (model.RelayNode, error) {
	if in.URL != nil && strings.TrimSpace(*in.URL) != "" {
		f, err := parseRelayVLESSURL(*in.URL)
		if err != nil {
			return base, err
		}
		if f.Name != "" {
			base.Name = f.Name
		}
		base.UUID = f.UUID
		base.Server = f.Server
		if f.Port != 0 {
			base.Port = f.Port
		}
		base.SNI = f.SNI
		base.Host = f.Host
		base.Path = f.Path
	}
	if in.Name != nil {
		base.Name = *in.Name
	}
	if in.UUID != nil {
		base.UUID = *in.UUID
	}
	if in.Server != nil {
		base.Server = *in.Server
	}
	if in.Port != nil {
		base.Port = *in.Port
	}
	if in.SNI != nil {
		base.SNI = *in.SNI
	}
	if in.Host != nil {
		base.Host = *in.Host
	}
	if in.Path != nil {
		base.Path = *in.Path
	}
	if in.Enabled != nil {
		base.Enabled = *in.Enabled
	}
	base.Name = strings.TrimSpace(base.Name)
	base.UUID = strings.TrimSpace(base.UUID)
	base.Server = strings.TrimSpace(base.Server)
	base.SNI = strings.TrimSpace(base.SNI)
	base.Host = strings.TrimSpace(base.Host)
	base.Path = strings.TrimSpace(base.Path)
	if base.Port == 0 {
		base.Port = 443
	}
	if base.Host == "" {
		base.Host = base.SNI
	}
	if base.SNI == "" {
		base.SNI = base.Host
	}
	if base.Path == "" {
		base.Path = "/"
	}
	if err := validateRelayNode(base); err != nil {
		return base, err
	}
	base.VLESSLink = relayVlessLink(base)
	return base, nil
}

func relayVlessLink(r model.RelayNode) string {
	if r.Server == "" || r.UUID == "" {
		return ""
	}
	host := r.Server
	if strings.Contains(host, ":") && !strings.HasPrefix(host, "[") {
		host = "[" + host + "]"
	}
	params := url.Values{}
	params.Set("type", "ws")
	params.Set("security", "tls")
	params.Set("encryption", "none")
	params.Set("sni", r.SNI)
	params.Set("host", r.Host)
	params.Set("path", r.Path)
	params.Set("insecure", "0")
	params.Set("allowInsecure", "0")
	return fmt.Sprintf("vless://%s@%s:%d?%s#%s", r.UUID, host, r.Port, params.Encode(), url.PathEscape(r.Name))
}

// relayClashPath turns the stored ws path into a YAML scalar for mihomo and
// the early-data size. A ?ed=N marker is represented by max-early-data
// instead of being duplicated in ws-opts.path.
func relayClashPath(raw string) (string, int) {
	raw = strings.TrimSpace(raw)
	early := 2560
	if raw == "" {
		return "/", early
	}
	if u, err := url.Parse(raw); err == nil && !u.IsAbs() {
		q := u.Query()
		if ed := q.Get("ed"); ed != "" {
			if n, err := strconv.Atoi(ed); err == nil && n > 0 && n <= 4096 {
				early = n
			}
		}
		q.Del("ed")
		base := u.Path
		if base == "" {
			base = "/"
		}
		if len(q) > 0 {
			base += "?" + q.Encode()
		}
		raw = base
	}
	return yamlStr(raw), early
}

func relayProxyEligible(r model.RelayNode) bool {
	return r.Enabled && r.Server != "" && r.UUID != ""
}

func relayProxies(relays []model.RelayNode) []clashProxy {
	proxies := make([]clashProxy, 0, len(relays))
	for _, r := range relays {
		if !relayProxyEligible(r) {
			continue
		}
		port := r.Port
		if port == 0 {
			port = 443
		}
		sni := r.SNI
		if sni == "" {
			sni = r.Host
		}
		host := r.Host
		if host == "" {
			host = sni
		}
		path, early := relayClashPath(r.Path)
		proxies = append(proxies, clashProxy{
			Name:      yamlStr(r.Name),
			Server:    r.Server,
			Host:      host,
			SNI:       sni,
			UUID:      r.UUID,
			Port:      port,
			Path:      path,
			EarlyData: early,
		})
	}
	return proxies
}

// HandleListRelayNodes handles GET /admin/relay-nodes.
// @Summary      获取中转节点列表
// @ID           AdminListRelayNodes
// @Description  返回仅管理员可见的中转节点
// @Tags         admin
// @Produce      json
// @Success      200 {array} model.RelayNode
// @Failure      500 {object} ErrorResponse
// @Router       /admin/relay-nodes [get]
func (h *Handler) HandleListRelayNodes(w http.ResponseWriter, r *http.Request) {
	relays := make([]model.RelayNode, 0)
	if err := h.DB.Raw("SELECT id, name, uuid, server, port, sni, host, path, enabled, created_at, updated_at FROM relay_nodes ORDER BY id").Scan(&relays).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	for i := range relays {
		relays[i].VLESSLink = relayVlessLink(relays[i])
	}
	h.jsonOK(w, relays)
}

// HandleCreateRelayNode handles POST /admin/relay-nodes.
// @Summary      创建中转节点
// @ID           AdminCreateRelayNode
// @Description  创建仅管理员可见的中转节点；可直接传 url 粘贴 VLESS 链接
// @Tags         admin
// @Accept       json
// @Produce      json
// @Param        body body RelayNodeInput true "中转节点"
// @Success      200 {object} model.RelayNode
// @Failure      400 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/relay-nodes [post]
func (h *Handler) HandleCreateRelayNode(w http.ResponseWriter, r *http.Request) {
	var in RelayNodeInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}
	base := model.RelayNode{Port: 443, Path: "/", Enabled: true}
	relay, err := applyRelayInput(base, in)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, err.Error())
		return
	}
	now := time.Now().UTC().Format(model.TimeLayout)
	relay.CreatedAt = now
	relay.UpdatedAt = now
	if err := h.DB.Exec(
		"INSERT INTO relay_nodes (name, uuid, server, port, sni, host, path, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		relay.Name, relay.UUID, relay.Server, relay.Port, relay.SNI, relay.Host, relay.Path, relay.Enabled, now, now,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	var id uint
	if err := h.DB.Raw("SELECT LAST_INSERT_ID()").Scan(&id).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	relay.ID = id
	relay.VLESSLink = relayVlessLink(relay)
	h.jsonOK(w, relay)
}

// HandleUpdateRelayNode handles PATCH /admin/relay-nodes/{id}.
// @Summary      更新中转节点
// @ID           AdminUpdateRelayNode
// @Description  更新仅管理员可见的中转节点字段
// @Tags         admin
// @Accept       json
// @Produce      json
// @Param        id path int true "中转节点 ID"
// @Param        body body RelayNodeInput true "要更新的字段"
// @Success      200 {object} model.RelayNode
// @Failure      400 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/relay-nodes/{id} [patch]
func (h *Handler) HandleUpdateRelayNode(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid id")
		return
	}
	var existing model.RelayNode
	if err := h.DB.Raw("SELECT id, name, uuid, server, port, sni, host, path, enabled, created_at, updated_at FROM relay_nodes WHERE id=?", id).Scan(&existing).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if existing.ID == 0 {
		h.jsonErr(w, http.StatusNotFound, "relay node not found")
		return
	}
	var in RelayNodeInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}
	relay, err := applyRelayInput(existing, in)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, err.Error())
		return
	}
	relay.UpdatedAt = time.Now().UTC().Format(model.TimeLayout)
	if err := h.DB.Exec(
		"UPDATE relay_nodes SET name=?, uuid=?, server=?, port=?, sni=?, host=?, path=?, enabled=?, updated_at=? WHERE id=?",
		relay.Name, relay.UUID, relay.Server, relay.Port, relay.SNI, relay.Host, relay.Path, relay.Enabled, relay.UpdatedAt, relay.ID,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	relay.VLESSLink = relayVlessLink(relay)
	h.jsonOK(w, relay)
}

// HandleDeleteRelayNode handles DELETE /admin/relay-nodes/{id}.
// @Summary      删除中转节点
// @ID           AdminDeleteRelayNode
// @Description  删除仅管理员可见的中转节点
// @Tags         admin
// @Produce      json
// @Param        id path int true "中转节点 ID"
// @Success      200 {object} StatusResponse
// @Failure      400 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/relay-nodes/{id} [delete]
func (h *Handler) HandleDeleteRelayNode(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid id")
		return
	}
	var rowsAffected int64
	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("DELETE FROM subscription_group_relays WHERE relay_id=?", id).Error; err != nil {
			return err
		}
		res := tx.Exec("DELETE FROM relay_nodes WHERE id=?", id)
		if res.Error != nil {
			return res.Error
		}
		rowsAffected = res.RowsAffected
		return nil
	}); err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if rowsAffected == 0 {
		h.jsonErr(w, http.StatusNotFound, "relay node not found")
		return
	}
	h.jsonOK(w, map[string]string{"status": "ok"})
}

func (h *Handler) relaySubscriptionToken() (string, error) {
	var token string
	if err := h.DB.Raw("SELECT token FROM relay_subscription WHERE id=1").Scan(&token).Error; err != nil {
		return "", err
	}
	if token != "" {
		return token, nil
	}
	token, err := generateToken()
	if err != nil {
		return "", err
	}
	now := time.Now().UTC().Format(model.TimeLayout)
	if err := h.DB.Exec(
		"INSERT INTO relay_subscription (id, token, updated_at) VALUES (1, ?, ?) ON DUPLICATE KEY UPDATE updated_at=updated_at",
		token, now,
	).Error; err != nil {
		return "", err
	}
	if err := h.DB.Raw("SELECT token FROM relay_subscription WHERE id=1").Scan(&token).Error; err != nil {
		return "", err
	}
	return token, nil
}

// HandleGetRelaySubscriptionToken handles GET /admin/relay-subscription.
// @Summary      获取中转订阅 Token
// @ID           AdminGetRelaySubscriptionToken
// @Description  返回管理员专用中转订阅链接的 token
// @Tags         admin
// @Produce      json
// @Success      200 {object} RelaySubscriptionTokenResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/relay-subscription [get]
func (h *Handler) HandleGetRelaySubscriptionToken(w http.ResponseWriter, r *http.Request) {
	token, err := h.relaySubscriptionToken()
	if err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, RelaySubscriptionTokenResponse{Token: token})
}

// HandleResetRelaySubscriptionToken handles POST /admin/relay-subscription/reset-token.
// @Summary      重置中转订阅 Token
// @ID           AdminResetRelaySubscriptionToken
// @Description  生成新的管理员中转订阅 token，旧链接立即失效
// @Tags         admin
// @Produce      json
// @Success      200 {object} RelaySubscriptionTokenResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/relay-subscription/reset-token [post]
func (h *Handler) HandleResetRelaySubscriptionToken(w http.ResponseWriter, r *http.Request) {
	token, err := generateToken()
	if err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "token: "+err.Error())
		return
	}
	now := time.Now().UTC().Format(model.TimeLayout)
	if err := h.DB.Exec(
		"INSERT INTO relay_subscription (id, token, updated_at) VALUES (1, ?, ?) ON DUPLICATE KEY UPDATE token=VALUES(token), updated_at=VALUES(updated_at)",
		token, now,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, RelaySubscriptionTokenResponse{Token: token})
}

// HandlePublicRelaySubscription handles GET /r/{token}.
// @Summary      获取管理员中转订阅
// @ID           PublicRelaySubscription
// @Description  使用管理员中转订阅 token 导出启用中的中转节点；格式协商与分组订阅一致。
// @Tags         subscription
// @Produce      plain
// @Param        token path string true "中转订阅 Token"
// @Param        format query string false "显式格式（优先于 User-Agent）；省略时自动识别，默认 clash" Enums(clash,vless)
// @Success      200 {string} string "Clash YAML or Base64 VLESS subscription"
// @Failure      400 {object} ErrorResponse
// @Failure      404 {string} string "Not Found"
// @Failure      500 {string} string "Internal Server Error"
// @Router       /r/{token} [get]
func (h *Handler) HandlePublicRelaySubscription(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Add("Vary", "User-Agent")
	query, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid subscription query")
		return
	}
	vless, err := negotiateSubscriptionFormat(query, r.UserAgent())
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, err.Error())
		return
	}
	middleware.SubscriptionRequestsTotal.WithLabelValues("relay").Inc()

	token := r.PathValue("token")
	if len(token) != 64 {
		http.NotFound(w, r)
		return
	}
	var stored string
	if err := h.DB.Raw("SELECT token FROM relay_subscription WHERE id=1").Scan(&stored).Error; err != nil {
		http.Error(w, "db error", http.StatusInternalServerError)
		return
	}
	if stored == "" || subtle.ConstantTimeCompare([]byte(token), []byte(stored)) != 1 {
		http.NotFound(w, r)
		return
	}
	var relays []model.RelayNode
	if err := h.DB.Raw("SELECT id, name, uuid, server, port, sni, host, path, enabled, created_at, updated_at FROM relay_nodes WHERE enabled=1 ORDER BY id").Scan(&relays).Error; err != nil {
		http.Error(w, "db error", http.StatusInternalServerError)
		return
	}
	if vless {
		links := make([]string, 0, len(relays))
		for _, relay := range relays {
			if link := relayVlessLink(relay); link != "" {
				links = append(links, link)
			}
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="hive-relay-nodes.txt"`)
		fmt.Fprint(w, base64.StdEncoding.EncodeToString([]byte(strings.Join(links, "\n"))))
		return
	}
	opts := h.clashRenderOptions("")
	opts.Direction = DirectionOverseas
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="hive-relay-nodes.yaml"`)
	fmt.Fprint(w, buildRelayClashYAML("Hive relays", relays, opts))
}
