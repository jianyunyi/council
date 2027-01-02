import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import { api } from './api';
import { t } from './i18n/zh-CN';
import type { SocialState } from './types';
import {
  BookFlipIcon,
  GlobeSpinIcon,
  LinesFlowIcon,
  MatrixScanIcon,
  PhotoWipeIcon,
} from './components/CodexAnimatedIcons';
import { AvatarOrb } from './components/AvatarOrb';
import { BrandMark, DesktopTitleBar } from './components/DesktopTitleBar';
import { MessagesView } from './components/MessagesView';

const ColdStartGate = lazy(() =>
  import('./components/ColdStartGate').then((m) => ({ default: m.ColdStartGate }))
);
const AgentOnboardingModal = lazy(() =>
  import('./components/AgentOnboardingModal').then((m) => ({ default: m.AgentOnboardingModal }))
);
const ContactsView = lazy(() =>
  import('./components/ContactsView').then((m) => ({ default: m.ContactsView }))
);
const MomentsView = lazy(() =>
  import('./components/MomentsView').then((m) => ({ default: m.MomentsView }))
);
const SupervisionView = lazy(() =>
  import('./components/SupervisionView').then((m) => ({ default: m.SupervisionView }))
);
const CouncilView = lazy(() =>
  import('./components/CouncilView').then((m) => ({ default: m.CouncilView }))
);
const MeView = lazy(() =>
  import('./components/MeView').then((m) => ({ default: m.MeView }))
);

const viewFallback = (
  <div className="flex-1 min-w-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] grid place-items-center text-[12.5px] text-[var(--muted)]">
    正在加载…
  </div>
);

type SocialTab = 'messages' | 'contacts' | 'moments' | 'supervision' | 'council' | 'me';

