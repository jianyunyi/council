import React, { useEffect, useState } from 'react';
import { FolderPlus, FolderGit2, GitBranch, X } from 'lucide-react';
import { useI18n } from '../utils/i18n';

interface CreateUserWorkspaceModalProps {
  isOpen: boolean;
  isImport?: boolean;
  busy?: boolean;
  onClose: () => void;
  onCreateWorkspace: (payload: {
    name: string;
    rootPath: string;
    branch: string;
    description: string;
    accentHex: string;
  }) => Promise<boolean>;
}

const ACCENT_PRESETS = [
  { hex: '#00C29F', label: 'Teal' },
  { hex: '#4D6BFE', label: 'Blue' },
  { hex: '#BA88FF', label: 'Violet' },
  { hex: '#FF8D28', label: 'Amber' },
  { hex: '#F43F5E', label: 'Rose' },
];

export const CreateUserWorkspaceModal: React.FC<CreateUserWorkspaceModalProps> = ({
  isOpen,
  isImport = false,
  busy = false,
  onClose,
  onCreateWorkspace,
}) => {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [branch, setBranch] = useState('main');
  const [description, setDescription] = useState('');
  const [accentHex, setAccentHex] = useState(ACCENT_PRESETS[0].hex);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setRootPath('');
    setBranch('main');
    setDescription('');
    setAccentHex(ACCENT_PRESETS[0].hex);
    setError('');
  }, [isOpen, isImport]);

  useEffect(() => {
    if (!isOpen || busy) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, busy, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t('请输入工作区名称', 'Please enter a workspace name'));
      return;
    }
    const cleanPath = rootPath.trim();
    if (!/^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/i.test(cleanPath)) {
      setError(t('请输入 Windows 绝对路径，例如 F:\\projects\\my-app', 'Enter an absolute Windows path, e.g. F:\\projects\\my-app'));
      return;
    }
    setError('');
    await onCreateWorkspace({
      name: trimmedName,
      rootPath: cleanPath,
      branch: isImport ? '' : branch.trim() || 'main',
      description: description.trim(),
      accentHex,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-user-workspace-title"
      onClick={busy ? undefined : onClose}
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-md max-h-full rounded-[22px] bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-y-auto"
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[10px] bg-teal-500/15 text-teal-600 dark:text-[#00C29F] flex items-center justify-center shrink-0">
              <FolderPlus className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="create-user-workspace-title"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                {isImport ? t('导入 Git 工作区', 'Import Git Workspace') : t('新建我的工作区', 'New Personal Workspace')}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isImport
                  ? t('请输入已有 Git 仓库的根目录，保留当前分支。', 'Enter an existing Git repository root to keep its current branch.')
                  : t('将创建缺失的目录并初始化 Git 仓库。', 'Missing folders will be created and Git initialized.')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={t('关闭工作区窗口', 'Close workspace dialog')}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} onChange={() => setError('')} aria-busy={busy}>
          <fieldset disabled={busy} className="p-5 space-y-4 min-w-0">
            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                {t('工作区名称', 'Workspace Name')}
              </span>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('例如：Agentic IDE / 订单重构项目', 'e.g. Agentic IDE / Order Service')}
                className="w-full h-9 px-3 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className={isImport ? 'sm:col-span-3 block space-y-1.5 text-xs' : 'sm:col-span-2 block space-y-1.5 text-xs'}>
                <span className="font-medium text-[var(--text-secondary)]">
                  {t('工作区目录', 'Workspace Directory')}
                </span>
                <div className="relative">
                  <FolderGit2 className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={rootPath}
                    onChange={(e) => setRootPath(e.target.value)}
                    placeholder="F:\projects\my-app"
                    className="w-full h-9 pl-8 pr-3 rounded-lg font-mono text-xs bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                  />
                </div>
              </label>

              {!isImport && (
                <label className="block space-y-1.5 text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">
                    {t('默认分支', 'Default Branch')}
                  </span>
                  <div className="relative">
                    <GitBranch className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="main"
                      className="w-full h-9 pl-8 pr-2.5 rounded-lg font-mono text-xs bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                    />
                  </div>
                </label>
              )}
            </div>

            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                {t('工作区说明（可选）', 'Description (Optional)')}
              </span>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('例如：Rust + React 桌面客户端核心引擎开发', 'e.g. Core Rust + React desktop engine')}
                className="w-full h-9 px-3 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
            </label>

            <div className="space-y-1.5 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                {t('标识色', 'Accent Color')}
              </span>
              <div className="flex items-center gap-2">
                {ACCENT_PRESETS.map((preset) => {
                  const selected = accentHex === preset.hex;
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setAccentHex(preset.hex)}
                      aria-label={preset.label}
                      aria-pressed={selected}
                      className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                        selected ? 'scale-110 ring-2 ring-offset-2 ring-offset-[var(--surface-card)] ring-white/70' : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  );
                })}
              </div>
            </div>

            {error && (
              <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
            )}

            <div className="pt-1 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] cursor-pointer"
              >
                {t('取消', 'Cancel')}
              </button>
              <button
                type="submit"
                className="press-scale px-4 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer"
              >
                {isImport ? t('导入仓库', 'Import Repository') : t('创建并进入工作区', 'Create & Enter')}
              </button>
            </div>
          </fieldset>
        </form>
      </div>
    </div>
  );
};
