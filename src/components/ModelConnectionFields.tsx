import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Link2, Lock, PlugZap, RefreshCw, Terminal } from 'lucide-react';
import { api } from '../api';
import { API_PROVIDER_PRESETS, parseProviderImportInput } from '../data/modelProviders';
import type { EngineCapabilitySpec, ModelProvider } from '../types';
import { MorphSelect } from './MorphSelect';

interface Props {
  engine: string;
  spec?: EngineCapabilitySpec;
  endpointUrl: string;
  localSecret: string;
  modelLabel: string;
  agentId?: string;
  hasSavedKey?: boolean;
  providers?: ModelProvider[];
  providerHasKey?: Record<string, boolean>;
  selectedProviderId?: string;
  onSelectProviderId?: (id: string) => void;
  onChangeEndpointUrl: (v: string) => void;
  onChangeLocalSecret: (v: string) => void;
  onChangeModelLabel: (v: string) => void;
}

export const ModelConnectionFields: React.FC<Props> = ({
  engine,
  spec,
  endpointUrl,
  localSecret,
  modelLabel,
  agentId,
  hasSavedKey,
  providers = [],
  providerHasKey = {},
  selectedProviderId = '',
  onSelectProviderId,
  onChangeEndpointUrl,
  onChangeLocalSecret,
  onChangeModelLabel,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(() => {
    const matched = API_PROVIDER_PRESETS.find((p) => p.baseUrl && endpointUrl.startsWith(p.baseUrl));
    return matched?.id || 'deepseek';
  });
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showImportBar, setShowImportBar] = useState(false);
  const [importText, setImportText] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showCustomApiForCli, setShowCustomApiForCli] = useState(
    Boolean(endpointUrl && engine !== 'openai-compatible' && engine !== 'custom-acp')
  );

  const isApiEngine = engine === 'openai-compatible';
  const isCustomAcp = engine === 'custom-acp';
  const supportsHttpApi = isApiEngine || (!isCustomAcp && (spec ? Boolean(spec.supports_endpoint) : true));
  const showHttpFields = isApiEngine || (supportsHttpApi && showCustomApiForCli);

  const activePreset = useMemo(
    () => API_PROVIDER_PRESETS.find((p) => p.id === selectedPresetId),
    [selectedPresetId]
  );

  const activeSavedProvider = useMemo(
    () => providers.find((p) => p.id === selectedProviderId),
    [providers, selectedProviderId]
  );

  useEffect(() => {
    if (selectedProviderId) {
      setSelectedPresetId('custom');
      return;
    }
    const matched = API_PROVIDER_PRESETS.find(
      (p) => p.baseUrl && endpointUrl.trim().toLowerCase().startsWith(p.baseUrl.toLowerCase())
    );
    if (matched) {
      setSelectedPresetId(matched.id);
    }
  }, [selectedProviderId, endpointUrl]);

  const modelChoices = useMemo(() => {
    const pool = [
      modelLabel,
      ...fetchedModels,
      ...(activeSavedProvider?.available_models || []),
      ...(showHttpFields ? activePreset?.models || [] : spec?.preset_models || []),
    ]
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set(pool));
  }, [modelLabel, fetchedModels, activeSavedProvider, showHttpFields, activePreset, spec]);

  const handleSelectPreset = (presetId: string) => {
    onSelectProviderId?.('');
    setSelectedPresetId(presetId);
    const p = API_PROVIDER_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    if (p.baseUrl) onChangeEndpointUrl(p.baseUrl);
    else if (presetId === 'custom') onChangeEndpointUrl('');
    if (p.defaultModel) onChangeModelLabel(p.defaultModel);
    setFetchedModels([]);
    setStatusMsg(null);
  };

  const handleSelectSavedProvider = (prov: ModelProvider) => {
    onSelectProviderId?.(prov.id);
    setSelectedPresetId('custom');
    onChangeEndpointUrl(prov.base_url);
    if (prov.default_model) onChangeModelLabel(prov.default_model);
    else if (prov.available_models?.length > 0) onChangeModelLabel(prov.available_models[0]);
    setFetchedModels(prov.available_models || []);
    setStatusMsg({
      ok: true,
      text: `已切换为自定义提供商「${prov.name}」${providerHasKey[prov.id] ? '（复用已保存密钥）' : ''}`,
    });
  };

  const handleFetchModels = async (overrideUrl?: string, overrideKey?: string) => {
    const url = (overrideUrl ?? endpointUrl).trim();
    const key = (overrideKey ?? localSecret).trim();
    setFetching(true);
    setStatusMsg(null);
    try {
      const res = await api.fetchModels({
        agent_id: agentId,
        provider_id: selectedProviderId || undefined,
        engine,
        endpoint_url: url,
        local_secret: key,
      });
      setFetchedModels(res.models);
      if (res.models.length > 0 && !res.models.includes(modelLabel)) {
        onChangeModelLabel(res.models[0]);
      }
      setStatusMsg({
        ok: true,
        text: `已从 ${res.dialect} 端点拉取 ${res.models.length} 个可用模型`,
      });
    } catch (e: unknown) {
      setStatusMsg({
        ok: false,
        text: e instanceof Error ? e.message : '拉取模型失败',
      });
    } finally {
      setFetching(false);
    }
  };

  const handleImportLinkAndFetch = async () => {
    const parsed = parseProviderImportInput(importText);
    if (!parsed || (!parsed.baseUrl && !parsed.apiKey)) {
      setStatusMsg({ ok: false, text: '无法识别该导入链接，支持 URL、URL|sk-xxx 或 JSON 配置' });
      return;
    }
    onSelectProviderId?.('');
    setSelectedPresetId('custom');
    const nextUrl = parsed.baseUrl || endpointUrl;
    const nextKey = parsed.apiKey || localSecret;
    if (parsed.baseUrl) onChangeEndpointUrl(parsed.baseUrl);
    if (parsed.apiKey) onChangeLocalSecret(parsed.apiKey);
    if (parsed.model) onChangeModelLabel(parsed.model);
    setShowImportBar(false);
    setImportText('');
    if (nextUrl) {
      await handleFetchModels(nextUrl, nextKey);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await api.testConnection({
        agent_id: agentId,
        provider_id: selectedProviderId || undefined,
        engine,
        endpoint_url: showHttpFields || isCustomAcp ? endpointUrl : '',
        model_label: modelLabel,
        local_secret: localSecret,
      });
      setStatusMsg({
        ok: true,
        text: `${res.reply}（${res.dialect} · ${res.latency_ms}ms）`,
      });
    } catch (e: unknown) {
      setStatusMsg({
        ok: false,
        text: e instanceof Error ? e.message : '连通性测试失败',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="p-3.5 rounded-2xl border border-[var(--line)] bg-[var(--surface-2)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold">
          {isApiEngine ? <Lock size={13} /> : <Terminal size={13} />}
          <span>
            {isApiEngine
              ? '模型接口与密钥配置（兼容全部主流模型，仅 talk_only）'
              : isCustomAcp
                ? '自定义 ACP 命令 / 端点'
                : `${spec?.label || engine} 模型与运行时`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!isApiEngine && !isCustomAcp && supportsHttpApi && (
            <button
              type="button"
              onClick={() => setShowCustomApiForCli((v) => !v)}
              className="text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              {showCustomApiForCli ? '改回自连接 / CLI 模式' : '改走自定义 API Endpoint'}
            </button>
          )}
          <button
            type="button"
            disabled={testing}
            onClick={handleTest}
            className="press-scale h-7 px-2.5 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <PlugZap size={12} /> {testing ? '探测中…' : '测试连通'}
          </button>
        </div>
      </div>

      {showHttpFields && (
        <>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <div className="text-[11px] text-[var(--muted)]">快速选择模型提供商（支持已保存的自定义提供商与直接导入链接）</div>
              <button
                type="button"
                onClick={() => setShowImportBar((v) => !v)}
                className="text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Link2 size={11} /> {showImportBar ? '收起导入链接' : '导入链接并拉取模型'}
              </button>
            </div>

            {showImportBar && (
              <div className="mb-2.5 p-2.5 rounded-xl bg-[var(--fill-1)] flex flex-wrap gap-2">
                <input
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleImportLinkAndFetch();
                    }
                  }}
                  placeholder="粘贴 API 链接 / URL|sk-... / JSON，回车直接拉取可用模型"
                  className="flex-1 min-w-[200px] h-8 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[11.5px] font-mono outline-none"
                />
                <button
                  type="button"
                  disabled={fetching}
                  onClick={() => void handleImportLinkAndFetch()}
                  className="press-scale h-8 px-3 rounded-lg bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {fetching ? '导入中…' : '导入并获取'}
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {providers.map((prov) => {
                const active = selectedProviderId === prov.id;
                return (
                  <button
                    key={prov.id}
                    type="button"
                    onClick={() => handleSelectSavedProvider(prov)}
                    className={`press-scale h-7 px-2.5 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--inverse)] text-[var(--on-inverse)]'
                        : 'bg-[var(--green-soft)] text-[var(--green)] hover:opacity-85'
                    }`}
                  >
                    ★ {prov.name}
                  </button>
                );
              })}
              {API_PROVIDER_PRESETS.map((preset) => {
                const active = !selectedProviderId && selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`press-scale h-7 px-2.5 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--inverse)] text-[var(--on-inverse)]'
                        : 'bg-[var(--surface)] border border-[var(--line)] text-[var(--text-2)] hover:bg-[var(--fill-1)]'
                    }`}
                  >
                    {preset.shortLabel}
                  </button>
                );
              })}
            </div>
            {(providers.length > 0 || API_PROVIDER_PRESETS.length > 0) && (
              <div className="mt-2">
                <MorphSelect
                  value={selectedProviderId ? `prov:${selectedProviderId}` : `preset:${selectedPresetId}`}
                  onChange={(val) => {
                    if (val.startsWith('prov:')) {
                      const prov = providers.find((p) => p.id === val.slice(5));
                      if (prov) handleSelectSavedProvider(prov);
                    } else if (val.startsWith('preset:')) {
                      handleSelectPreset(val.slice(7));
                    }
                  }}
                  size="sm"
                  searchable
                  ariaLabel="选择已保存或预设模型提供商"
                  className="w-full"
                  options={[
                    ...providers.map((prov) => ({
                      value: `prov:${prov.id}`,
                      label: `★ ${prov.name}`,
                      description: prov.base_url,
                      badge: providerHasKey[prov.id] ? '已存密钥' : prov.dialect || 'openai',
                    })),
                    ...API_PROVIDER_PRESETS.map((preset) => ({
                      value: `preset:${preset.id}`,
                      label: preset.label,
                      description: preset.baseUrl || preset.hint,
                      badge: preset.requiresKey ? '预设 API' : '本机免密',
                    })),
                  ]}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">API Base URL</label>
              <input
                value={endpointUrl}
                onChange={(e) => {
                  onSelectProviderId?.('');
                  onChangeEndpointUrl(e.target.value);
                }}
                placeholder="https://api.openai.com/v1"
                className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">
                API Key（仅留存本机内存，不进数据库）
              </label>
              <input
                type="password"
                value={localSecret}
                onChange={(e) => onChangeLocalSecret(e.target.value)}
                placeholder={
                  activePreset?.requiresKey === false
                    ? '本机 Ollama 无需填写 Key'
                    : (selectedProviderId && providerHasKey[selectedProviderId])
                      ? '已复用该提供商密钥（留空即可）'
                      : hasSavedKey
                        ? '本机已保存密钥（留空保持不变）'
                        : 'sk-...（仅本机使用）'
                }
                className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] outline-none"
              />
            </div>
          </div>
        </>
      )}

      {isCustomAcp && (
        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            本地 ACP 命令或服务地址（例如 gemini --acp 或 acp-agent）
          </label>
          <input
            value={endpointUrl}
            onChange={(e) => onChangeEndpointUrl(e.target.value)}
            placeholder="gemini --acp"
            className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] outline-none"
          />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] text-[var(--muted)]">模型选择 / 自定义模型 ID</label>
            {fetchedModels.length > 0 && (
              <span className="text-[10.5px] text-[var(--green)]">已获取 {fetchedModels.length} 项</span>
            )}
          </div>
          <div className="flex gap-2">
            {modelChoices.length > 0 && (
              <MorphSelect
                value={modelLabel}
                onChange={onChangeModelLabel}
                size="sm"
                className="min-w-[175px]"
                options={modelChoices.map((m) => ({ value: m, label: m }))}
              />
            )}
            <input
              value={modelLabel}
              onChange={(e) => onChangeModelLabel(e.target.value)}
              placeholder="手动输入或选定模型名"
              className="flex-1 min-w-0 h-8 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] outline-none"
            />
          </div>
        </div>

        {showHttpFields && (
          <button
            type="button"
            disabled={fetching}
            onClick={() => void handleFetchModels()}
            className="press-scale h-8 px-3 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={12} className={fetching ? 'animate-spin' : ''} />
            {fetching ? '拉取中…' : '获取可用模型'}
          </button>
        )}
      </div>

      {fetchedModels.length > 0 && (
        <div className="max-h-24 overflow-y-auto flex flex-wrap gap-1.5 pt-1">
          {fetchedModels.slice(0, 24).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onChangeModelLabel(m)}
              className={`px-2 py-0.5 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors ${
                modelLabel === m
                  ? 'bg-[var(--inverse)] text-[var(--on-inverse)] border-[var(--inverse)]'
                  : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      )}

      {statusMsg && (
        <div
          className={`px-3 py-2 rounded-xl text-[11.5px] flex items-center gap-1.5 ${
            statusMsg.ok ? 'bg-[var(--green-soft)] text-[var(--green)]' : 'bg-[var(--red-soft)] text-[var(--red)]'
          }`}
        >
          {statusMsg.ok && <CheckCircle2 size={13} className="shrink-0" />}
          <span className="break-all">{statusMsg.text}</span>
        </div>
      )}
    </div>
  );
};
