package main

import (
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os/exec"
	"strconv"
	"strings"
	"sync"

	"council-social/engine"
)

type networkRuntime struct {
	mu                sync.Mutex
	primaryHost       string
	primaryAddr       string
	publicURLOverride string
	lanListener       net.Listener
	lanServer         *http.Server
	lanListenAddr     string
	lanRequestedPort  int
	lanError          string
	tunnelCmd         *exec.Cmd
	tunnelURL         string
	tunnelProvider    string
	tunnelError       string
}

func isLoopbackBindHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(strings.Trim(host, "[]")))
	if h == "" {
		return false
	}
	if h == "127.0.0.1" || h == "localhost" || h == "::1" {
		return true
	}
	if ip := net.ParseIP(h); ip != nil {
		return ip.IsLoopback()
	}
	return false
}

func (srv *Server) applyLANListener(handler http.Handler, cfg engine.NetworkConfig) {
	if srv.net == nil {
		return
	}
	srv.net.mu.Lock()
	defer srv.net.mu.Unlock()

	primaryExternal := !isLoopbackBindHost(srv.net.primaryHost)
	if primaryExternal || !cfg.LANEnabled {
		if srv.net.lanServer != nil {
			_ = srv.net.lanServer.Close()
			srv.net.lanServer = nil
		}
		if srv.net.lanListener != nil {
			_ = srv.net.lanListener.Close()
			srv.net.lanListener = nil
		}
		srv.net.lanListenAddr = ""
		srv.net.lanError = ""
		return
	}

	port := cfg.LANPort
	if port <= 0 {
		port = engine.DefaultLANPort
	}
	if srv.net.lanListener != nil && srv.net.lanRequestedPort == port {
		srv.net.lanError = ""
		return
	}
	if srv.net.lanServer != nil {
		_ = srv.net.lanServer.Close()
		srv.net.lanServer = nil
		srv.net.lanListener = nil
		srv.net.lanListenAddr = ""
		srv.net.lanRequestedPort = 0
	}

	// Try preferred port first; if occupied (e.g. another instance or dev preview holds 4319),
	// automatically fall back to nearby free ports and finally an OS-assigned ephemeral port.
	var candidates []string
	candidates = append(candidates, fmt.Sprintf("0.0.0.0:%d", port))
	for offset := 1; offset <= 10; offset++ {
		if port+offset <= 65535 {
			candidates = append(candidates, fmt.Sprintf("0.0.0.0:%d", port+offset))
		}
	}
	candidates = append(candidates, "0.0.0.0:0")

	var ln net.Listener
	var lastErr error
	for _, addr := range candidates {
		l, err := net.Listen("tcp4", addr)
		if err == nil {
			ln = l
			break
		}
		lastErr = err
	}
	if ln == nil {
		srv.net.lanError = fmt.Sprintf("开启局域网监听 0.0.0.0:%d 失败: %v", port, lastErr)
		return
	}
	httpSrv := &http.Server{Handler: handler}
	srv.net.lanListener = ln
	srv.net.lanServer = httpSrv
	srv.net.lanListenAddr = ln.Addr().String()
	srv.net.lanRequestedPort = port
	srv.net.lanError = ""
	go func() {
		_ = httpSrv.Serve(ln)
	}()
}

var (
	tunnelBinaryOnce  sync.Once
	tunnelBinaryAvail bool
)

func cachedTunnelAvailable() bool {
	tunnelBinaryOnce.Do(func() {
		tunnelBinaryAvail = findSSHBinary() != "" || findCloudflaredBinary() != ""
	})
	return tunnelBinaryAvail
}

