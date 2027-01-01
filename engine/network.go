package engine

import (
	"errors"
	"net"
	"net/url"
	"sort"
	"strings"
	"time"
)

const DefaultLANPort = 4319

// NetworkConfig stores user-configurable network exposure & public pairing URL settings
// so broad production/multi-device users can pair external or LAN AI models cleanly.
type NetworkConfig struct {
	PublicBaseURL string `json:"public_base_url,omitempty"`
	LANEnabled    bool   `json:"lan_enabled"`
	LANPort       int    `json:"lan_port,omitempty"`
}

// DetectLANIPs returns sorted non-loopback IPv4 addresses on the host, prioritizing RFC1918 LAN IPs.
func DetectLANIPs() []string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	seen := make(map[string]struct{})
	var privateIPs, otherIPs []string
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			var ip net.IP
			switch v := a.(type) {
			case *net.IPNet:
				ip = v.IP
			case *net.IPAddr:
				ip = v.IP
			}
			if ip == nil {
				continue
			}
			ip4 := ip.To4()
			if ip4 == nil || ip4.IsLoopback() || ip4.IsLinkLocalUnicast() || ip4.IsUnspecified() {
				continue
			}
			s := ip4.String()
			if _, ok := seen[s]; ok {
				continue
			}
			seen[s] = struct{}{}
			if ip4.IsPrivate() {
				privateIPs = append(privateIPs, s)
			} else {
				otherIPs = append(otherIPs, s)
			}
		}
	}
	sort.Strings(privateIPs)
	sort.Strings(otherIPs)
	return append(privateIPs, otherIPs...)
}

// NormalizePublicBaseURL validates and normalizes an optional public/reverse-proxy base URL.
func NormalizePublicBaseURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	if !strings.HasPrefix(strings.ToLower(trimmed), "http://") && !strings.HasPrefix(strings.ToLower(trimmed), "https://") {
		trimmed = "https://" + trimmed
	}
	u, err := url.Parse(trimmed)
	if err != nil || u.Hostname() == "" || u.User != nil || strings.ContainsAny(trimmed, "?#\\") {
		return "", errors.New("对外访问地址格式无效，不能包含凭据或查询参数")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", errors.New("对外访问地址仅支持 http:// 或 https://")
	}
	u.Path = strings.TrimRight(u.Path, "/")
	return strings.TrimRight(u.String(), "/"), nil
}

func (s *Store) GetNetworkConfig() NetworkConfig {
	s.mu.Lock()
	defer s.mu.Unlock()
	cfg := s.Network
	if cfg.LANPort <= 0 {
		cfg.LANPort = DefaultLANPort
	}
	return cfg
}

func (s *Store) UpdateNetworkConfig(next NetworkConfig, now time.Time) (NetworkConfig, error) {
	cleanURL, err := NormalizePublicBaseURL(next.PublicBaseURL)
	if err != nil {
		return NetworkConfig{}, err
	}
	port := next.LANPort
	if port == 0 {
		port = DefaultLANPort
	}
	if port < 1024 || port > 65535 {
		return NetworkConfig{}, errors.New("监听端口需在 1024～65535 之间")
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.Network = NetworkConfig{
		PublicBaseURL: cleanURL,
		LANEnabled:    next.LANEnabled,
		LANPort:       port,
	}
	s.appendAuditLocked("system", s.CurrentHumanID, "network_config_updated",
		"lan_enabled="+boolStr(next.LANEnabled)+" public_url="+cleanURL, now)
	_ = s.persistLocked(now)
	return s.Network, nil
}

func boolStr(v bool) string {
	if v {
		return "true"
	}
	return "false"
}
