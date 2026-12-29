import React, { useState } from 'react';
import {
  Check,
  Copy,
  ArrowUpRight,
  Monitor,
  Tablet,
  Smartphone,
  Download,
} from 'lucide-react';
import { ThemeMode, WorkspaceView } from '../types/council';
import { CouncilBrandIcon, ModelRouteIcon } from './ModelIcons';

const AI_COUNCIL_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <linearGradient id="bg" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#171B21" />
      <stop offset="100%" stop-color="#0B0C0E" />
    </linearGradient>
    <linearGradient id="bladeTeal" x1="18" y1="10" x2="48" y2="24" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38BDF8" />
      <stop offset="100%" stop-color="#00C29F" />
    </linearGradient>
    <linearGradient id="bladeSlate" x1="16" y1="12" x2="44" y2="48" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#E2E8F0" />
      <stop offset="100%" stop-color="#475569" />
    </linearGradient>
    <linearGradient id="core" x1="25" y1="25" x2="39" y2="39" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#5EEAD4" />
      <stop offset="100%" stop-color="#00C29F" />
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#bg)" stroke="#2A303B" stroke-width="1.5" />
  <g transform="translate(8,8) scale(2)">
    <path d="M8.2 4.1C12.2 2.0 17.2 3.1 19.8 7.0C16.0 5.3 11.8 5.6 8.6 8.3Z" fill="url(#bladeTeal)" />
    <path d="M8.2 4.1C12.2 2.0 17.2 3.1 19.8 7.0C16.0 5.3 11.8 5.6 8.6 8.3Z" transform="rotate(90 12 12)" fill="url(#bladeSlate)" />
    <path d="M8.2 4.1C12.2 2.0 17.2 3.1 19.8 7.0C16.0 5.3 11.8 5.6 8.6 8.3Z" transform="rotate(180 12 12)" fill="url(#bladeTeal)" />
    <path d="M8.2 4.1C12.2 2.0 17.2 3.1 19.8 7.0C16.0 5.3 11.8 5.6 8.6 8.3Z" transform="rotate(270 12 12)" fill="url(#bladeSlate)" />
    <path d="M12 8.4L15.6 12L12 15.6L8.4 12Z" fill="url(#core)" />
    <path d="M12 10.1L13.9 12L12 13.9L10.1 12Z" fill="#CCFBF1" fill-opacity="0.92" />
  </g>