export const App: React.FC = () => {
  const [state, setState] = useState<SocialState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [tab, setTab] = useState<SocialTab>('messages');
  const [activeConvId, setActiveConvId] = useState('');
  const [activeCouncilId, setActiveCouncilId] = useState('');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('council-social-theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('council-social-theme', dark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [dark]);

  // Signal native desktop window to reveal cleanly after first painted frame (prevents DXGI/WebView green flash)
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      const tauri = (
        window as unknown as {
          __TAURI_INTERNALS__?: { invoke?: (cmd: string) => Promise<unknown> };
        }
      ).__TAURI_INTERNALS__;
      if (tauri?.invoke) {
        void tauri.invoke('window_ready').catch(() => {});
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  const refreshState = async () => {
    try {
      const s = await api.getState();
      setState(s);
      if (s.conversations?.length > 0) {
        setActiveConvId((prev) => prev || s.conversations[0].id);
      }
      setLoadErr('');
    } catch (e: unknown) {
      setLoadErr(e instanceof Error ? e.message : '无法连接本地社交守护进程 (sociald)');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshState();
  }, []);

  // Poll live state silently so self-connected MCP/HTTP agent replies appear automatically
  useEffect(() => {
    if (!state?.current_human) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      api
        .getState()
        .then((next) => {
          setState(next);
          if (next.conversations?.length > 0) {
            setActiveConvId((prev) => prev || next.conversations[0].id);
          }
        })
        .catch(() => {});
    }, 2500);
    return () => window.clearInterval(timer);
  }, [Boolean(state?.current_human)]);

  if (loading) {
    return (
      <div className="h-screen flex flex-col bg-[var(--stage)] text-[var(--text)] overflow-hidden">
        <DesktopTitleBar subtitle={t.appTagline} />
        <div className="flex-1 min-h-0 flex p-3 gap-3 overflow-hidden">
          <div className="w-[64px] shrink-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] py-3.5 px-2 flex flex-col items-center">
            <BrandMark size={34} />
          </div>
          <div className="w-[300px] shrink-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] p-5 space-y-3">
            <div className="h-5 w-20 rounded-lg bg-[var(--fill-1)] animate-pulse" />
            <div className="h-9 rounded-[11px] bg-[var(--fill-1)] animate-pulse" />
            <div className="h-12 rounded-[14px] bg-[var(--fill-1)] animate-pulse" />
            <div className="h-12 rounded-[14px] bg-[var(--fill-1)] animate-pulse" />
          </div>
          <div className="flex-1 min-w-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] grid place-items-center text-[var(--muted)] text-[13px]">
            正在连接本地社交引擎…
          </div>
        </div>
      </div>
    );
  }

  if (loadErr || !state) {
    return (
      <div className="h-screen flex flex-col bg-[var(--stage)] text-[var(--text)] overflow-hidden">
        <DesktopTitleBar subtitle={t.appTagline} />
        <div className="flex-1 min-h-0 grid place-items-center p-6">
          <div className="max-w-md p-6 rounded-2xl bg-[var(--surface)] border border-[var(--line)] space-y-3 text-center">
            <div className="text-[16px] font-bold">连接本地社交引擎失败</div>
            <p className="text-[12.5px] text-[var(--muted)]">{loadErr}</p>
            <button
              type="button"
              onClick={refreshState}
              className="h-9 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12.5px] font-semibold cursor-pointer"
            >
              重新连接
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!state.current_human) {
    return (
      <div className="h-screen flex flex-col bg-[var(--stage)] text-[var(--text)] overflow-hidden">
        <DesktopTitleBar subtitle={t.appTagline} />
        <div className="flex-1 min-h-0 overflow-hidden">
          <Suspense fallback={viewFallback}>
            <ColdStartGate
              onComplete={(next, openWizard) => {
                setState(next);
                if (openWizard) setShowOnboarding(true);
                if (next.conversations.length > 0) setActiveConvId(next.conversations[0].id);
              }}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  const pendingApprovals = (state.approvals || []).filter((a) => a.request.status === 'pending').length;
  const pendingFriends = (state.incoming_friends || []).length;

  return (
    <div className="h-screen flex flex-col bg-[var(--stage)] text-[var(--text)] overflow-hidden">
      <DesktopTitleBar subtitle={state.current_human.display_name} />
      <div className="flex-1 min-h-0 flex p-3 gap-3 overflow-hidden">
      {/* Slim Minimal Editorial Rail with Iconists Codex Monochrome Animated Icons */}
      <aside
        aria-label="主导航"
        className="w-[64px] shrink-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] py-3.5 px-2 flex flex-col items-center justify-between z-20"
      >
        <div className="flex flex-col items-center gap-[18px]">
          <div title="Council Social" className="grid place-items-center">
            <BrandMark size={34} />
          </div>

          <div className="flex flex-col items-center gap-1.5">
            {([
              ['messages', LinesFlowIcon, t.nav.messages, 0],
              ['contacts', GlobeSpinIcon, t.nav.contacts, pendingFriends],
              ['moments', PhotoWipeIcon, t.nav.moments, 0],
              ['supervision', MatrixScanIcon, t.nav.supervision, pendingApprovals],
              ['council', BookFlipIcon, t.nav.council, 0],
            ] as const).map(([id, Icon, label, badgeCount]) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={label}
                  onClick={() => setTab(id)}
                  className={`group relative w-11 h-11 rounded-[14px] grid place-items-center transition-all duration-150 cursor-pointer ${
                    active
                      ? 'bg-[var(--fill-2)] text-[var(--text)]'
                      : 'text-[var(--muted)] hover:bg-[var(--fill-1)] hover:text-[var(--text)]'
                  }`}
                >
                  {badgeCount > 0 && (
                    <span
                      className={`absolute top-2 right-2 w-[7px] h-[7px] rounded-full border-2 border-[var(--surface)] ${
                        id === 'supervision' ? 'bg-[var(--red)]' : 'bg-[var(--green)]'
                      }`}
                    />
                  )}
                  <Icon size={18} active={active} />
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-[calc(100%+10px)] px-2.5 py-1 rounded-lg bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-medium whitespace-nowrap shadow-md z-40">
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 pt-2 border-t border-[var(--line)]">
          <button
            type="button"
            title={t.theme.toggle}
            onClick={() => setDark((d) => !d)}
            className="group relative w-11 h-11 rounded-[14px] grid place-items-center text-[var(--muted)] hover:bg-[var(--fill-1)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
            <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-[calc(100%+10px)] px-2.5 py-1 rounded-lg bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-medium whitespace-nowrap shadow-md z-40">
              {dark ? t.theme.light : t.theme.dark}
            </span>
          </button>

          <button
            type="button"
            title={`${state.current_human.display_name}（${t.nav.me}）`}
            onClick={() => setTab('me')}
            className={`group relative w-11 h-11 rounded-[14px] grid place-items-center transition-colors cursor-pointer ${
              tab === 'me' ? 'bg-[var(--fill-2)]' : 'hover:bg-[var(--fill-1)]'
            }`}
          >
            <AvatarOrb
              type="human"
              name={state.current_human.display_name}
              avatar={state.current_human.avatar || '3'}
              size={30}
            />
            <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-[calc(100%+10px)] px-2.5 py-1 rounded-lg bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-medium whitespace-nowrap shadow-md z-40">
              {state.current_human.display_name}
            </span>
          </button>
        </div>
      </aside>

      {/* Main View Stage */}
      {tab === 'messages' && (
        <MessagesView
          state={state}
          activeConvId={activeConvId}
          onSelectConv={setActiveConvId}
          onStateChange={setState}
          onOpenOnboarding={() => setShowOnboarding(true)}
          onOpenCouncil={(convId, councilId) => {
            setActiveConvId(convId);
            if (councilId) setActiveCouncilId(councilId);
            setTab('council');
          }}
        />
      )}

      {tab === 'contacts' && (
        <Suspense fallback={viewFallback}>
          <ContactsView
            state={state}
            onStateChange={setState}
            onOpenOnboarding={() => setShowOnboarding(true)}
            onOpenConv={(convId) => {
              setActiveConvId(convId);
              setTab('messages');
            }}
          />
        </Suspense>
      )}

      {tab === 'moments' && (
        <Suspense fallback={viewFallback}>
          <MomentsView state={state} onStateChange={setState} />
        </Suspense>
      )}

      {tab === 'supervision' && (
        <Suspense fallback={viewFallback}>
          <SupervisionView
            state={state}
            onStateChange={setState}
            onOpenConv={(convId) => {
              setActiveConvId(convId);
              setTab('messages');
            }}
          />
        </Suspense>
      )}

      {tab === 'council' && (
        <Suspense fallback={viewFallback}>
          <CouncilView
            state={state}
            activeConvId={activeConvId}
            activeCouncilId={activeCouncilId}
            onSelectCouncil={setActiveCouncilId}
            onStateChange={setState}
          />
        </Suspense>
      )}

      {tab === 'me' && (
        <Suspense fallback={viewFallback}>
          <MeView
            state={state}
            dark={dark}
            onToggleDark={() => setDark((d) => !d)}
            onStateChange={setState}
            onOpenOnboarding={() => setShowOnboarding(true)}
            onJumpTab={(nextTab) => setTab(nextTab)}
          />
        </Suspense>
      )}

      {showOnboarding && (
        <Suspense fallback={null}>
          <AgentOnboardingModal
            open={showOnboarding}
            state={state}
            ownerName={state.current_human.display_name}
            onClose={() => setShowOnboarding(false)}
            onStateChange={setState}
            onConnected={(nextState, createdConvId) => {
              setState(nextState);
              if (createdConvId) {
                setActiveConvId(createdConvId);
                setTab('messages');
              }
            }}
          />
        </Suspense>
      )}
      </div>
    </div>
  );
};
