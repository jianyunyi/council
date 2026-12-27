import { useEffect, useState } from 'react';
import { DEFAULT_PROVIDERS, PROVIDERS_STORAGE_KEY } from './types/settings';

function legacyDrafts() {
  try {
    const items = JSON.parse(localStorage.getItem(PROVIDERS_STORAGE_KEY) || '[]');
    if (!Array.isArray(items)) return [];
    return items
      .filter((item) => item?.id && Array.isArray(item.availableModels))
      .map((item) => {
        const {
          id,
          name,
          modelKey,
          agentId,
          endpoint,
          apiBaseUrl,
          defaultModel,
          availableModels,
          maxConcurrency,
          isCustom,
          description,
          lastFetchedAt,
        } = item;
        return {
          id,
          name,
          modelKey,
          agentId,
          endpoint,
          apiBaseUrl,
          defaultModel,
          availableModels,
          maxConcurrency,
          isCustom,
          description,
          lastFetchedAt,
          connected: false,
        };
      });
  } catch {
    return [];
  }
}

export function useProviders(workspace, call) {
  const [legacy, setLegacy] = useState(legacyDrafts);
  const [drafts, setDrafts] = useState({});
  const path = workspace?.Path;
  useEffect(() => setDrafts({}), [path]);
  useEffect(() => {
    // Replace the prototype cache with inactive, key-free templates only.
    if (legacy.length) localStorage.setItem(PROVIDERS_STORAGE_KEY, JSON.stringify(legacy));
    else localStorage.removeItem(PROVIDERS_STORAGE_KEY);
  }, [legacy]);

  const saved = workspace?.Providers ?? [];
  const rows = new Map(DEFAULT_PROVIDERS.map((provider) => [provider.id, provider]));
  for (const provider of [...legacy, ...saved]) rows.set(provider.id, provider);
  const providers = [...rows.values()].map((provider) => {
    const draft = drafts[provider.id];
    if (draft?.path !== path || !draft) return provider;
    const row = { ...provider, ...draft.patch };
    if (row.apiBaseUrl !== provider.apiBaseUrl) row.hasApiKey = false;
    return row;
  });

  function updateProvider(id, patch) {
    setDrafts((current) => ({
      ...current,
      [id]: { path, patch: { ...current[id]?.patch, ...patch } },
    }));
  }

  function forgetDraft(id) {
    setLegacy((current) => current.filter((item) => item.id !== id));
    setDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  async function request(op, fields, label) {
    if (!path) throw Error('请先创建或导入工作区');
    const result = await call(op, fields, label);
    if (!result) throw Error('引擎暂不可用，请稍后重试');
    if (result.Error) throw Error(result.Error);
    return result;
  }

  async function save(provider, key = '') {
    await request('provider-save', { Provider: provider, Key: key.trim() }, '保存供应商');
    forgetDraft(provider.id);
  }

  const find = (id) => providers.find((provider) => provider.id === id);
  const saveProvider = (id, key) => save(find(id), key);
  const toggleProvider = (id, connected, key) => save({ ...find(id), connected }, key);
  const addProvider = (provider, key) =>
    save(
      { ...provider, id: 'custom-' + crypto.randomUUID(), connected: true, isCustom: true },
      key,
    );

  async function removeProvider(id) {
    if (saved.some((item) => item.id === id))
      await request('provider-remove', { ID: id }, '移除供应商');
    forgetDraft(id);
  }

  async function fetchProviderModels(provider, key = '') {
    const response = await request(
      'provider-models',
      { Provider: provider, Key: key.trim() },
      '获取供应商模型',
    );
    const models = JSON.parse(response.Preview || '[]');
    if (!Array.isArray(models) || !models.length || models.some((id) => typeof id !== 'string')) {
      throw Error('供应商未返回可用模型');
    }
    return models;
  }

  return {
    providers,
    updateProvider,
    toggleProvider,
    addProvider,
    removeProvider,
    saveProvider,
    fetchProviderModels,
  };
}
