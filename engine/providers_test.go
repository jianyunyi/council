package engine

import (
	"testing"
	"time"
)

func TestSaveAndDeleteModelProvider(t *testing.T) {
	store, err := OpenStore(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer store.Close()

	now := time.Now().UTC()
	h, err := store.RegisterHuman("@tester", "测试用户", "3", "", now)
	if err != nil {
		t.Fatalf("register human: %v", err)
	}
	_, _ = store.SwitchCurrentHuman(h.ID, now)

	prov, err := store.SaveModelProvider(
		h.ID, "", "OpenRouter Relay", "https://openrouter.ai/api/v1",
		"anthropic/claude-sonnet-4", []string{"openai/gpt-4.1", "anthropic/claude-sonnet-4"},
		"自定义中转", "sk-secret-prov-123", "15:30", now,
	)
	if err != nil {
		t.Fatalf("SaveModelProvider failed: %v", err)
	}
	if prov.BaseURL != "https://openrouter.ai/api/v1" || len(prov.AvailableModels) != 2 {
		t.Fatalf("unexpected provider saved: %+v", prov)
	}
	if got := store.GetProviderSecret(h.ID, prov.ID); got != "sk-secret-prov-123" {
		t.Fatalf("expected in-memory provider key, got %q", got)
	}

	snap := store.ClientStateSnapshot(now)
	provs := snap["model_providers"].([]*ModelProvider)
	hasKey := snap["provider_has_key"].(map[string]bool)
	if len(provs) != 1 || !hasKey[prov.ID] {
		t.Fatalf("expected 1 provider in snapshot with key flag, got len=%d hasKey=%v", len(provs), hasKey)
	}

	if err := store.DeleteModelProvider(h.ID, prov.ID, now); err != nil {
		t.Fatalf("DeleteModelProvider failed: %v", err)
	}
	if got := store.GetProviderSecret(h.ID, prov.ID); got != "" {
		t.Fatalf("expected provider key cleared after delete, got %q", got)
	}
}
