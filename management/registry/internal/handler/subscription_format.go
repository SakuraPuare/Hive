package handler

import (
	"fmt"
	"net/url"
	"strings"
)

// negotiateSubscriptionFormat only selects the representation, never access.
// An explicit format wins; only known VLESS clients opt out of the default
// Clash/Mihomo YAML. UA matching does not imply native sing-box JSON support.
func negotiateSubscriptionFormat(query url.Values, userAgent string) (vless bool, err error) {
	if formats, explicit := query["format"]; explicit {
		if len(formats) == 1 {
			switch formats[0] {
			case "clash":
				return false, nil
			case "vless":
				return true, nil
			}
		}
		return false, fmt.Errorf("format must be exactly one of clash or vless")
	}

	// Match UA product names, not arbitrary substrings such as "not-v2rayN".
	for product := range strings.FieldsSeq(userAgent) {
		name, _, _ := strings.Cut(product, "/")
		if strings.EqualFold(name, "v2rayN") || strings.EqualFold(name, "v2rayNG") {
			return true, nil
		}
	}
	return false, nil
}
