import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useI18n } from '../utils/i18n';
import { isAppReducedMotion } from '../utils/motion';
import {
  CircleCheck,
  CircleX,
  Info,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';

export type ToastKind = 'success' | 'info' | 'error' | 'warning';
export type ToastItem = {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
  action?: { label: string; onClick: () => void };
};

const ICON: Record<ToastKind, LucideIcon> = {
  success: CircleCheck,
  info: Info,
  error: CircleX,
  warning: TriangleAlert,
};

const W = 340;
const H = 64;
const SHOWN = 3;
/* a touch under critical: it settles with a hint of give, no wobble */
const SPRING = { type: 'spring', stiffness: 380, damping: 34, mass: 1 } as const;

export function ToastStack({
  toasts,
  onDismiss,
  peek = 14,
  gap = 10,
  corner = 20,
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  peek?: number;
  gap?: number;
  corner?: number;
}) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const open = hovered || focused;
  const reduced = isAppReducedMotion();
  const visible = toasts.slice(0, SHOWN);
  const oldest = visible.at(-1)?.id;
  useEffect(() => {
    if (open || oldest === undefined) return;
    const timer = window.setTimeout(() => onDismiss(oldest), 6200);
    return () => window.clearTimeout(timer);
  }, [oldest, open, onDismiss]);
  const listH = Math.max(1, visible.length) * H + Math.max(0, visible.length - 1) * gap;
  const stackH = Math.max(1, visible.length) * H + Math.max(0, visible.length - 1) * peek;
  const frameH = listH;

  const place = (index: number) => {
    if (open) {
      return { y: (frameH - listH) / 2 + (visible.length - 1 - index) * (H + gap), scale: 1 };
    }
    const depth = Math.min(index, SHOWN - 1);
    return {
      y: (frameH - stackH) / 2 + (visible.length - 1 - depth) * peek,
      scale: 1 - depth * 0.05,
    };
  };

  return (
    <div
      className="tst"
      role="region"
      aria-label={t('通知', 'Notifications')}
      data-open={open || undefined}
      style={{
        width: W,
        height: frameH,
        ['--tst-r' as string]: `${corner}px`,
      } as CSSProperties}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <AnimatePresence initial={false}>
      {visible.map((toast, index) => {
        const Icon = ICON[toast.kind];
        const position = place(index);
        const front = index === 0;
        return (
          <motion.div
            key={toast.id}
            className="tst-toast"
            data-kind={toast.kind}
            data-front={front || undefined}
            style={{ height: H, zIndex: SHOWN - index }}
            initial={{ y: position.y + 24, scale: 1, opacity: 0, x: 0 }}
            animate={{ y: position.y, scale: position.scale, opacity: 1, x: 0 }}
            exit={{ x: reduced ? 0 : 32, opacity: 0 }}
            transition={reduced ? { duration: 0 } : SPRING}
            aria-hidden={!open && !front ? true : undefined}
          >
            <span className="tst-icon">
              <Icon size={18} strokeWidth={2} aria-hidden="true" />
            </span>
            <span className="tst-text">
              <b>{toast.title}</b>
              {toast.body && <span title={toast.body}>{toast.body}</span>}
            </span>
            {toast.action && (
              <button
                type="button"
                className="tst-act"
                tabIndex={open || front ? 0 : -1}
                onClick={toast.action.onClick}
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              className="tst-x"
              aria-label={t('关闭通知', 'Dismiss notification')}
              tabIndex={open || front ? 0 : -1}
              onClick={(event) => {
                event.currentTarget.blur();
                onDismiss(toast.id);
              }}
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </motion.div>
        );
      })}
      </AnimatePresence>
    </div>
  );
}

export function useToastStack() {
  const nextId = useRef(1);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = nextId.current++;
      setToasts((current) => [{ ...toast, id }, ...current].slice(0, SHOWN));
      return id;
    },
    [],
  );

  return { toasts, push, dismiss };
}
