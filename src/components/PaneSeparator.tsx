import { useEffect, useRef, useState } from "react";
import { useI18n } from "../utils/i18n";

const panes = {
  left: { axis: "x", direction: 1, min: 220, max: 380, initial: 272, label: ["调整左侧栏宽度", "Resize left sidebar"] },
  right: { axis: "x", direction: -1, min: 280, max: 460, initial: 332, label: ["调整右侧栏宽度", "Resize right sidebar"] },
  composer: { axis: "y", direction: -1, min: 46, max: 320, initial: null, label: ["调整消息输入区高度", "Resize message composer"] },
  terminal: { axis: "y", direction: -1, min: 116, max: 360, initial: 172, label: ["调整终端高度", "Resize terminal"] },
} as const;
const storageKey = "ai-council-pane-widths-v1";

type Pane = keyof typeof panes;
export type ResizePane = (pane: Pane, size: number | null, dragging?: boolean) => void;

function clamp(pane: Pane, value: number, limit: number = panes[pane].max) {
  return Math.min(limit, Math.max(panes[pane].min, Math.round(value)));
}

export function usePaneSizes() {
  const [sizes, setSizes] = useState<Record<Pane, number | null>>(() => {
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    } catch {
      saved = null;
    }
    return {
      left: restore("left", saved?.left ?? saved?.leftWidth),
      right: restore("right", saved?.right ?? saved?.rightWidth),
      composer: restore("composer", saved?.composer),
      terminal: restore("terminal", saved?.terminal),
    };
  });
  const [resizing, setResizing] = useState<Pane | null>(null);
  useEffect(() => {
    if (!resizing) localStorage.setItem(storageKey, JSON.stringify(sizes));
  }, [sizes, resizing]);

  const resizePane: ResizePane = (pane, size, dragging = false) => {
    setResizing(dragging ? pane : null);
    const next = size === null ? panes[pane].initial : clamp(pane, size);
    setSizes((current) => current[pane] === next ? current : { ...current, [pane]: next });
  };
  return { sizes, resizePane, resizing, stopResizing: () => setResizing(null) };
}

function restore(pane: Pane, size: unknown) {
  return typeof size === "number" && Number.isFinite(size) ? clamp(pane, size) : panes[pane].initial;
}

export function usePaneHeightLimit(pane: "composer" | "terminal", fraction: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState<number>(panes[pane].max);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setLimit(clamp(pane, element.clientHeight * fraction));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [pane, fraction]);
  return { ref, limit };
}

export function PaneSeparator({ pane, size, resize, onDragEnd, limit = panes[pane].max, className = "", controls }: {
  pane: Pane;
  size: number;
  resize: ResizePane;
  onDragEnd: () => void;
  limit?: number;
  className?: string;
  controls?: string;
}) {
  const { t } = useI18n();
  const { axis, direction, min, label: [zh, en] } = panes[pane];
  const horizontal = axis === "y";
  const label = t(zh, en);
  const drag = useRef<{ pointer: number; start: number; size: number } | null>(null);
  const startKey = horizontal ? "ArrowUp" : "ArrowLeft";
  const endKey = horizontal ? "ArrowDown" : "ArrowRight";
  const sizeWithinBounds = (value: number) => clamp(pane, value, limit);
  return (
    <div role="separator" aria-orientation={horizontal ? "horizontal" : "vertical"} aria-label={label} tabIndex={0}
      aria-valuenow={sizeWithinBounds(size)} aria-valuemin={min} aria-valuemax={limit} aria-controls={controls}
      title={label + t("（双击重置）", " (double-click to reset)")}
      className={(horizontal ? "h-2 cursor-row-resize" : "w-1.5 -mx-0.5 cursor-col-resize") + " relative grid shrink-0 place-items-center rounded-full touch-none hover:bg-teal-500/20 focus-visible:bg-teal-500/30 active:bg-teal-500/30 " + className}
      onKeyDown={(event) => {
        if (event.key !== startKey && event.key !== endKey) return;
        event.preventDefault();
        resize(pane, sizeWithinBounds(size + direction * (event.key === startKey ? -10 : 10)));
      }}
      onDoubleClick={() => resize(pane, null)}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, start: horizontal ? event.clientY : event.clientX, size };
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current || current.pointer !== event.pointerId) return;
        const position = horizontal ? event.clientY : event.clientX;
        const next = sizeWithinBounds(current.size + direction * (position - current.start));
        if (next !== size) resize(pane, next, true);
      }}
      onLostPointerCapture={(event) => {
        if (drag.current?.pointer !== event.pointerId) return;
        drag.current = null;
        onDragEnd();
      }}
    >
      <span aria-hidden="true" className={(horizontal ? "w-8 h-0.5" : "w-0.5 h-8") + " pointer-events-none rounded-full bg-[var(--text-muted)] opacity-40"} />
    </div>
  );
}
