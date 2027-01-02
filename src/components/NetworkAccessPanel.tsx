import React, { useEffect, useState } from 'react';
import { Globe, Check, AlertTriangle, Copy, Server } from 'lucide-react';
import { api } from '../api';
import type { NetworkStatus, SocialState } from '../types';

interface Props {
  network?: NetworkStatus;
  onStateChange: (state: SocialState) => void;
  onSaved?: (state: SocialState) => void;
  compact?: boolean;
}

export const NetworkAccessPanel: React.FC<Props> = ({
  network,
  onStateChange,
  onSaved,
  compact = false,
}) => {
  const [lanEnabled, setLanEnabled] = useState(Boolean(network?.lan_enabled));
  const [lanPort, setLanPort] = useState(String(network?.lan_port || 4319));
  const [publicUrl, setPublicUrl] = useState(network?.public_base_url || '');
  const [saving, setSaving] = useState(false);
  const [tunnelBusy, setTunnelBusy] = useState(false);
  const [err, setErr] = useState('');
  const [savedTip, setSavedTip] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    setLanEnabled(Boolean(network?.lan_enabled));
    setLanPort(String(network?.lan_port || 4319));
    setPublicUrl(network?.public_base_url || '');
  }, [network?.lan_enabled, network?.lan_port, network?.public_base_url]);

  const lanIPs = network?.detected_lan_ips || [];
  const primaryExternal = Boolean(network?.primary_external);
  const serverCmd = `sociald -host 0.0.0.0 -port ${Number(lanPort) || 4319}${
    publicUrl.trim() ? ` -public-url ${publicUrl.trim()}` : ''
  }`;

  const saveConfig = async (nextLan = lanEnabled, nextPortStr = lanPort, nextPublic = publicUrl) => {
    setErr('');
    setSavedTip('');
    const parsedPort = parseInt(nextPortStr, 10) || 4319;
    setSaving(true);
    try {
      const next = await api.updateNetworkConfig({
        lan_enabled: nextLan,
        lan_port: parsedPort,
        public_base_url: nextPublic.trim(),
      });
      onStateChange(next);
      onSaved?.(next);
      setSavedTip('网络与配对地址已更新并生效');
      setTimeout(() => setSavedTip(''), 2200);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : '保存网络配置失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px]">
          <Globe size={14} className="text-[var(--muted)] shrink-0" />
          <span className="font-semibold">当前配对可达地址：</span>
          <code className="px-2 py-0.5 rounded-lg bg-[var(--fill-1)] font-mono text-[11.5px] break-all">
            {network?.effective_pairing_url || 'http://127.0.0.1:4319'}
          </code>
        </div>
        {network?.is_publicly_reachable ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)] text-[11px] font-medium">
            <Check size={11} /> 公网可达
          </span>
        ) : network?.is_loopback_only ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] text-[11px] font-medium">
            <AlertTriangle size={11} /> 仅本机 127.0.0.1（云端不可访问）
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] text-[11px] font-medium">
            <AlertTriangle size={11} /> 仅局域网可达（云端 Agent 仍需公网隧道）
          </span>
        )}
      </div>

      {(err || network?.lan_error || network?.tunnel_error) && (
        <div className="px-3 py-2 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[11.5px]">
          {err || network?.tunnel_error || network?.lan_error}
        </div>
      )}

      {/* One-click Public HTTPS Tunnel */}
      <div className="p-3 rounded-xl bg-[var(--fill-1)] flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-semibold">
            一键公网 HTTPS 隧道（零配置穿透 · 面向云端 Muse / ChatGPT）
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5 break-all">
            {network?.tunnel_running
              ? `公网隧道已连通：${network.tunnel_url}`
              : network?.tunnel_available
                ? '无需域名与服务器，点击即可把当前本机服务暴露成真实可达的 https:// 公网地址（支持系统 OpenSSH / cloudflared 自动切换与实时探活）'
                : '本机未检测到 OpenSSH 或 cloudflared，请配置自己的公网域名'}
          </div>
        </div>
        {network?.tunnel_running ? (
          <button
            type="button"
            disabled={tunnelBusy}
            onClick={async () => {
              setErr('');
              setTunnelBusy(true);
              try {
                const next = await api.stopPublicTunnel();
                onStateChange(next);
                onSaved?.(next);
              } catch (e: unknown) {
                setErr(e instanceof Error ? e.message : '关闭隧道失败');
              } finally {
                setTunnelBusy(false);
              }
            }}
            className="press-scale h-8 px-3.5 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50 shrink-0"
          >
            {tunnelBusy ? '关闭中…' : '关闭公网隧道'}
          </button>
        ) : (
          <button
            type="button"
            disabled={tunnelBusy || !network?.tunnel_available}
            onClick={async () => {
              setErr('');
              setTunnelBusy(true);
              try {
                const next = await api.startPublicTunnel();
                onStateChange(next);
                onSaved?.(next);
              } catch (e: unknown) {
                setErr(e instanceof Error ? e.message : '开启公网隧道失败');
              } finally {
                setTunnelBusy(false);
              }
            }}
            className="press-scale h-8 px-3.5 rounded-xl bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50 shrink-0"
          >
            {tunnelBusy ? '正在分配公网域名…' : '一键开启公网隧道'}
          </button>
        )}
      </div>

      {savedTip && (
        <div className="px-3 py-2 rounded-xl bg-[var(--green-soft)] text-[var(--green)] text-[11.5px]">
          {savedTip}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2.5 items-end">
        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            对外公网 / 反向代理 / 隧道域名 URL（生产部署或跨网配对填写，例如 https://social.yourdomain.com）
          </label>
          <input
            type="text"
            value={publicUrl}
            onChange={(e) => setPublicUrl(e.target.value)}
            placeholder={lanIPs[0] ? `留空则本机/局域网自动推断（如 http://${lanIPs[0]}:${lanPort || 4319}）` : 'https://your-domain.com'}
            className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] font-mono outline-none focus:border-[var(--text)]"
          />
        </div>
        <div className="flex items-center gap-2">
          <div>
            <label className="block text-[11px] text-[var(--muted)] mb-1">监听端口</label>
            <input
              type="number"
              min={1024}
              max={65535}
              value={lanPort}
              disabled={primaryExternal}
              onChange={(e) => setLanPort(e.target.value)}
              className="w-[92px] h-9 px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] font-mono outline-none disabled:opacity-50"
            />
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => saveConfig(lanEnabled, lanPort, publicUrl)}
            className="press-scale h-9 px-4 rounded-xl bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存生效'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <label className="inline-flex items-center gap-2 text-[12px] cursor-pointer">
          <input
            type="checkbox"
            checked={lanEnabled}
            disabled={primaryExternal || saving}
            onChange={(e) => {
              const next = e.target.checked;
              setLanEnabled(next);
              void saveConfig(next, lanPort, publicUrl);
            }}
            className="rounded cursor-pointer"
          />
          <span>
            {primaryExternal
              ? `服务端已直接监听外部地址（${network?.primary_listen_addr}）`
              : `开启多端 / 局域网监听 (0.0.0.0:${lanPort || 4319})`}
          </span>
        </label>

        {lanIPs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
            <span>本机内网 IP：</span>
            {lanIPs.slice(0, 3).map((ip) => {
              const candidate = `http://${ip}:${parseInt(lanPort, 10) || 4319}`;
              return (
                <button
                  key={ip}
                  type="button"
                  onClick={() => setPublicUrl(candidate)}
                  className="px-2 py-0.5 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] font-mono text-[var(--text-2)] cursor-pointer"
                >
                  {candidate}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!compact && (
        <div className="p-3 rounded-xl bg-[var(--fill-1)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            <Server size={13} className="text-[var(--muted)] shrink-0" />
            <span className="text-[var(--muted)] shrink-0">独立服务端部署命令：</span>
            <code className="font-mono text-[var(--text-2)] truncate">{serverCmd}</code>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(serverCmd);
              setCopiedCmd(true);
              setTimeout(() => setCopiedCmd(false), 1500);
            }}
            className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--line)] hover:bg-[var(--fill-2)] inline-flex items-center gap-1 cursor-pointer"
          >
            {copiedCmd ? <Check size={11} className="text-[var(--green)]" /> : <Copy size={11} />}
            {copiedCmd ? '已复制' : '复制'}
          </button>
        </div>
      )}
    </div>
  );
};
