import React, { useEffect, useState } from 'react';
import { FolderPlus, FolderGit2, GitBranch, X } from 'lucide-react';
import { useI18n } from '../utils/i18n';

interface CreateUserWorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateWorkspace: (payload: {
    name: string;
    rootPath: string;
    branch: string;
    description: string;
    accentHex: string;
  }) => void;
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
  onClose,
  onCreateWorkspace,
}) => {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [pathTouched, setPathTouched] = useState(false);
  const [branch, setBranch] = useState('main');
  const [description, setDescription] = useState('');
  const [accentHex, setAccentHex] = useState(ACCENT_PRESETS[0].hex);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setRootPath('');
    setPathTouched(false);
    setBranch('main');
    setDescription('');
    setAccentHex(ACCENT_PRESETS[0].hex);
    setError('');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    if (error) setError('');
    if (!pathTouched) {
      const slug = val
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
      setRootPath(slug ? `~/workspaces/${slug}` : '');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t('请输入工作区名称', 'Please enter a workspace name'));
      return;
    }
    const cleanPath =
      rootPath.trim() ||
      `~/workspaces/${
        trimmedName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'workspace'
      }`;
    onCreateWorkspace({
      name: trimmedName,
      rootPath: cleanPath,
      branch: branch.trim() || 'main',
      description:
        description.trim() || t(`${cleanPath} · 个人独立工作区与 AI 协同空间`, `${cleanPath} · Personal Workspace`),
      accentHex,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-user-workspace-title"
      onClick={onClose}
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-md rounded-[22px] bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden"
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
                {t('新建我的工作区', 'New Personal Workspace')}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {t('为新项目创建独立上下文、对话历史与分支锚点', 'Create isolated context, session history, and branch anchor')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭新建工作区窗口', 'Close create workspace dialog')}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-[var(--text-secondary)]">
              {t('工作区名称', 'Workspace Name')}
            </span>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder={t('例如：Agentic IDE / 订单重构项目', 'e.g. Agentic IDE / Order Service')}
              className="w-full h-9 px-3 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="sm:col-span-2 block space-y-1.5 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                {t('工作区目录', 'Workspace Directory')}
              </span>
              <div className="relative">
                <FolderGit2 className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={rootPath}
                  onChange={(e) => {
                    setPathTouched(true);
                    setRootPath(e.target.value);
                  }}
                  placeholder="~/workspaces/new-project"
                  className="w-full h-9 pl-8 pr-3 rounded-lg font-mono text-xs bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                />
              </div>
            </label>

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
            <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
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
              {t('创建并进入工作区', 'Create & Enter')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
