import React, { useState } from 'react';
import { UserCheck, PlusCircle } from 'lucide-react';
import {
  BookFlipIcon,
  GlobeSpinIcon,
  LinesFlowIcon,
  MatrixScanIcon,
  PhotoWipeIcon,
} from './components/CodexAnimatedIcons';

type SocialTab = 'messages' | 'contacts' | 'moments' | 'supervision' | 'me' | 'council' | 'wizard';

export const App: React.FC = () => {
  const [tab, setTab] = useState<SocialTab>('messages');
  const [dark, setDark] = useState(true);

  const toggleTheme = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  };

  return (
    <div className="h-dvh flex flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)] p-2 gap-2">
      <header className="h-14 rounded-[20px] bg-[var(--sidebar-surface)] border border-[var(--border-hairline)] px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 font-bold">
          <span className="w-7 h-7 rounded-lg bg-teal-500 text-zinc-950 grid place-items-center text-sm font-extrabold">C</span>
          <span>Council Social</span>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-500/15 text-teal-600 dark:text-[#00C29F]">
            dev.council.social
          </span>
        </div>

        <nav className="flex items-center gap-1 p-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.05]">
          {([
            ['messages', '消息'],
            ['contacts', '通讯录'],
            ['moments', '动态'],
            ['supervision', '监督台'],
            ['council', '议事厅'],
            ['wizard', '接入向导'],
            ['me', '我'],
          ] as [SocialTab, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === id
                  ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <button
          type="button"
          onClick={toggleTheme}
          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-hairline)] bg-[var(--surface-panel)] cursor-pointer"
        >
          {dark ? '切换浅色' : '切换深色'}
        </button>
      </header>

      <div className="flex-1 min-h-0 flex gap-2">
        <aside className="w-16 rounded-[20px] bg-[var(--sidebar-surface)] border border-[var(--border-hairline)] py-3 flex flex-col items-center justify-between shrink-0">
          <div className="flex flex-col items-center gap-2">
            {([
              ['messages', LinesFlowIcon, '消息'],
              ['contacts', GlobeSpinIcon, '通讯录'],
              ['moments', PhotoWipeIcon, '动态'],
              ['supervision', MatrixScanIcon, '监督台'],
              ['council', BookFlipIcon, '议事'],
            ] as const).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`group w-12 py-2 rounded-xl flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer transition-colors ${
                  tab === id ? 'bg-teal-500/15 text-teal-600 dark:text-[#00C29F]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Icon size={18} active={tab === id} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('wizard')}
              className="w-12 py-2 rounded-xl flex flex-col items-center gap-1 text-[10px] font-semibold text-[var(--text-secondary)] cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>接入</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('me')}
              className="w-12 py-2 rounded-xl flex flex-col items-center gap-1 text-[10px] font-semibold text-[var(--text-secondary)] cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              <span>我</span>
            </button>
          </div>
        </aside>

        <main className="flex-1 rounded-[20px] bg-[var(--surface-card)] border border-[var(--border-hairline)] p-6 overflow-y-auto">
          <h1 className="text-base font-bold">Council Social MVP 骨架（当前视图：{tab}）</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            共享核心来自 council-core（deliberation 6阶段状态机 / adapters / governance 审批审计）；数据目录与标识 dev.council.social 与原版完全隔离。
          </p>
        </main>
      </div>
    </div>
  );
};
