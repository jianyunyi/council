import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Link2,
  Plus,
  RefreshCw,
  Server,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import { parseProviderImportInput } from '../data/modelProviders';
import type { ModelProvider, SocialState } from '../types';

interface Props {
  providers: ModelProvider[];
  providerHasKey: Record<string, boolean>;
  onStateChange: (next: SocialState) => void;
  onNotice?: (msg: string) => void;
  compact?: boolean;
  selectedProviderId?: string;
  onUseProvider?: (provider: ModelProvider, modelId?: string) => void;
}

export const ModelProvidersManager: React.FC<Props> = ({
  providers,
  providerHasKey,
  onStateChange,
  onNotice,
  compact = false,
  selectedProviderId = '',
  onUseProvider,
}) => {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [importLink, setImportLink] = useState('');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [defaultModel, setDefaultModel] = useState('');
  const [description, setDescription] = useState('');
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cardBusyId, setCardBusyId] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const resetForm = () => {
    setEditingId('');
    setImportLink('');
    setName('');
    setBaseUrl('https://api.openai.com/v1');
    setApiKey('');
    setShowKey(false);
    setDefaultModel('');
    setDescription('');
    setFetchedModels([]);
    setSelectedModels([]);
    setFeedback(null);
  };

  const openEdit = (p: ModelProvider) => {
    setAdding(true);
    setEditingId(p.id);
    setImportLink('');
    setName(p.name);
    setBaseUrl(p.base_url);
    setApiKey('');
    setShowKey(false);
    setDefaultModel(p.default_model);
    setDescription(p.description || '');
    setFetchedModels(p.available_models || []);
    setSelectedModels(p.available_models || []);
    setFeedback(null);
  };

  const fetchModelsForForm = async (overrideUrl?: string, overrideKey?: string, provId?: string) => {
    const targetUrl = (overrideUrl ?? baseUrl).trim();
    const targetKey = (overrideKey ?? apiKey).trim();
    if (!targetUrl) {
      setFeedback({ ok: false, text: '请先填写 API Base URL 或导入链接' });
      return;
    }
    setFetching(true);
    setFeedback(null);
    try {
      const res = await api.fetchModels({
        provider_id: provId || editingId || undefined,
        engine: 'openai-compatible',
        endpoint_url: targetUrl,
        local_secret: targetKey,
      });
      setFetchedModels(res.models);
      setSelectedModels(res.models.slice(0, 8));
      if (res.models.length > 0 && !res.models.includes(defaultModel.trim())) {
        setDefaultModel(res.models[0]);
      }
      setFeedback({
        ok: true,
        text: `已从 ${res.dialect} 接口获取 ${res.models.length} 个可用模型`,
      });
    } catch (e: unknown) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : '获取可用模型失败' });
    } finally {
      setFetching(false);
    }
  };

  const handleImportLink = async (andFetch: boolean) => {
    const parsed = parseProviderImportInput(importLink);
    if (!parsed || (!parsed.baseUrl && !parsed.apiKey)) {
      setFeedback({ ok: false, text: '未识别到有效 API 链接，支持输入 URL、URL|sk-xxx 或 JSON 配置' });
      return;
    }
    const nextUrl = parsed.baseUrl || baseUrl;
    const nextKey = parsed.apiKey || apiKey;
    if (parsed.baseUrl) setBaseUrl(parsed.baseUrl);
    if (parsed.name && !name.trim()) setName(parsed.name);
    if (parsed.apiKey) setApiKey(parsed.apiKey);
    if (parsed.model && !defaultModel.trim()) setDefaultModel(parsed.model);
    setFeedback({ ok: true, text: '已识别导入信息，正在同步填入表单' });
    if (andFetch && nextUrl) {
      await fetchModelsForForm(nextUrl, nextKey);
    }
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    const manualModels = defaultModel
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const availableModels = Array.from(new Set([...manualModels, ...selectedModels]));
    if (!baseUrl.trim() || availableModels.length === 0) {
      setFeedback({ ok: false, text: '请填写 API Base URL 并至少选定或输入一个可用模型 ID' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const next = await api.saveModelProvider({
        id: editingId || undefined,
        name: name.trim() || '自定义供应商',
        base_url: baseUrl.trim(),
        default_model: availableModels[0],
        available_models: availableModels,
        description: description.trim(),
        local_secret: apiKey.trim(),
        last_fetched_at: fetchedModels.length > 0 ? new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : undefined,
      });
      onStateChange(next);
      onNotice?.(`已保存模型提供商「${name.trim() || availableModels[0]}」`);
      if (onUseProvider) {
        const list = next.model_providers || [];
        const matched =
          (editingId ? list.find((item) => item.id === editingId) : undefined) ||
          list.find(
            (item) =>
              item.base_url === baseUrl.trim() &&
              item.name === (name.trim() || '自定义供应商')
          ) ||
          list[list.length - 1];
        if (matched) {
          onUseProvider(matched, availableModels[0] || matched.default_model);
        }
      }
      resetForm();
      setAdding(false);
    } catch (e: unknown) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : '保存提供商失败' });
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshCard = async (p: ModelProvider) => {
    setCardBusyId(p.id);
    try {
      const res = await api.fetchModels({
        provider_id: p.id,
        engine: 'openai-compatible',
        endpoint_url: p.base_url,
      });
      const next = await api.saveModelProvider({
        id: p.id,
        name: p.name,
        base_url: p.base_url,
        default_model: res.models.includes(p.default_model) ? p.default_model : res.models[0] || p.default_model,
        available_models: res.models.length > 0 ? res.models : p.available_models,
        description: p.description,
        last_fetched_at: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
      });
      onStateChange(next);
      onNotice?.(`已从「${p.name}」刷新 ${res.models.length} 个可用模型`);
    } catch (e: unknown) {
      onNotice?.(e instanceof Error ? e.message : '刷新模型列表失败');
    } finally {
      setCardBusyId('');
    }
  };

  return (
    <div
      className={
        compact
          ? 'rounded-2xl bg-[var(--surface-2)] border border-[var(--line)] p-3.5 space-y-3'
          : 'rounded-[24px] bg-[var(--surface-2)] border border-[var(--line)] p-5 space-y-3.5'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className={`${compact ? 'text-[13px]' : 'text-[15px]'} font-bold flex items-center gap-1.5`}>
            <Server size={compact ? 14 : 15} className="text-[var(--muted)]" /> 自定义 API 模型提供商（导入链接 · 拉取模型）
          </h3>
          <p className={`${compact ? 'text-[11px]' : 'text-[12px]'} text-[var(--muted)] mt-0.5`}>
            兼容 OpenAI / OpenRouter / OneAPI / Anthropic / 本地 Ollama 或局域网网关，密钥仅存本机内存
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (adding) {
              setAdding(false);
              resetForm();
            } else {
              resetForm();
              setAdding(true);
            }
          }}
          className="press-scale h-8 px-3.5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Plus size={13} /> {adding ? '收起表单' : '添加自定义 / 导入链接'}
        </button>
      </div>

      {adding && (
        <form
          onSubmit={handleSaveProvider}
          className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] space-y-3 animate-view-in"
        >
          <div className="p-3 rounded-xl bg-[var(--fill-1)] space-y-2">
            <div className="text-[11.5px] font-semibold flex items-center gap-1.5">
              <Link2 size={13} /> 快捷导入链接 / 配置片段（支持 URL、`URL|sk-...` 或 JSON）
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={importLink}
                onChange={(e) => setImportLink(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleImportLink(true);
                  }
                }}
                placeholder="粘贴 API 链接（如 https://openrouter.ai/api/v1|sk-or-... 或 http://192.168.1.50:11434）"
                className="flex-1 min-w-[220px] h-8 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12px] font-mono outline-none"
              />
              <button
                type="button"
                onClick={() => void handleImportLink(false)}
                className="press-scale h-8 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] hover:bg-[var(--fill-2)] text-[11.5px] font-medium cursor-pointer"
              >
                识别填入
              </button>
              <button
                type="button"
                disabled={fetching}
                onClick={() => void handleImportLink(true)}
                className="press-scale h-8 px-3 rounded-xl bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {fetching ? '拉取中…' : '导入并获取模型'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">供应商名称</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：OpenRouter / 公司内网 vLLM"
                className="w-full h-8 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">API Base URL</label>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full h-8 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] font-mono outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">
                API Key（本地 Ollama/内网无鉴权可留空）
              </label>
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={editingId && providerHasKey[editingId] ? '本机已存密钥（留空保持不变）' : 'sk-...'}
                  className="w-full h-8 pl-3 pr-8 rounded-xl bg-[var(--fill-1)] text-[12.5px] font-mono outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={fetching || !baseUrl.trim()}
                onClick={() => void fetchModelsForForm()}
                className="press-scale w-full h-8 px-3 rounded-xl bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={13} className={fetching ? 'animate-spin' : ''} />
                {fetching ? '正在从上游获取…' : '通过 API 获取可用模型'}
              </button>
            </div>
          </div>

          {feedback && (
            <div
              className={`px-3 py-2 rounded-xl text-[11.5px] flex items-center gap-1.5 ${
                feedback.ok ? 'bg-[var(--green-soft)] text-[var(--green)]' : 'bg-[var(--red-soft)] text-[var(--red)]'
              }`}
            >
              {feedback.ok && <CheckCircle2 size={13} className="shrink-0" />}
              <span className="break-all">{feedback.text}</span>
            </div>
          )}

          {fetchedModels.length > 0 && (
            <div className="p-3 rounded-xl bg-[var(--fill-1)] space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-[var(--text-2)]">
                  勾选需要导入的模型（已选 {selectedModels.length}/{fetchedModels.length}）
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedModels((prev) => (prev.length === fetchedModels.length ? [] : [...fetchedModels]))
                  }
                  className="text-[var(--text)] hover:underline cursor-pointer"
                >
                  {selectedModels.length === fetchedModels.length ? '清空' : '全选'}
                </button>
              </div>
              <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
                {fetchedModels.map((modelId) => {
                  const picked = selectedModels.includes(modelId);
                  return (
                    <button
                      key={modelId}
                      type="button"
                      onClick={() => {
                        setSelectedModels((prev) =>
                          prev.includes(modelId) ? prev.filter((m) => m !== modelId) : [...prev, modelId]
                        );
                        if (!defaultModel.trim()) setDefaultModel(modelId);
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors ${
                        picked
                          ? 'bg-[var(--inverse)] text-[var(--on-inverse)] border-[var(--inverse)]'
                          : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
                      }`}
                    >
                      {picked ? '✓ ' : ''}
                      {modelId}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">
                默认模型（可手动输入或逗号分隔多个）
              </label>
              <input
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                placeholder="例如：deepseek-chat, gpt-4.1"
                className="w-full h-8 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] font-mono outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">备注说明（可选）</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="例如：主力推理与长文总结渠道"
                className="w-full h-8 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                resetForm();
              }}
              className="press-scale h-8 px-3.5 rounded-full bg-[var(--fill-1)] text-[12px] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || fetching}
              className="press-scale h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? '保存中…' : editingId ? '保存修改' : '保存并启用提供商'}
            </button>
          </div>
        </form>
      )}

      {providers.length === 0 ? (
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--muted)] flex flex-wrap items-center justify-between gap-2">
          <span>暂无自定义 API 提供商。添加或导入链接后，接入或切换 AI 搭子模型时可直接一键选用。</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {providers.map((p) => {
            const busy = cardBusyId === p.id;
            const isSelected = Boolean(onUseProvider && selectedProviderId === p.id);
            return (
              <div
                key={p.id}
                className={`p-3.5 rounded-2xl bg-[var(--surface)] border space-y-2 transition-colors ${
                  isSelected ? 'border-[var(--text)] ring-1 ring-[var(--text)]/20' : 'border-[var(--line)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-bold">{p.name}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--fill-1)] text-[10.5px] font-mono text-[var(--muted)]">
                        {p.dialect || 'openai'}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)] text-[10.5px]">
                        {providerHasKey[p.id] ? '本机已存密钥' : '无密钥模式'}
                      </span>
                      {p.last_fetched_at && (
                        <span className="text-[10.5px] text-[var(--muted)]">· {p.last_fetched_at} 已拉取</span>
                      )}
                    </div>
                    <div className="text-[11.5px] font-mono text-[var(--muted)] truncate mt-0.5">{p.base_url}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onUseProvider && (
                      <button
                        type="button"
                        onClick={() => onUseProvider(p)}
                        className={`press-scale h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--inverse)] text-[var(--on-inverse)]'
                            : 'bg-[var(--green-soft)] text-[var(--green)] hover:opacity-85'
                        }`}
                      >
                        {isSelected ? <Check size={11} /> : null}
                        {isSelected ? '已选用' : '选用此提供商'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRefreshCard(p)}
                      className="press-scale h-7 px-2.5 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw size={11} className={busy ? 'animate-spin' : ''} />
                      获取可用模型
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="press-scale h-7 px-2.5 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[11px] cursor-pointer"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      aria-label={`删除 ${p.name}`}
                      onClick={async () => onStateChange(await api.deleteModelProvider(p.id))}
                      className="press-scale h-7 w-7 rounded-full bg-[var(--red-soft)] text-[var(--red)] grid place-items-center cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {p.available_models?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {p.available_models.slice(0, 10).map((m) =>
                      onUseProvider ? (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onUseProvider(p, m)}
                          title={`选用 ${p.name} · ${m}`}
                          className={`px-2 py-0.5 rounded-lg text-[11px] font-mono inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            m === p.default_model
                              ? 'bg-[var(--inverse)] text-[var(--on-inverse)]'
                              : 'bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[var(--text-2)] hover:text-[var(--text)]'
                          }`}
                        >
                          {m === p.default_model && <Check size={10} />}
                          {m}
                        </button>
                      ) : (
                        <span
                          key={m}
                          className={`px-2 py-0.5 rounded-lg text-[11px] font-mono inline-flex items-center gap-1 ${
                            m === p.default_model
                              ? 'bg-[var(--inverse)] text-[var(--on-inverse)]'
                              : 'bg-[var(--fill-1)] text-[var(--text-2)]'
                          }`}
                        >
                          {m === p.default_model && <Check size={10} />}
                          {m}
                        </span>
                      )
                    )}
                    {p.available_models.length > 10 && (
                      <span className="text-[11px] text-[var(--muted)] px-1">
                        +{p.available_models.length - 10} 更多
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
