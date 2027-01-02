import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Search } from 'lucide-react';
import { isAppReducedMotion } from '../utils/motion';

export interface MorphSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  icon?: React.ReactNode;
}

interface MorphSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: MorphSelectOption[];
  ariaLabel?: string;
  id?: string;
  icon?: React.ReactNode;
  placeholder?: string;
  size?: 'xs' | 'sm' | 'md';
  variant?: 'ghost' | 'surface' | 'card' | 'pill';
  align?: 'left' | 'right';
  placement?: 'auto' | 'up' | 'down';
  searchable?: boolean;
  className?: string;
  menuMinWidth?: number;
  disabled?: boolean;
}

export const MorphSelect: React.FC<MorphSelectProps> = ({
  value,
  onChange,
  options,
  ariaLabel,
  id,
  icon,
  placeholder = '请选择…',
  size = 'sm',
  variant = 'surface',
  align = 'left',
  placement = 'auto',
  searchable,
  className = '',
  menuMinWidth = 190,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    openUp: boolean;
  }>({ top: 0, left: 0, width: menuMinWidth, maxHeight: 0, openUp: false });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const highlightLayoutId = useId();

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const showSearch = searchable ?? options.length >= 8;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) =>
      `${opt.label} ${opt.value} ${opt.description ?? ''} ${opt.badge ?? ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [options, query]);

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 10;
    const gap = 6;
    const viewportBottom = window.innerHeight - margin;
    const clampTop = (y: number) => Math.max(margin, Math.min(y, viewportBottom));
    const above = clampTop(rect.top - gap);
    const below = clampTop(rect.bottom + gap);
    const spaceAbove = above - margin;
    const spaceBelow = viewportBottom - below;
    const minHeight = showSearch ? 92 : 48;
    const openUp =
      placement === 'up'
        ? spaceAbove >= minHeight || spaceAbove >= spaceBelow
        : placement === 'down'
        ? spaceBelow < minHeight && spaceAbove > spaceBelow
        : spaceBelow < Math.min(240, options.length * 36 + (showSearch ? 48 : 16)) && spaceAbove > spaceBelow;
    const width = Math.min(Math.max(rect.width, menuMinWidth), Math.max(0, window.innerWidth - 2 * margin));
    const alignedLeft = align === 'right' ? rect.right - width : rect.left;
    const left = Math.max(margin, Math.min(alignedLeft, window.innerWidth - width - margin));
    setCoords({ top: openUp ? above : below, left, width, maxHeight: openUp ? spaceAbove : spaceBelow, openUp });
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const idx = Math.max(0, options.findIndex((o) => o.value === value));
    setActiveIndex(idx);

    const focusTimer = window.requestAnimationFrame(() => {
      if (showSearch) searchInputRef.current?.focus();
    });

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(focusTimer);
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, options, value, showSearch]);

  useLayoutEffect(() => {
    if (!open) return;
    const update = (event?: Event) => {
      if (event?.target instanceof Node && menuRef.current?.contains(event.target)) return;
      computePosition();
    };
    update();
    const observer = new ResizeObserver(() => update());
    if (triggerRef.current) observer.observe(triggerRef.current);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, align, menuMinWidth, options.length, placement, showSearch]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      if (!open) {
        e.preventDefault();
        setOpen(true);
      }
    }
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    if (filteredOptions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % filteredOptions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + filteredOptions.length) % filteredOptions.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = filteredOptions[activeIndex];
      if (picked) {
        onChange(picked.value);
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
  };

  const sizeClass =
    size === 'xs'
      ? 'h-7 px-2.5 text-[11.5px] gap-1.5'
      : size === 'md'
      ? 'h-9 px-3 text-[13px] gap-2'
      : 'h-8 px-2.5 text-[12px] gap-1.5';

  const variantClass =
    variant === 'pill'
      ? 'rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[var(--text)] border border-transparent'
      : variant === 'ghost'
      ? 'rounded-xl bg-transparent hover:bg-[var(--fill-2)] text-[var(--text)] border border-transparent'
      : variant === 'card'
      ? 'rounded-xl bg-[var(--surface)] hover:bg-[var(--fill-1)] text-[var(--text)] border border-[var(--line)]'
      : 'rounded-xl bg-[var(--surface-2)] hover:bg-[var(--fill-1)] text-[var(--text)] border border-[var(--line)]';

  const reduced = isAppReducedMotion();

  const menuNode =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                role="listbox"
                aria-label={ariaLabel}
                onKeyDown={handleMenuKeyDown}
                initial={
                  reduced
                    ? { opacity: 1 }
                    : {
                        opacity: 0,
                        scale: 0.94,
                        y: coords.openUp ? 8 : -8,
                      }
                }
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={
                  reduced
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        scale: 0.96,
                        y: coords.openUp ? 6 : -6,
                      }
                }
                transition={
                  reduced
                    ? { duration: 0.08 }
                    : { type: 'spring', stiffness: 360, damping: 24, mass: 0.85 }
                }
                style={{
                  position: 'fixed',
                  left: `${coords.left}px`,
                  top: `${coords.top}px`,
                  width: `${coords.width}px`,
                  maxHeight: coords.maxHeight,
                  translate: coords.openUp ? '0 -100%' : undefined,
                  transformOrigin: coords.openUp ? 'bottom center' : 'top center',
                  visibility: coords.maxHeight > 0 ? undefined : 'hidden',
                  zIndex: 140,
                }}
                className="flex flex-col overflow-hidden rounded-[15px] bg-[var(--surface)] border border-[var(--line)] shadow-[0_14px_38px_-10px_rgba(0,0,0,0.28)] p-1.5 text-left"
              >
                {showSearch && (
                  <div className="shrink-0 px-1.5 pb-1.5 mb-1 border-b border-[var(--line)]">
                    <div className="flex items-center gap-1.5 h-7 px-2 rounded-lg bg-[var(--fill-1)]">
                      <Search className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={query}
                        onChange={(e) => {
                          setQuery(e.target.value);
                          setActiveIndex(0);
                        }}
                        placeholder="筛选选项..."
                        className="w-full min-w-0 bg-transparent text-[12px] text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div ref={listRef} className="min-h-0 max-h-[240px] overflow-y-auto no-scrollbar space-y-0.5">
                  {filteredOptions.length === 0 ? (
                    <div className="px-3 py-4 text-center text-[12px] text-[var(--muted)]">没有匹配的选项</div>
                  ) : (
                    filteredOptions.map((opt, idx) => {
                      const isSelected = opt.value === value;
                      const isHighlighted = idx === activeIndex;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => {
                            onChange(opt.value);
                            setOpen(false);
                            triggerRef.current?.focus();
                          }}
                          className={`relative w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[10px] text-left cursor-pointer transition-colors ${
                            isSelected
                              ? 'text-[var(--text)] font-semibold'
                              : isHighlighted
                              ? 'text-[var(--text)]'
                              : 'text-[var(--text-2)] hover:text-[var(--text)]'
                          }`}
                        >
                          {isHighlighted && (
                            <motion.span
                              layoutId={reduced ? undefined : `morph-hl-${highlightLayoutId}`}
                              transition={
                                reduced
                                  ? { duration: 0 }
                                  : { type: 'spring', stiffness: 520, damping: 34 }
                              }
                              aria-hidden="true"
                              className={`absolute inset-0 rounded-[10px] pointer-events-none ${
                                isSelected ? 'bg-[var(--fill-2)]' : 'bg-[var(--fill-1)]'
                              }`}
                            />
                          )}
                          {!isHighlighted && isSelected && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-0 rounded-[10px] bg-[var(--fill-2)] pointer-events-none"
                            />
                          )}
                          <div className="relative z-10 flex items-center gap-2 min-w-0 flex-1">
                            {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                            <div className="min-w-0 flex-1">
                              <div className="text-[12px] truncate">{opt.label}</div>
                              {opt.description && (
                                <div className="text-[10.5px] font-mono text-[var(--muted)] truncate mt-0.5">
                                  {opt.description}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="relative z-10 flex items-center gap-1.5 shrink-0">
                            {opt.badge && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--fill-2)] text-[var(--muted)]">
                                {opt.badge}
                              </span>
                            )}
                            {isSelected && <Check className="w-3.5 h-3.5 text-[var(--green)]" />}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleTriggerKeyDown}
        className={`press-scale inline-flex items-center justify-between font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none ${sizeClass} ${variantClass} ${
          open ? 'ring-1 ring-[var(--text)]/30' : ''
        } ${className}`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {selectedOption?.icon || icon ? (
            <span className="shrink-0 flex items-center">{selectedOption?.icon || icon}</span>
          ) : null}
          <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={reduced ? { duration: 0.1 } : { type: 'spring', stiffness: 420, damping: 24 }}
          className="shrink-0 flex items-center"
        >
          <ChevronDown className={`w-3.5 h-3.5 ${open ? 'text-[var(--text)]' : 'text-[var(--muted)]'}`} />
        </motion.span>
      </button>
      {menuNode}
    </>
  );
};
