import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type PageEvent = { label: string; kind: 'started' | 'finished' | 'title' | 'popup'; url?: string; title?: string };

interface Props {
  url: string;
  reload: number;
  covered: boolean;
  onPage: (event: PageEvent) => void;
}

export function NativeBrowserPage(props: Props) {
  const area = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  const layout = useRef(() => {});
  const [error, setError] = useState('');
  current.current = props;

  useLayoutEffect(() => layout.current(), [props.url, props.reload, props.covered]);

  useEffect(() => {
    if (!isTauri()) return;
    const element = area.current!;
    const label = 'browser-' + crypto.randomUUID();
    let disposed = false;
    let opened = false;
    let shown = false;
    let frame = 0;
    let lastBounds = '';
    let lastUrl = '';
    let latestNavigation = '';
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
      const x = Math.max(0, Math.ceil(rect.left));
      const y = Math.max(0, Math.ceil(rect.top));
      const bounds = [x, y, Math.floor(Math.min(innerWidth, rect.right)) - x, Math.floor(Math.min(innerHeight, rect.bottom)) - y];
      if (covered || bounds[2] < 1 || bounds[3] < 1 || document.hidden) {
        if (opened && shown) await command('hide');
        shown = false;
        return;
      }
      if (!opened) {
        await command('open', { url, bounds });
        opened = shown = true;
        lastUrl = url;
        lastBounds = bounds.join();
        lastReload = reload;
      } else {
        if (url !== lastUrl) {
          latestNavigation = url;
          await command('navigate', { url });
          lastUrl = url;
        } else if (reload !== lastReload) {
          await command('reload');
        }
        lastReload = reload;
        if (!shown || bounds.join() !== lastBounds) {
          await command('bounds', { bounds });
          lastBounds = bounds.join();
          shown = true;
        }
      }
      if (!disposed) setError('');
    };

    const refresh = () => {
      cancelAnimationFrame(frame);
      if (current.current.covered || document.hidden) queue(sync);
      else frame = requestAnimationFrame(() => queue(sync));
    };
    layout.current = refresh;
    queue(async () => {
      unlisten = await listen<PageEvent>('browser-page', ({ payload }) => {
        if (disposed || payload.label !== label) return;
        if (payload.kind === 'started') latestNavigation = payload.url ?? '';
        if (payload.kind === 'finished') {
          if (lastUrl && current.current.url !== lastUrl && payload.url !== current.current.url) return;
          if (latestNavigation && payload.url !== latestNavigation) return;
          lastUrl = payload.url ?? lastUrl;
        }
        current.current.onPage(payload);
      }, { target: { kind: 'Webview', label: 'main' } });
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
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', refresh);
      document.removeEventListener('visibilitychange', refresh);
      queue(async () => {
        unlisten?.();
        if (opened) await command('close');
      });
    };
  }, []);

  return <div ref={area} data-native-browser className="w-full h-full overflow-auto text-sm text-[var(--text-muted)]">
    {!isTauri() && <p className="p-4">请在 Council 桌面应用中打开此网页。</p>}
    {!!error && <p role="alert" className="p-4">无法打开网页。{error}</p>}
  </div>;
}