func (srv *Server) networkStatus() map[string]any {
	cfg := srv.store.GetNetworkConfig()
	lanIPs := engine.DetectLANIPs()
	if lanIPs == nil {
		lanIPs = []string{}
	}

	var primaryHost, primaryAddr, override, lanAddr, lanErr, tunnelURL, tunnelProv, tunnelErr string
	var lanListening, primaryExternal, tunnelRunning bool
	if srv.net != nil {
		srv.net.mu.Lock()
		primaryHost = srv.net.primaryHost
		primaryAddr = srv.net.primaryAddr
		override = srv.net.publicURLOverride
		lanAddr = srv.net.lanListenAddr
		lanErr = srv.net.lanError
		lanListening = srv.net.lanListener != nil
		primaryExternal = !isLoopbackBindHost(primaryHost)
		tunnelURL = srv.net.tunnelURL
		tunnelProv = srv.net.tunnelProvider
		tunnelErr = srv.net.tunnelError
		tunnelRunning = srv.net.tunnelCmd != nil && srv.net.tunnelURL != ""
		srv.net.mu.Unlock()
	} else {
		primaryHost = "127.0.0.1"
		primaryAddr = "127.0.0.1:4319"
	}

	lanPort := cfg.LANPort
	if lanPort <= 0 {
		lanPort = engine.DefaultLANPort
	}
	if lanAddr != "" {
		if _, pStr, err := net.SplitHostPort(lanAddr); err == nil {
			if pNum, convErr := strconv.Atoi(pStr); convErr == nil && pNum > 0 {
				lanPort = pNum
			}
		}
	}
	effective := srv.effectiveBaseURL("", "", "")
	tunnelAvailable := cachedTunnelAvailable()
	return map[string]any{
		"primary_host":          primaryHost,
		"primary_listen_addr":   primaryAddr,
		"primary_external":      primaryExternal,
		"lan_enabled":           cfg.LANEnabled || primaryExternal,
		"lan_port":              lanPort,
		"lan_listening":         lanListening || primaryExternal,
		"lan_listen_addr":       lanAddr,
		"lan_error":             lanErr,
		"public_base_url":       cfg.PublicBaseURL,
		"env_public_url":        override,
		"detected_lan_ips":      lanIPs,
		"effective_pairing_url": effective,
		"is_loopback_only":      isLoopbackURL(effective),
		"is_publicly_reachable": isPubliclyReachableURL(effective),
		"tunnel_available":      tunnelAvailable,
		"tunnel_running":        tunnelRunning,
		"tunnel_url":            tunnelURL,
		"tunnel_provider":       tunnelProv,
		"tunnel_error":          tunnelErr,
	}
}

func isLoopbackURL(raw string) bool {
	lower := strings.ToLower(strings.TrimSpace(raw))
	return strings.Contains(lower, "://127.0.0.1") ||
		strings.Contains(lower, "://localhost") ||
		strings.Contains(lower, "://[::1]")
}

func isPubliclyReachableURL(raw string) bool {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return false
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return false
	}
	host := strings.ToLower(strings.TrimSpace(strings.Trim(u.Hostname(), "[]")))
	if host == "" || isLoopbackBindHost(host) {
		return false
	}
	if ip := net.ParseIP(host); ip != nil {
		if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() {
			return false
		}
		if ip4 := ip.To4(); ip4 != nil && ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127 {
			return false // RFC 6598 CGNAT / Tailscale
		}
		return true
	}
	if !strings.Contains(host, ".") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") || strings.HasSuffix(host, ".lan") {
		return false
	}
	return true
}

func (srv *Server) effectiveBaseURL(reqScheme, reqHost, fwdHost string) string {
	if srv.net != nil {
		srv.net.mu.Lock()
		override := srv.net.publicURLOverride
		primaryHost := srv.net.primaryHost
		primaryAddr := srv.net.primaryAddr
		lanAddr := srv.net.lanListenAddr
		lanActive := srv.net.lanListener != nil
		tunnelURL := srv.net.tunnelURL
		srv.net.mu.Unlock()

		if override != "" {
			return strings.TrimRight(override, "/")
		}
		if cfg := srv.store.GetNetworkConfig(); cfg.PublicBaseURL != "" {
			return strings.TrimRight(cfg.PublicBaseURL, "/")
		}
		if tunnelURL != "" {
			return strings.TrimRight(tunnelURL, "/")
		}
		scheme := reqScheme
		if scheme == "" {
			scheme = "http"
		}
		if fh := strings.TrimSpace(strings.Split(fwdHost, ",")[0]); fh != "" {
			return scheme + "://" + fh
		}
		if reqHost != "" && !isLoopbackURL(scheme+"://"+reqHost) {
			return scheme + "://" + reqHost
		}
		lanIPs := engine.DetectLANIPs()
		if !isLoopbackBindHost(primaryHost) {
			if _, p, err := net.SplitHostPort(primaryAddr); err == nil && len(lanIPs) > 0 && (primaryHost == "0.0.0.0" || primaryHost == "::") {
				return scheme + "://" + net.JoinHostPort(lanIPs[0], p)
			}
			if primaryAddr != "" {
				return scheme + "://" + primaryAddr
			}
		}
		if lanActive && len(lanIPs) > 0 {
			if _, p, err := net.SplitHostPort(lanAddr); err == nil {
				return "http://" + net.JoinHostPort(lanIPs[0], p)
			}
		}
		if reqHost != "" {
			return scheme + "://" + reqHost
		}
		if primaryAddr != "" {
			return scheme + "://" + primaryAddr
		}
	}
	if reqHost != "" {
		if reqScheme == "" {
			reqScheme = "http"
		}
		return reqScheme + "://" + reqHost
	}
	return "http://127.0.0.1:" + strconv.Itoa(engine.DefaultLANPort)
}


