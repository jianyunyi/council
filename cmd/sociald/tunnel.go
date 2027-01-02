package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var (
	tryCloudflareRe = regexp.MustCompile(`https://[a-zA-Z0-9-]+\.trycloudflare\.com`)
	lhrTunnelRe     = regexp.MustCompile(`https://[a-zA-Z0-9.-]+\.lhr\.life`)
)

func findCloudflaredBinary() string {
	if p, err := exec.LookPath("cloudflared"); err == nil && p != "" {
		return p
	}
	candidates := []string{
		filepath.Join(os.Getenv("ProgramFiles(x86)"), "cloudflared", "cloudflared.exe"),
		filepath.Join(os.Getenv("ProgramFiles"), "cloudflared", "cloudflared.exe"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Microsoft", "WinGet", "Links", "cloudflared.exe"),
		filepath.Join(os.Getenv("USERPROFILE"), "scoop", "shims", "cloudflared.exe"),
		"/usr/local/bin/cloudflared",
		"/opt/homebrew/bin/cloudflared",
	}
	for _, c := range candidates {
		if c != "" {
			if info, err := os.Stat(c); err == nil && !info.IsDir() {
				return c
			}
		}
	}
	return ""
}

func findSSHBinary() string {
	if p, err := exec.LookPath("ssh"); err == nil && p != "" {
		return p
	}
	winSSH := filepath.Join(os.Getenv("SystemRoot"), "System32", "OpenSSH", "ssh.exe")
	if winSSH != "" {
		if info, err := os.Stat(winSSH); err == nil && !info.IsDir() {
			return winSSH
		}
	}
	return ""
}

func (srv *Server) stopTunnel() {
	if srv.net == nil {
		return
	}
	srv.net.mu.Lock()
	cmd := srv.net.tunnelCmd
	srv.net.tunnelCmd = nil
	srv.net.tunnelURL = ""
	srv.net.tunnelProvider = ""
	srv.net.tunnelError = ""
	srv.net.mu.Unlock()
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
		_, _ = cmd.Process.Wait()
	}
}

func verifyTunnelReachable(publicURL string) error {
	client := &http.Client{Timeout: 6 * time.Second}
	var lastErr error
	for i := 0; i < 8; i++ {
		if i > 0 {
			time.Sleep(1500 * time.Millisecond)
		}
		resp, err := client.Get(strings.TrimRight(publicURL, "/") + "/api/health")
		if err != nil {
			lastErr = err
			continue
		}
		var payload struct {
			OK  bool   `json:"ok"`
			App string `json:"app"`
		}
		decErr := json.NewDecoder(io.LimitReader(resp.Body, 32<<10)).Decode(&payload)
		_ = resp.Body.Close()
		if resp.StatusCode >= 200 && resp.StatusCode < 300 && decErr == nil && payload.OK && payload.App == "council-social" {
			return nil
		}
		lastErr = fmt.Errorf("HTTP %d (app=%q)", resp.StatusCode, payload.App)
	}
	if lastErr == nil {
		lastErr = errors.New("公网探活未返回 200")
	}
	return lastErr
}

func (srv *Server) startTunnel(mode string) (string, error) {
	if srv.net == nil {
		return "", errors.New("网络运行时未初始化")
	}

	srv.net.mu.Lock()
	if srv.net.tunnelCmd != nil && srv.net.tunnelURL != "" {
		existing := srv.net.tunnelURL
		srv.net.mu.Unlock()
		return existing, nil
	}
	primaryAddr := srv.net.primaryAddr
	srv.net.mu.Unlock()

	_, port, err := net.SplitHostPort(primaryAddr)
	if err != nil || port == "" {
		port = "4319"
	}

	var order []string
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case "cloudflared":
		order = []string{"cloudflared"}
	case "ssh":
		order = []string{"ssh"}
	default:
		if findCloudflaredBinary() != "" {
			order = append(order, "cloudflared")
		}
		if findSSHBinary() != "" {
			order = append(order, "ssh")
		}
	}
	if len(order) == 0 {
		msg := "未检测到 OpenSSH 或 cloudflared，无法开启一键公网隧道"
		srv.net.mu.Lock()
		srv.net.tunnelError = msg
		srv.net.mu.Unlock()
		return "", errors.New(msg)
	}

	var errs []string
	for _, provider := range order {
		srv.stopTunnel()
		var url string
		var startErr error
		if provider == "ssh" {
			url, startErr = srv.startSSHTunnel(port)
		} else {
			url, startErr = srv.startCloudflaredTunnel(port)
		}
		if startErr == nil && url != "" {
			return url, nil
		}
		if startErr != nil {
			errs = append(errs, provider+": "+startErr.Error())
		}
	}

	combined := strings.Join(errs, "；")
	srv.net.mu.Lock()
	srv.net.tunnelError = combined
	srv.net.mu.Unlock()
	return "", errors.New(combined)
}

