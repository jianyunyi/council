package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestLocalProxyLifecycleAndStreaming(t *testing.T) {
	release := make(chan struct{})
	client := &http.Client{Timeout: 5 * time.Second}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-upstream-only" || r.Header.Get("Cookie") != "" {
			t.Error("incorrect upstream headers")
		}
		switch r.URL.Path {
		case "/custom/v1/models":
			fmt.Fprint(w, `{"data":[{"id":"example"}]}`)
		case "/custom/v1/chat/completions":
			b, _ := io.ReadAll(r.Body)
			if string(b) != `{"model":"example"}` {
				t.Error("body changed")
			}
			w.Header().Set("Content-Type", "text/event-stream")
			fmt.Fprintln(w, "data: first")
			w.(http.Flusher).Flush()
			select {
			case <-release:
			case <-r.Context().Done():
				return
			}
			fmt.Fprintln(w, "data: [DONE]")
		case "/custom/v1/responses":
			w.WriteHeader(429)
			fmt.Fprint(w, "retry later")
		default:
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
	}))
	defer srv.Close()
	a := providerApp(t)
	defer a.stopProxy()
	if a.handle(Request{Op: "proxy-start"}) == nil {
		t.Fatal("empty upstream accepted")
	}
	providerCall(t, a, Request{Op: "gateway", Base: srv.URL + "/custom/v1/chat/completions", Key: "test-upstream-only"})
	providerCall(t, a, Request{Op: "proxy-start"})
	base, token := a.proxy.address, a.preview
	if !strings.HasPrefix(base, "http://127.0.0.1:") || token == "" || token == a.key {
		t.Fatal("unexpected proxy configuration")
	}
	serialized, _ := json.Marshal(a.State)
	if strings.Contains(string(serialized), token) {
		t.Fatal("proxy token in snapshot")
	}
	request := func(method, path, key string, want int) *http.Response {
		t.Helper()
		req, _ := http.NewRequest(method, base+path, strings.NewReader(`{"model":"example"}`))
		req.Header.Set("Authorization", "Bearer "+key)
		req.Header.Set("Cookie", "local=only")
		resp, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		if resp.StatusCode != want {
			resp.Body.Close()
			t.Fatalf("%s: got %d want %d", path, resp.StatusCode, want)
		}
		return resp
	}
	request("GET", "/models", "", 401).Body.Close()
	request("GET", "/anything", token, 404).Body.Close()
	models := request("GET", "/models", token, 200)
	data, _ := io.ReadAll(models.Body)
	models.Body.Close()
	if !strings.Contains(string(data), "example") {
		t.Fatal("missing model")
	}
	stream := request("POST", "/chat/completions", token, 200)
	defer stream.Body.Close()
	reader := bufio.NewReader(stream.Body)
	line, _ := reader.ReadString('\n')
	close(release)
	tail, _ := io.ReadAll(reader)
	if line != "data: first\n" || string(tail) != "data: [DONE]\n" {
		t.Fatal("stream incomplete")
	}
	request("POST", "/responses", token, 429).Body.Close()
	providerCall(t, a, Request{Op: "proxy-stop"})
	if resp, err := client.Get(base + "/models"); err == nil {
		resp.Body.Close()
		t.Fatal("proxy still running")
	}
	providerCall(t, a, Request{Op: "proxy-start"})
	if a.preview == token {
		t.Fatal("reused token")
	}
	providerCall(t, a, Request{Op: "gateway", Base: srv.URL + "/other"})
	if a.proxy.server != nil {
		t.Fatal("gateway replacement did not stop the proxy")
	}
}
