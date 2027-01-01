package engine

import (
	"errors"
	"slices"
	"strings"
	"time"
)

// ModelProvider represents a user-configured or imported API model provider
// (e.g. OpenRouter, OneAPI/NewAPI relay, self-hosted vLLM/Ollama, or custom endpoints).
// API keys are kept strictly in Store.localSecrets memory and never serialized to disk.
type ModelProvider struct {
	ID              string    `json:"id"`
	OwnerHumanID    string    `json:"owner_human_id"`
	Name            string    `json:"name"`
	BaseURL         string    `json:"base_url"`
	DefaultModel    string    `json:"default_model"`
	AvailableModels []string  `json:"available_models"`
	Dialect         string    `json:"dialect,omitempty"`
	Description     string    `json:"description,omitempty"`
	LastFetchedAt   string    `json:"last_fetched_at,omitempty"`
	CreatedAt       time.Time `json:"created_at"`
}

func (s *Store) SaveModelProvider(
	ownerID, id, name, baseURL, defaultModel string,
	availableModels []string,
	description, localSecret, lastFetchedAt string,
	now time.Time,
) (*ModelProvider, error) {
	u, err := ValidateEndpointURL(baseURL)
	if err != nil {
		return nil, err
	}
	cleanName := strings.TrimSpace(name)
	if cleanName == "" {
		cleanName = u.Hostname()
	}

	seen := make(map[string]bool)
	var models []string
	addModel := func(m string) {
		clean := strings.TrimSpace(m)
		if clean != "" && !seen[clean] {
			seen[clean] = true
			models = append(models, clean)
		}
	}
	addModel(defaultModel)
	for _, m := range availableModels {
		addModel(m)
	}
	if len(models) == 0 {
		return nil, errors.New("请至少填写或拉取一个可用模型 ID")
	}
	cleanDefault := strings.TrimSpace(defaultModel)
	if cleanDefault == "" {
		cleanDefault = models[0]
	}
	dialect := DetectAPIDialect(u.String(), cleanDefault, "openai-compatible")

	s.mu.Lock()
	defer s.mu.Unlock()
	if ownerID == "" {
		ownerID = s.CurrentHumanID
	}
	if s.Humans[ownerID] == nil {
		return nil, errors.New("请先创建或选择账号")
	}

	var existing *ModelProvider
	for _, p := range s.Providers {
		if p.ID == id && p.OwnerHumanID == ownerID {
			existing = p
			break
		}
	}
	if existing != nil {
		existing.Name = cleanName
		existing.BaseURL = u.String()
		existing.DefaultModel = cleanDefault
		existing.AvailableModels = models
		existing.Dialect = dialect
		existing.Description = strings.TrimSpace(description)
		if strings.TrimSpace(lastFetchedAt) != "" {
			existing.LastFetchedAt = strings.TrimSpace(lastFetchedAt)
		}
		if strings.TrimSpace(localSecret) != "" {
			s.localSecrets["prov:"+existing.ID] = strings.TrimSpace(localSecret)
		}
		s.appendAuditLocked("provider", ownerID, "provider_updated", existing.Name+" @ "+existing.BaseURL, now)
		_ = s.persistLocked(now)
		return existing, nil
	}

	prov := &ModelProvider{
		ID:              newID("prov"),
		OwnerHumanID:    ownerID,
		Name:            cleanName,
		BaseURL:         u.String(),
		DefaultModel:    cleanDefault,
		AvailableModels: models,
		Dialect:         dialect,
		Description:     strings.TrimSpace(description),
		LastFetchedAt:   strings.TrimSpace(lastFetchedAt),
		CreatedAt:       now,
	}
	s.Providers = append(s.Providers, prov)
	if strings.TrimSpace(localSecret) != "" {
		s.localSecrets["prov:"+prov.ID] = strings.TrimSpace(localSecret)
	}
	s.appendAuditLocked("provider", ownerID, "provider_created", prov.Name+" @ "+prov.BaseURL, now)
	_ = s.persistLocked(now)
	return prov, nil
}

func (s *Store) GetProviderSecret(ownerHumanID, providerID string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, p := range s.Providers {
		if p.ID == providerID && p.OwnerHumanID == ownerHumanID {
			return s.localSecrets["prov:"+providerID]
		}
	}
	return ""
}

func (s *Store) DeleteModelProvider(ownerID, providerID string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if ownerID == "" {
		ownerID = s.CurrentHumanID
	}
	idx := slices.IndexFunc(s.Providers, func(p *ModelProvider) bool {
		return p.ID == providerID && p.OwnerHumanID == ownerID
	})
	if idx < 0 {
		return errors.New("模型提供商不存在或无权删除")
	}
	removed := s.Providers[idx]
	s.Providers = append(s.Providers[:idx], s.Providers[idx+1:]...)
	delete(s.localSecrets, "prov:"+providerID)
	s.appendAuditLocked("provider", ownerID, "provider_deleted", removed.Name, now)
	_ = s.persistLocked(now)
	return nil
}
