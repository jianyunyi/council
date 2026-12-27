import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ExternalLink, RotateCw } from 'lucide-react';

export type PageEvent = {
  label: string;
  kind: 'started' | 'finished' | 'title' | 'popup';
  url?: string;
  title?: string;
};

interface Props {
  url: string;
  reload: number;
  covered: boolean;
  active?: boolean;
  onPage: (event: PageEvent) => void;
}

export function NativeBrowserPage(props: Props) {
  const { active = true } = props;
  const area = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  const layout = useRef(() => {});
  const retrySync = useRef(() => {});
  const [error, setError] = useState('');
  current.current = props;
  const native = isTauri();

  useLayoutEffect(() => layout.current(), [props.url, props.reload, props.covered, active]);

  useEffect(() => {
    if (!native) return;
    const element = area.current!;
    const label = 'browser-' + crypto.randomUUID();
    let disposed = false;
    let opened = false;
    let shown = false;
    let frame = 0;
    let lastBounds = '';
    let lastUrl = '';
    let pendingNavUrl = '';
    let lastReload = current.current.reload;
    let unlisten: (() => void) | undefined;
    let chain = Promise.resolve();
    const command = (action: string, payload = {}) => invoke('browser_view', { label, action, ...payload });
    const queue = (job: () => Promise<void>) => {
      chain = chain.then(job).catch(async (reason) => {
        if (!disposed) {
          if (shown) await command('hide').catch(() => {});
          shown = false;
          setError(String(reason));
        }
      });
    };

    const sync = async () => {
      if (disposed) return;
      const { url, reload, covered } = current.current;
      const rect = element.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const leftCss = Math.max(0, rect.left);
      const topCss = Math.max(0, rect.top);
      const rightCss = Math.min(innerWidth, rect.right);
      const bottomCss = Math.min(innerHeight, rect.bottom);
      const x = Math.ceil(leftCss * dpr);
      const y = Math.ceil(topCss * dpr);
      const bounds = [
        x,
        y,
        Math.floor(rightCss * dpr) - x,
        Math.floor(bottomCss * dpr) - y,
      ];
      if (covered || current.current.active === false || bounds[2] < 1 || bounds[3] < 1 || document.hidden) {
        if (opened && shown) await command('hide');
        shown = false;
        return;
      }
      if (!opened) {
        pendingNavUrl = url;
        await command('open', { url, bounds, physical: true });
        opened = shown = true;
        lastUrl = url;
        pendingNavUrl = '';
        lastBounds = bounds.join();
        lastReload = reload;
      } else {
        if (url !== lastUrl) {
          pendingNavUrl = url;
          await command('navigate', { url });
          lastUrl = url;
          pendingNavUrl = '';
        } else if (reload !== lastReload) {
          await command('reload');
        }
        lastReload = reload;
        if (!shown || bounds.join() !== lastBounds) {
          await command('bounds', { bounds, physical: true });
          lastBounds = bounds.join();
          shown = true;
        }
      }
      if (!disposed) setError('');
    };

    const refresh = () => {
      cancelAnimationFrame(frame);
      if (current.current.covered || current.current.active === false || document.hidden) queue(sync);
      else frame = requestAnimationFrame(() => queue(sync));
    };
    layout.current = refresh;
    retrySync.current = () => {
      setError('');
      queue(sync);
    };
    queue(async () => {
      unlisten = await listen<PageEvent>(
        'browser-page',
        ({ payload }) => {
          if (disposed || payload.label !== label) return;
          if (payload.kind === 'started') {
            if (pendingNavUrl && payload.url === pendingNavUrl) pendingNavUrl = '';
          }
          if (payload.kind === 'finished') {
            if (pendingNavUrl && payload.url !== pendingNavUrl) return;
            pendingNavUrl = '';
            lastUrl = payload.url ?? lastUrl;
          }
          current.current.onPage(payload);
        },
        { target: { kind: 'Webview', label: 'main' } }
      );
      if (disposed) return;
      await sync();
    });
    const observer = new ResizeObserver(refresh);
    observer.observe(element);
    // Adjacent panes can move the box without changing its dimensions.
    observer.observe(document.documentElement);
    window.addEventListener('resize', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      layout.current = () => {};
      retrySync.current = () => {};
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', refresh);
      document.removeEventListener('visibilitychange', refresh);
      queue(async () => {
        unlisten?.();
        if (opened) await command('close');
      });
    };
  }, [native]);

  if (!native) {
    return (
      <div
        ref={area}
        data-native-browser={active ? '' : undefined}
        className="w-full h-full flex flex-col bg-[var(--surface-canvas)]"
      >
        <div className="shrink-0 px-3 py-1.5 bg-[var(--surface-panel)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span>Web 预览模式 · 若目标网站禁止 iframe 嵌入，可在桌面端打开或外部窗口浏览</span>
          <a
            href={props.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-teal-600 dark:text-[#00C29F] hover:underline shrink-0"
          >
            <ExternalLink className="w-3 h-3" />
            <span>外部打开</span>
          </a>
        </div>
        <iframe
          key={`${props.url}#${props.reload}`}
          src={props.url}
          title={props.url}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          onLoad={() => props.onPage({ label: 'iframe', kind: 'finished', url: props.url })}
          className="w-full flex-1 border-0 bg-white"
        />
      </div>
    );
  }

  return (
    <div
      ref={area}
      data-native-browser={active ? '' : undefined}
      className="w-full h-full overflow-auto text-sm text-[var(--text-muted)]"
    >
      {!!error && (
        <div role="alert" className="p-4 flex items-center gap-3 text-rose-600 dark:text-rose-400">
          <span>无法打开网页：{error}</span>
          <button
            type="button"
            onClick={() => retrySync.current()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <RotateCw className="w-3 h-3" />
            <span>重试</span>
          </button>
        </div>
      )}
    </div>
  );
}