</svg>`;

interface DesignSpecViewProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigateView: (view: WorkspaceView) => void;
}

interface ReferenceMapping {
  reference: string;
  tier: string;
  patternBorrowed: string;
  implementedIn: string;
  targetView: WorkspaceView;
}

const REFERENCE_MAPPINGS: ReferenceMapping[] = [
  {
    reference: 'Offloop · Multi-Agent Channel',
    tier: 'Tier 1 · Core Skeleton',
    patternBorrowed:
      '3-column desktop shell (channels + deliberation stream + AI roster with custom model SVG emblems & Read/Write permission toggles)',
    implementedIn: 'LeftSidebar + DeliberationView + RightPanel',
    targetView: 'deliberation',
  },
  {
    reference: 'Polylane · PR + Thread + Report',
    tier: 'Tier 1 · Review Desk',
    patternBorrowed:
      'PR list with +add/-del tabular counts, model origin icon, investigation trail, and Recommendations Apply Patch panel',
    implementedIn: 'LeftSidebar PRs + ReviewView + RightPanel',
    targetView: 'review',
  },
  {
    reference: 'Poolside · AI Sandbox + Diff + Push',
    tier: 'Tier 1 · AI Exclusive Workspace',
    patternBorrowed:
      'Files / Diff / Terminal / Preview segmented workspace + Upload to Shared PR button + Magpie model selector',
    implementedIn: 'SandboxView + DeliberationView Composer',
    targetView: 'sandbox',
  },
  {
    reference: 'Tines · Branch Tree & Needs-You Card',
    tier: 'Tier 1 · Worktree & Approval',
    patternBorrowed:
      'Git worktree branch lineage with model attribution, phase round bar, and Needs-You write permission approval card',
    implementedIn: 'WorktreeView + DeliberationView',
    targetView: 'worktrees',
  },
  {
    reference: 'Relume · Streaming Step Stream',
    tier: 'Tier 1 · Implicit Steps',
    patternBorrowed:
      'Carried out X/Y tasks collapsible step rows, inline created/modified code previews, artifact cards, and Queue follow-up',
    implementedIn: 'DeliberationView Stream & Code Preview',
    targetView: 'deliberation',
  },
  {
    reference: 'Curated · Krellix Design System',
    tier: 'Tier 2 · Dark Tokens',
    patternBorrowed:
      'Near-black #0B0C0E canvas, #00C29F teal @mention signal, #BA88FF violet AI accent, #FF8D28 amber approval state',
    implementedIn: 'CSS Variables (.dark) + Dual-Theme Toggle',
    targetView: 'deliberation',
  },
  {
    reference: 'Mobbin · Linear Web Home Screen',
    tier: 'Tier 2 · Nav & Skills',
    patternBorrowed:
      'Compact Shared Workspace file tree and /skill slash command popover anchored directly inside the composer',
    implementedIn: 'LeftSidebar + DeliberationView /skill Popover',
    targetView: 'deliberation',
  },
];

const ARCHITECTURE_LAYERS = [
  {
    layer: 'Desktop Shell & FS Guard',
    stack: 'Tauri v2 (Rust)',
    responsibility: 'Isolates AI sandboxes under .council-sandboxes/ and enforces user write approval before flushing to Shared Workspace.',
  },
  {
    layer: 'Frontend Workspace UI',
    stack: 'React / Next.js + Tailwind v4',
    responsibility: '3-pane responsive workspace, implicit streaming steps, inline code diff previews, and worktree graph.',
  },
  {
    layer: 'Magpie API Gateway',
    stack: 'NestJS / Node.js',
    responsibility: 'Bridges open-source Magpie multi-model APIs (DeepSeek, GPT, Claude, Kimi, Gemini) via 512-cap SSE ring buffer.',
  },
  {
    layer: 'Concurrent Sandbox Runner',
    stack: 'Go Engine',
    responsibility: 'Bounded WorkerPool dispatching parallel model tasks, worktree git operations, and race-checked test runs.',
  },
];

const RESPONSIVE_CODE_SNIPPET = `/* Responsive 3-Pane AI Council Desktop Shell (Tauri + React + Tailwind v4) */
<div className="h-dvh flex flex-col bg-[var(--surface-canvas)]">
  <TopBar activeView={view} onSelectView={setView} onOpenSummonModal={openModal} />

  {/* Mobile/Tablet Workspace Drawer Bar (< xl) */}
  <div className="xl:hidden flex items-center justify-between px-3 py-2 border-b">
    <button onClick={() => setLeftDrawerOpen(true)}>Workspace</button>
    <ViewSwitcherMobile value={view} onChange={setView} />
    <button onClick={() => setRightDrawerOpen(true)}>AI Roster</button>
  </div>

  {/* Adaptive Grid:
      - Mobile (<768px): 1 column + slide-over left/right drawers
      - Tablet/Laptop (768px-1279px): 260px Left Rail + 1fr Main + Right Drawer
      - Desktop (>=1280px): 260px Left + 1fr Center + 340px Right */}
  <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[260px_1fr] xl:grid-cols-[260px_1fr_340px]">
    <aside className="hidden md:block min-h-0 overflow-hidden"><LeftSidebar /></aside>
    <main className="min-w-0 min-h-0 overflow-hidden"><ActiveWorkspaceView /></main>
    <aside className="hidden xl:block min-h-0 overflow-hidden"><RightPanel /></aside>
  </div>
