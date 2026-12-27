package main

import (
	"encoding/json"
	"errors"
	"net/url"
	"slices"
	"strings"
)

type Provider struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	ModelKey        string   `json:"modelKey"`
	AgentID         string   `json:"agentId,omitempty"`
	Endpoint        string   `json:"endpoint"`
	APIBaseURL      string   `json:"apiBaseUrl"`
	HasAPIKey       bool     `json:"hasApiKey"`
	EnvRef          string   `json:"envRef"`
	DefaultModel    string   `json:"defaultModel"`
	AvailableModels []string `json:"availableModels"`
	MaxConcurrency  int      `json:"maxConcurrency"`
	Connected       bool     `json:"connected"`
	IsCustom        bool     `json:"isCustom"`
	LastFetchedAt   string   `json:"lastFetchedAt,omitempty"`
	Description     string   `json:"description"`
}

func validatedBase(raw string) (string, error) {
	base := strings.TrimSpace(raw)
	u, err := url.Parse(base)
	if err != nil || u.Hostname() == "" || u.User != nil || strings.ContainsAny(base, "?#\\") {
		return "", errors.New("API 地址无效，不能包含凭据、查询参数或片段")
	}
	host := strings.ToLower(u.Hostname())
	local := host == "localhost" || host == "127.0.0.1" || host == "::1"
	if u.Scheme != "https" && !(u.Scheme == "http" && local) {
		return "", errors.New("仅允许 HTTPS 或本机 HTTP")
	}
	return strings.TrimRight(base, "/"), nil
}

func (a *App) provider(q Request) error {
	w := a.w()
	p := q.Provider
	p.ID = strings.TrimSpace(p.ID)
	if q.Op == "provider-remove" {
		p.ID = q.ID
	}
	i := slices.IndexFunc(w.Providers, func(v Provider) bool { return v.ID == p.ID })
	if q.Op == "provider-remove" {
		if i < 0 {
			return errors.New("找不到供应商")
		}
		w.Providers = slices.Delete(w.Providers, i, i+1)
		delete(w.providerKeys, p.ID)
		a.save("移除供应商", hash(p.ID))
		return nil
	}
	p.Name, p.DefaultModel = strings.TrimSpace(p.Name), strings.TrimSpace(p.DefaultModel)
	if q.Op == "provider-save" && (p.ID == "" || p.Name == "" || p.DefaultModel == "") {
		return errors.New("请填写供应商 ID、名称与默认模型")
	}
	p.Endpoint = strings.TrimSpace(p.Endpoint)
	if p.Endpoint != "" {
		if strings.HasPrefix(p.Endpoint, "magpie://") {
			if strings.ContainsAny(p.Endpoint, "@?#") {
				return errors.New("Magpie 地址无效")
			}
		} else if _, err := validatedBase(p.Endpoint); err != nil {
			return err
		}
	}
	if p.APIBaseURL == "" {
		p.APIBaseURL = p.Endpoint
	}
	base, err := validatedBase(p.APIBaseURL)
	if err != nil {
		return err
	}
	p.APIBaseURL = base
	key := strings.TrimSpace(q.Key)
	if key == "" && i >= 0 && w.Providers[i].APIBaseURL == base {
		key = w.providerKeys[p.ID]
	}
	if q.Op == "provider-models" {
		a.preview = ""
		result, err := a.ask(p.route(Role{}, key), "models", "", "", 0, q.TimeoutSec)
		if err != nil {
			return err
		}
		var models []string
		if json.Unmarshal([]byte(result), &models) != nil || models == nil {
			return errors.New("模型列表格式无效")
		}
		a.preview = result
		return nil
	}
	if p.AvailableModels == nil {
		p.AvailableModels = []string{p.DefaultModel}
	}
	p.HasAPIKey = key != ""
	if i < 0 {
		w.Providers = append(w.Providers, p)
	} else {
		w.Providers[i] = p
	}
	if p.HasAPIKey {
		if w.providerKeys == nil {
			w.providerKeys = make(map[string]string)
		}
		w.providerKeys[p.ID] = key
	} else {
		delete(w.providerKeys, p.ID)
	}
	a.save("保存供应商", hash(p.ID+"|"+base))
	return nil
}

type modelRoute struct {
	role                Role
	base, key, provider string
}

func (p Provider) route(r Role, key string) modelRoute {
	dialect := p.ModelKey
	if p.IsCustom || dialect == "" {
		dialect = "custom"
	}
	return modelRoute{role: r, base: p.APIBaseURL, key: key, provider: dialect}
}

func (a *App) route(r Role) modelRoute {
	w := a.w()
	for _, p := range w.Providers {
		if p.Connected && r.Model != "" && (p.DefaultModel == r.Model || slices.Contains(p.AvailableModels, r.Model)) {
			return p.route(r, w.providerKeys[p.ID])
		}
	}
	for _, p := range w.Providers {
		if p.Connected && !p.IsCustom && strings.EqualFold(p.ModelKey, r.Name) {
			r.Model = p.DefaultModel
			return p.route(r, w.providerKeys[p.ID])
		}
	}
	return modelRoute{role: r, base: a.Base, key: a.key}
}
