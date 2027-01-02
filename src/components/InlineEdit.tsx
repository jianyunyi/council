import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

export interface InlineEditColors {
  textColor: string;
  mutedColor: string;
  fieldColor: string;
  lineColor: string;
  buttonColor: string;
  accent: string;
  checkColor: string;
}

export interface InlineEditProps {
  id?: string;
  label?: string;
  value: string;
  placeholder?: string;
  type?: 'text' | 'email';
  background?: string;
  font?: React.CSSProperties;
  colors?: Partial<InlineEditColors>;
  scale?: number;
  size?: 'sm' | 'md';
  /** Keep parent form state synced while typing so Submit buttons unlock immediately. */
  syncWhileTyping?: boolean;
  onChange: (value: string) => void;
  onSave?: (value: string) => void;
  className?: string;
  style?: React.CSSProperties;
}

const DEFAULT_FONT: React.CSSProperties = {
  fontFamily: 'Inter',
  fontWeight: 400,
  fontSize: 13.5,
};
const SYSTEM_SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const clampN = (v: unknown, lo: number, hi: number, d: number) =>
  Math.min(hi, Math.max(lo, typeof v === 'number' && Number.isFinite(v) ? v : d));

const DEFAULT_COLORS: InlineEditColors = {
  textColor: 'var(--text)',
  mutedColor: 'var(--muted)',
  fieldColor: 'var(--surface)',
  lineColor: 'var(--line)',
  buttonColor: 'var(--fill-1)',
  accent: '#fa7319',
  checkColor: '#ffffff',
};

const toward = (base: string, text: string, pct: number) =>
  `color-mix(in srgb, ${base}, ${text} ${pct}%)`;

const SLIDE = { type: 'spring' as const, bounce: 0.1, duration: 0.45 };

function PenIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
      <path d="m15 5 3 3" />
    </svg>
  );
}

function CheckIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export const InlineEdit: React.FC<InlineEditProps> = ({
  id,
  label,
  value,
  placeholder = '',
  type = 'text',
  background = 'transparent',
  font,
  colors,
  scale = 100,
  size = 'sm',
  syncWhileTyping = true,
  onChange,
  onSave,
  className = '',
  style,
}) => {
  const k = { ...DEFAULT_COLORS, ...colors };
  const accent = k.accent;
  const c = {
    surface: k.fieldColor,
    surfaceHot: toward(k.fieldColor, k.textColor, 2),
    button: k.buttonColor,
    buttonHot: toward(k.buttonColor, k.textColor, 5),
    line: k.lineColor,
    lineHot: toward(k.lineColor, k.textColor, 12),
    text: k.textColor,
    soft: k.mutedColor,
  };
  const f = { ...DEFAULT_FONT, ...(font ?? {}) };
  const zoom = clampN(scale, 50, 300, 100) / 100;

  const BTN = size === 'md' ? 40 : 32;
  const INSET = 4;
  const BORDER = 1;
  const height = BTN + (INSET + BORDER) * 2;
  const iconSize = size === 'md' ? 18 : 15;

  const [saved, setSaved] = useState(value);
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const [hot, setHot] = useState(false);
  const [fieldHot, setFieldHot] = useState(false);
  const onAccent = k.checkColor;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) {
      setSaved(value);
      setDraft(value);
    }
  }, [value, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.select();
    }
  }, [editing]);

  const start = () => {
    setSaved(value);
    setDraft(value);
    setEditing(true);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const save = () => {
    const next = draft.trim();
    setSaved(next);
    setDraft(next);
    setEditing(false);
    if (next !== value) onChange(next);
    onSave?.(next);
  };

  const cancel = () => {
    setDraft(saved);
    setEditing(false);
    if (syncWhileTyping && saved !== value) {
      onChange(saved);
    }
  };

  return (
    <div
      className={className}
      style={{
        width: '100%',
        background,
        boxSizing: 'border-box',
        fontSize: f.fontSize,
        letterSpacing: f.letterSpacing,
        fontFamily: f.fontFamily ? `${f.fontFamily}, ${SYSTEM_SANS}` : SYSTEM_SANS,
        fontWeight: f.fontWeight,
        fontStyle: f.fontStyle,
        zoom,
        ...style,
      }}
    >
      {label && (
        <label
          htmlFor={id}
          className="block text-[11.5px] font-medium text-[var(--text-2)] mb-1"
        >
          {label}
        </label>
      )}
      <motion.div
        animate={{
          boxShadow: editing
            ? `0 0 0 2px ${c.surface}, 0 0 0 4px ${accent}`
            : `0 0 0 0px ${c.surface}, 0 0 0 0px ${accent}`,
        }}
        onHoverStart={() => setFieldHot(true)}
        onHoverEnd={() => setFieldHot(false)}
        transition={{ duration: 0.2 }}
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          width: '100%',
          minWidth: 140,
          height,
          boxSizing: 'border-box',
          borderRadius: height,
          borderWidth: BORDER,
          borderStyle: 'solid',
          borderColor: editing ? accent : fieldHot ? c.lineHot : c.line,
          backgroundColor: !editing && fieldHot ? c.surfaceHot : c.surface,
          transition: 'border-color 0.2s, background-color 0.2s',
          overflow: 'hidden',
        }}
      >
        <input
          id={id}
          ref={inputRef}
          type={type}
          value={draft}
          readOnly={!editing}
          placeholder={placeholder}
          aria-label={label || placeholder}
          title={editing ? undefined : saved}
          onChange={(e) => {
            const nextVal = e.target.value;
            setDraft(nextVal);
            if (syncWhileTyping) onChange(nextVal);
          }}
          onClick={() => !editing && start()}
          onBlur={() => {
            if (editing) save();
          }}
          onKeyDown={(e) => {
            if (!editing) {
              if (e.key === 'Enter') {
                e.preventDefault();
                start();
              }
            } else if (e.key === 'Enter') {
              e.preventDefault();
              save();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            }
          }}
          style={{
            flex: 1,
            minWidth: 0,
            height: '100%',
            border: 0,
            outline: 'none',
            background: 'transparent',
            padding: `0 ${BTN + INSET + 8}px 0 ${INSET + 14}px`,
            font: 'inherit',
            color: editing ? c.text : fieldHot ? c.text : draft ? c.text : c.soft,
            cursor: 'text',
            textOverflow: editing ? 'clip' : 'ellipsis',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            caretColor: accent,
            transition: 'color 0.2s',
          }}
        />
        <AnimatePresence initial={false} mode="popLayout">
          <motion.button
            key={editing ? 'check' : 'pen'}
            type="button"
            aria-label={editing ? '保存' : '编辑'}
            onMouseDown={(e) => e.preventDefault()}
            onClick={editing ? save : start}
            initial={{ x: 48, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 48, opacity: 0 }}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.92 }}
            onHoverStart={() => setHot(true)}
            onHoverEnd={() => setHot(false)}
            transition={SLIDE}
            style={{
              position: 'absolute',
              right: INSET,
              top: 0,
              bottom: 0,
              margin: 'auto 0',
              width: BTN,
              height: BTN,
              borderRadius: '50%',
              border: editing ? 0 : `1px solid ${hot ? c.lineHot : c.line}`,
              background: editing ? accent : hot ? c.buttonHot : c.button,
              color: editing ? onAccent : hot ? c.text : c.soft,
              transition: 'color 0.15s, background-color 0.15s, border-color 0.15s',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            {editing ? <CheckIcon size={iconSize} /> : <PenIcon size={iconSize} />}
          </motion.button>
        </AnimatePresence>
      </motion.div>
    </div>
  );
};

export default InlineEdit;