</div>`;

export const DesignSpecView: React.FC<DesignSpecViewProps> = ({
  theme,
  onToggleTheme,
  onNavigateView,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedSvg, setCopiedSvg] = useState(false);
  const [emblemLoadError, setEmblemLoadError] = useState(false);
  const [activeBreakpoint, setActiveBreakpoint] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(RESPONSIVE_CODE_SNIPPET).then(
      () => {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      },
      () => setCopiedCode(false),
    );
  };

  const handleCopySvg = () => {
    navigator.clipboard?.writeText(AI_COUNCIL_LOGO_SVG).then(
      () => {
        setCopiedSvg(true);
        setTimeout(() => setCopiedSvg(false), 2000);
      },
      () => setCopiedSvg(false),
    );
  };

  const handleDownloadSvg = () => {
    const blob = new Blob([AI_COUNCIL_LOGO_SVG], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ai-council-logo.svg';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto bg-[var(--surface-canvas)] p-4 sm:p-6 space-y-6">
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
        <div>
          <h1 className="text-lg sm:text-xl font-semibold text-[var(--text-primary)]">
            AI Council Desktop Architecture &amp; Design Blueprint
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1">
            Tauri + React/Next.js + NestJS + Go + Magpie Multi-Model API · Responsive UI Specification
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          Preview {theme === 'dark' ? 'Offloop Light' : 'Krellix Dark'} Tokens
        </button>
      </div>

      {/* 00. Brand Logo & Tauri Desktop Icon */}
      <section className="max-w-5xl mx-auto space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2">
            <CouncilBrandIcon className="w-4 h-4 text-zinc-900 dark:text-white" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              00. Brand Identity &amp; Tauri Desktop Logo System
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopySvg}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedSvg ? (
                <>
                  <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                  <span>Copied SVG</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy SVG</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download SVG</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-4">
          <div className="p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] flex flex-col items-center justify-between gap-3">
            <div className="w-36 h-36 rounded-3xl overflow-hidden bg-[#0B0C0E] border border-white/10 shadow-sm flex items-center justify-center">
              {!emblemLoadError ? (
                <img
                  src={new URL('../assets/images/ai_council_logo_1798036752329.jpg',import.meta.url).href}
                  alt="AI Council Desktop App Icon — 4 interlocking origami blades converging around a glowing emerald shared workspace core"
                  referrerPolicy="no-referrer"
                  onError={() => setEmblemLoadError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <CouncilBrandIcon className="w-20 h-20 text-white" />
              )}
            </div>
            <div className="text-center space-y-0.5">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Desktop App Emblem (1024px)
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                4-Model Vortex · Shared Core
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Design Symbolism &amp; Scalable Vector Lockups
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Four interlocking geometric blades (DeepSeek, GPT, Claude, Kimi via Magpie) orbit a central{' '}
                <span className="font-mono text-teal-700 dark:text-[#00C29F]">#00C29F</span> diamond core—representing autonomous AI sandboxes converging on one user-governed Shared Workspace.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-lg bg-[#0B0C0E] border border-zinc-800 flex flex-col justify-between gap-3">
                <span className="text-[11px] font-mono text-zinc-400">Krellix Dark · #0B0C0E</span>
                <div className="flex items-center gap-2.5 text-white">
                  <CouncilBrandIcon className="w-7 h-7 shrink-0" />
                  <span className="font-display font-bold text-sm tracking-tight">AI Council</span>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-stone-200 flex flex-col justify-between gap-3">
                <span className="text-[11px] font-mono text-stone-500">Offloop Light · #FAF9F7</span>
                <div className="flex items-center gap-2.5 text-zinc-900">
                  <CouncilBrandIcon className="w-7 h-7 shrink-0" />
                  <span className="font-display font-bold text-sm tracking-tight">AI Council</span>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex flex-col justify-between gap-3">
                <span className="text-[11px] font-mono text-[var(--text-muted)]">Monochrome · 16px / 24px</span>
                <div className="flex items-center gap-4 text-[var(--text-primary)]">
                  <CouncilBrandIcon className="w-4 h-4 shrink-0" monochrome />
                  <CouncilBrandIcon className="w-6 h-6 shrink-0" monochrome />
                  <img
                    src="/logo.svg"
                    alt="AI Council SVG Favicon Preview"
                    className="w-6 h-6 rounded-md shrink-0"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 01. Desktop Tech Stack & Magpie Flow */}
      <section className="max-w-5xl mx-auto space-y-3">
        <div className="flex items-center gap-2">
          <ModelRouteIcon className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            01. Tauri + Magpie Shared Workspace Architecture
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {ARCHITECTURE_LAYERS.map((item) => (
            <div
              key={item.layer}
              className="p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-1.5"
            >
              <div className="text-xs font-mono text-teal-700 dark:text-[#00C29F]">
                {item.stack}
              </div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                {item.layer}
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {item.responsibility}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 02. Reference-to-Component Matrix */}
      <section className="max-w-5xl mx-auto space-y-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          02. Reference Checklist to Component Mapping
        </h2>

        <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[var(--surface-panel)] border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-3 px-4 font-medium">Reference Source</th>
                  <th className="py-3 px-4 font-medium">Extracted Pattern</th>
                  <th className="py-3 px-4 font-medium">Component Module</th>
                  <th className="py-3 px-4 font-medium text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {REFERENCE_MAPPINGS.map((row) => (
                  <tr
                    key={row.reference}
                    className="hover:bg-[var(--surface-panel)]/60 transition-colors"
                  >
                    <td className="py-3 px-4 align-top">
                      <div className="font-semibold text-[var(--text-primary)]">
                        {row.reference}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {row.tier}
                      </div>
                    </td>
                    <td className="py-3 px-4 align-top text-[var(--text-secondary)] max-w-md leading-relaxed">
                      {row.patternBorrowed}
                    </td>
                    <td className="py-3 px-4 align-top font-mono text-[11px] text-[var(--text-primary)]">
                      {row.implementedIn}
                    </td>
                    <td className="py-3 px-4 align-top text-right">
                      <button
                        type="button"
                        onClick={() => onNavigateView(row.targetView)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-[#00C29F] hover:underline cursor-pointer whitespace-nowrap"
                      >
                        <span>Open</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 03. Responsive Breakpoints & Layout Blueprint */}
      <section className="max-w-5xl mx-auto space-y-3 pb-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            03. Responsive Breakpoints &amp; Layout Shell Code
          </h2>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] w-fit">
            {(
              [
                { id: 'desktop', label: 'Desktop (>=1280px)', icon: Monitor },
                { id: 'tablet', label: 'Tablet (768px)', icon: Tablet },
                { id: 'mobile', label: 'Mobile (<768px)', icon: Smartphone },
              ] as const
            ).map((bp) => {
              const Icon = bp.icon;
              return (
                <button
                  key={bp.id}
                  type="button"
                  onClick={() => setActiveBreakpoint(bp.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                    activeBreakpoint === bp.id
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{bp.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-3">
          {activeBreakpoint === 'desktop' && (
            <div className="grid grid-cols-[200px_1fr_240px] gap-3 h-36 text-xs">
              <div className="rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] p-3 flex flex-col justify-between">
                <span className="font-semibold text-[var(--text-primary)]">Left Rail (260px)</span>
                <span className="text-[var(--text-muted)]">AI Roles (Magpie) + Channels + Sandboxes</span>
              </div>
              <div className="rounded-lg bg-[var(--surface-panel)] border border-teal-600/40 dark:border-[#00C29F]/40 p-3 flex flex-col justify-between">
                <span className="font-semibold text-[var(--text-primary)]">Center Workspace (1fr)</span>
                <span className="text-[var(--text-muted)]">Deliberation + Live Diffs / Review / Sandbox / Worktrees</span>
              </div>
              <div className="rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] p-3 flex flex-col justify-between">
                <span className="font-semibold text-[var(--text-primary)]">Right Inspector (340px)</span>
                <span className="text-[var(--text-muted)]">Shared Files + PRs &amp; Recommendations</span>
              </div>
            </div>
          )}

          {activeBreakpoint === 'tablet' && (
            <div className="grid grid-cols-[190px_1fr] gap-3 h-36 text-xs">
              <div className="rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] p-3 flex flex-col justify-between">
                <span className="font-semibold text-[var(--text-primary)]">Left Rail (260px)</span>
                <span className="text-[var(--text-muted)]">Visible md–lg</span>
              </div>
              <div className="rounded-lg bg-[var(--surface-panel)] border border-teal-600/40 dark:border-[#00C29F]/40 p-3 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--text-primary)]">Main Viewport (1fr)</span>
                  <span className="font-mono text-[11px] text-teal-700 dark:text-[#00C29F]">
                    + Right Slide-Over Drawer
                  </span>
                </div>
                <span className="text-[var(--text-muted)]">Preserves &gt;=520px reading &amp; diff width</span>
              </div>
            </div>
          )}

          {activeBreakpoint === 'mobile' && (
            <div className="max-w-xs mx-auto rounded-lg bg-[var(--surface-panel)] border border-teal-600/40 dark:border-[#00C29F]/40 p-3 h-36 flex flex-col justify-between text-xs">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                <span className="font-mono text-[11px]">Drawer: Shared</span>
                <span className="font-semibold text-[var(--text-primary)]">Single Column</span>
                <span className="font-mono text-[11px]">Drawer: Magpie</span>
              </div>
              <span className="text-[var(--text-muted)]">
                Sticky bar &lt; 15% viewport · Touch targets &gt;= 44px · Horizontal scrollable view tabs
              </span>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#0B0C0E] text-zinc-200 border border-[var(--border-hairline)] overflow-hidden">
          <div className="px-4 py-2.5 bg-[#121418] border-b border-white/10 flex items-center justify-between">
            <span className="text-xs font-mono text-zinc-400">
              src/App.tsx · Responsive Shell Layout Blueprint
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-white/10 hover:bg-white/15 text-zinc-100 transition-colors cursor-pointer"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#00C29F]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy TSX</span>
                </>
              )}
            </button>
          </div>
          <pre className="p-4 overflow-x-auto font-mono text-xs leading-6 text-zinc-300">
            {RESPONSIVE_CODE_SNIPPET}
          </pre>
        </div>
      </section>
    </div>
  );
};