func (srv *Server) startSSHTunnel(localPort string) (string, error) {
	bin := findSSHBinary()
	if bin == "" {
		return "", errors.New("未找到 ssh 可执行文件")
	}
	cmd := exec.Command(
		bin,
		"-T",
		"-o", "StrictHostKeyChecking=no",
		"-o", "UserKnownHostsFile="+nullKnownHostsFile(),
		"-o", "ServerAliveInterval=30",
		"-o", "ExitOnForwardFailure=yes",
		"-o", "ConnectTimeout=10",
		"-R", "80:127.0.0.1:"+localPort,
		"nokey@localhost.run",
	)
	hideWindowAttr(cmd)

	pr, pw := io.Pipe()
	cmd.Stdout = pw
	cmd.Stderr = pw
	if err := cmd.Start(); err != nil {
		_ = pw.Close()
		_ = pr.Close()
		return "", err
	}

	urlCh := make(chan string, 1)
	errCh := make(chan string, 1)
	go func() {
		defer pr.Close()
		sc := bufio.NewScanner(pr)
		var tail []string
		for sc.Scan() {
			line := sc.Text()
			if m := lhrTunnelRe.FindString(line); m != "" {
				select {
				case urlCh <- m:
				default:
				}
			}
			tail = append(tail, line)
			if len(tail) > 10 {
				tail = tail[len(tail)-10:]
			}
		}
		select {
		case errCh <- strings.Join(tail, "\n"):
		default:
		}
	}()

	go func() {
		_ = cmd.Wait()
		_ = pw.Close()
		srv.net.mu.Lock()
		if srv.net.tunnelCmd == cmd {
			srv.net.tunnelCmd = nil
			srv.net.tunnelURL = ""
			srv.net.tunnelProvider = ""
		}
		srv.net.mu.Unlock()
	}()

	select {
	case publicURL := <-urlCh:
		if vErr := verifyTunnelReachable(publicURL); vErr != nil {
			_ = cmd.Process.Kill()
			return "", fmt.Errorf("SSH 隧道公网探活失败 (%s): %v", publicURL, vErr)
		}
		srv.net.mu.Lock()
		srv.net.tunnelCmd = cmd
		srv.net.tunnelURL = publicURL
		srv.net.tunnelProvider = "localhost.run (SSH)"
		srv.net.tunnelError = ""
		srv.net.mu.Unlock()
		return publicURL, nil
	case detail := <-errCh:
		_ = cmd.Process.Kill()
		return "", fmt.Errorf("SSH 隧道提前退出: %s", strings.TrimSpace(detail))
	case <-time.After(15 * time.Second):
		_ = cmd.Process.Kill()
		return "", errors.New("等待 SSH 隧道分配域名超时（15s）")
	}
}

func (srv *Server) startCloudflaredTunnel(localPort string) (string, error) {
	bin := findCloudflaredBinary()
	if bin == "" {
		return "", errors.New("未检测到 cloudflared")
	}
	target := "http://127.0.0.1:" + localPort
	cmd := exec.Command(bin, "tunnel", "--url", target, "--no-autoupdate")
	hideWindowAttr(cmd)

	pr, pw := io.Pipe()
	cmd.Stdout = pw
	cmd.Stderr = pw
	if err := cmd.Start(); err != nil {
		_ = pw.Close()
		_ = pr.Close()
		return "", err
	}

	readyCh := make(chan string, 1)
	errCh := make(chan string, 1)
	go func() {
		defer pr.Close()
		sc := bufio.NewScanner(pr)
		var capturedURL string
		var tail []string
		for sc.Scan() {
			line := sc.Text()
			if m := tryCloudflareRe.FindString(line); m != "" {
				capturedURL = m
			}
			if capturedURL != "" && strings.Contains(line, "Registered tunnel connection") {
				select {
				case readyCh <- capturedURL:
				default:
				}
			}
			tail = append(tail, line)
			if len(tail) > 10 {
				tail = tail[len(tail)-10:]
			}
		}
		select {
		case errCh <- strings.Join(tail, "\n"):
		default:
		}
	}()

	go func() {
		_ = cmd.Wait()
		_ = pw.Close()
		srv.net.mu.Lock()
		if srv.net.tunnelCmd == cmd {
			srv.net.tunnelCmd = nil
			srv.net.tunnelURL = ""
			srv.net.tunnelProvider = ""
		}
		srv.net.mu.Unlock()
	}()

	select {
	case publicURL := <-readyCh:
		if vErr := verifyTunnelReachable(publicURL); vErr != nil {
			_ = cmd.Process.Kill()
			return "", fmt.Errorf("Cloudflare 隧道探活失败 (%s): %v", publicURL, vErr)
		}
		srv.net.mu.Lock()
		srv.net.tunnelCmd = cmd
		srv.net.tunnelURL = publicURL
		srv.net.tunnelProvider = "Cloudflare Quick Tunnel"
		srv.net.tunnelError = ""
		srv.net.mu.Unlock()
		return publicURL, nil
	case detail := <-errCh:
		_ = cmd.Process.Kill()
		return "", fmt.Errorf("cloudflared 隧道提前退出: %s", strings.TrimSpace(detail))
	case <-time.After(22 * time.Second):
		_ = cmd.Process.Kill()
		return "", errors.New("cloudflared 未能在 22s 内注册边缘连接")
	}
}
