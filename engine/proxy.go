package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"time"
)

type localProxy struct {
	server  *http.Server
	address string
	token   string
}

func (a *App) stopProxy() {
	if a.proxy.server != nil {
		_ = a.proxy.server.Close()
	}
	a.proxy = localProxy{}
}

func (a *App) startProxy() error {
	if a.proxy.server != nil {
		return errors.New("本机反代已在运行")
	}
	if a.Base == "" {
		return errors.New("请先保存 OpenAI 兼容上游地址")
	}
	base, err := validatedBase(a.Base)
	if err != nil {
		return err
	}
	upstream, err := url.Parse(base)
	if err != nil {
		return err
	}
	for _, suffix := range []string{"/chat/completions", "/models", "/responses"} {
		if strings.HasSuffix(strings.ToLower(upstream.Path), suffix) {
			upstream.Path = upstream.Path[:len(upstream.Path)-len(suffix)]
			upstream.RawPath = ""
			break
		}
	}
	if strings.HasSuffix(upstream.Path, "/messages") || strings.HasSuffix(upstream.Path, "/api/chat") {
		return errors.New("本机反代需要 OpenAI 兼容上游")
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return errors.New("无法启动本机反代")
	}
	var secret [32]byte
	rand.Read(secret[:])
	token := hex.EncodeToString(secret[:])
	key := a.key
	proxy := &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.Out.URL.Path = strings.TrimPrefix(r.In.URL.Path, "/v1")
			r.Out.URL.RawPath = ""
			r.SetURL(upstream)
			r.Out.Header = make(http.Header)
			r.Out.Header.Set("Content-Type", "application/json")
			r.Out.Header.Set("Accept", r.In.Header.Get("Accept"))
			if key != "" {
				r.Out.Header.Set("Authorization", "Bearer "+key)
			}
		},
		FlushInterval: -1,
		ModifyResponse: func(resp *http.Response) error {
			if resp.StatusCode >= 300 && resp.StatusCode < 400 {
				return errors.New("上游返回重定向")
			}
			resp.Header.Del("Set-Cookie")
			resp.Header.Del("Authorization")
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			http.Error(w, "模型上游不可用", http.StatusBadGateway)
		},
	}
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			http.Error(w, "需要本机反代令牌", http.StatusUnauthorized)
			return
		}
		switch r.Method + " " + r.URL.Path {
		case "GET /v1/models", "POST /v1/chat/completions", "POST /v1/responses":
			proxy.ServeHTTP(w, r)
		default:
			http.NotFound(w, r)
		}
	})
	a.proxy = localProxy{server: &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second, WriteTimeout: 10 * time.Minute}, address: "http://" + listener.Addr().String() + "/v1", token: token}
	go a.proxy.server.Serve(listener)
	return nil
}
