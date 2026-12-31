import React, { useMemo, useState } from 'react';
import { CheckCircle2, Lock, PlugZap, RefreshCw, Terminal } from 'lucide-react';
import { api } from '../api';
import { API_PROVIDER_PRESETS } from '../data/modelProviders';
import type { EngineCapabilitySpec } from '../types';
import { MorphSelect } from './MorphSelect';

interface Props {
  engine: string;
  spec?: EngineCapabilitySpec;
  endpointUrl: string;
  localSecret: string;
  modelLabel: string;
  agentId?: string;
  hasSavedKey?: boolean;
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
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showCustomApiForCli, setShowCustomApiForCli] = useState(
    Boolean(endpointUrl && engine !== 'openai-compatible' && engine !== 'custom-acp')
  );

  const isApiEngine = engine === 'openai-compatible';
  const isCustomAcp = engine === 'custom-acp';
  const showHttpFields = isApiEngine || (Boolean(spec?.supports_endpoint) && !isCustomAcp && showCustomApiForCli);

  const activePreset = useMemo(
    () => API_PROVIDER_PRESETS.find((p) => p.id === selectedPresetId),
    [selectedPresetId]
  );

  const modelChoices = useMemo(() => {
    const pool = [
      modelLabel,
      ...fetchedModels,
      ...(showHttpFields ? activePreset?.models || [] : spec?.preset_models || []),
    ]
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set(pool));
  }, [modelLabel, fetchedModels, showHttpFields, activePreset, spec]);

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const p = API_PROVIDER_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    if (p.baseUrl) onChangeEndpointUrl(p.baseUrl);
    else if (presetId === 'custom') onChangeEndpointUrl('');
    if (p.defaultModel) onChangeModelLabel(p.defaultModel);
    setFetchedModels([]);
    setStatusMsg(null);
  };

  const handleFetchModels = async () => {
    setFetching(true);
    setStatusMsg(null);
    try {
      const res = await api.fetchModels({
        agent_id: agentId,
        engine,
        endpoint_url: endpointUrl,
        local_secret: localSecret,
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

  const handleTest = async () => {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await api.testConnection({
        agent_id: agentId,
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
          {!isApiEngine && !isCustomAcp && spec?.supports_endpoint && (
            <button
              type="button"
              onClick={() => setShowCustomApiForCli((v) => !v)}
              className="text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              {showCustomApiForCli ? '改回本机 CLI 直连' : '改走自定义 API Endpoint'}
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
            <div className="text-[11px] text-[var(--muted)] mb-1.5">快速选择模型供应商（可再自定义 URL 与拉取模型）</div>
            <div className="flex flex-wrap gap-1.5">
              {API_PROVIDER_PRESETS.map((preset) => {
                const active = selectedPresetId === preset.id;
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">API Base URL</label>
              <input
                value={endpointUrl}
                onChange={(e) => onChangeEndpointUrl(e.target.value)}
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
            onClick={handleFetchModels}
            className="press-scale h-8 px-3 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={12} className={fetching ? 'animate-spin' : ''} />
            {fetching ? '拉取中…' : '拉取可用模型'}
          </button>
        )}
      </div>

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
