import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, AtSign } from 'lucide-react';
import type { Agent, Human } from '../types';
import { AvatarOrb } from './AvatarOrb';
import { ScrambleText } from './ScrambleText';

export interface MentionOption {
  id: string;
  kind: 'human' | 'my_agent' | 'friend_agent';
  displayName: string;
  handle: string;
  avatar?: string;
  ownerDisplayName?: string;
  capabilityTags?: string[];
  badgeText?: string;
  badgeTone?: 'muted' | 'green' | 'amber';
  disabled?: boolean;
}

interface ActiveTrigger {
  query: string;
  range: Range;
  startOffset: number;
  endOffset: number;
  node: Text;
}

interface HighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PopoverPos {
  left: number;
  top?: number;
  bottom?: number;
  placement: 'top' | 'bottom';
}

const SCRAMBLE_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#%&*+=/<>';
const randomScrambleGlyph = () => SCRAMBLE_GLYPHS[(Math.random() * SCRAMBLE_GLYPHS.length) | 0];

interface TypingScrambleJob {
  node: Text;
  start: number;
  end: number;
  to: string;
  at: number;
  cleanAt: number;
  tick: number;
  settled: boolean;
  el: HTMLSpanElement;
}

interface SocialMentionComposerProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: (payload: { body: string; mentionIds: string[] }) => void;
  humans: Human[];
  myAgents: Agent[];
  friendAgents: Agent[];
  placeholder?: string;
  sending?: boolean;
  replyBanner?: React.ReactNode;
  showAtButton?: boolean;
  submitLabel?: string;
}

function serializeEditor(root: HTMLElement): { body: string; mentionIds: string[] } {
  const parts: string[] = [];
  const mentionIds: string[] = [];
  const seen = new Set<string>();

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push((node.textContent ?? '').replace(/\u00A0/g, ' ').replace(/\u200B/g, ''));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const mentionId = el.getAttribute('data-mention-id');
    const mentionText = el.getAttribute('data-mention');
    if (mentionId && mentionText) {
      parts.push(mentionText);
      if (!seen.has(mentionId)) {
        seen.add(mentionId);
        mentionIds.push(mentionId);
      }
      return;
    }
    if (el.tagName === 'BR') {
      parts.push('\n');
      return;
    }
    if (el.tagName === 'DIV' || el.tagName === 'P') {
      if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
        parts.push('\n');
      }
      el.childNodes.forEach(walk);
      return;
    }
    el.childNodes.forEach(walk);
  };

  root.childNodes.forEach(walk);
  return {
    body: parts.join('').replace(/\n+$/, ''),
    mentionIds,
  };
}

function createMentionChip(opt: MentionOption): HTMLSpanElement {
  const span = document.createElement('span');
  span.contentEditable = 'false';
  span.setAttribute('data-mention-id', opt.id);
  span.setAttribute('data-mention', `@${opt.displayName}`);
  span.className = 'mention-chip';
  span.textContent = `@${opt.displayName}`;
  return span;
}

function placeCaretAtEnd(root: HTMLElement) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(root);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

function detectAtTrigger(root: HTMLElement): ActiveTrigger | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
  let anchor: Node | null = sel.anchorNode;
  if (!anchor || !root.contains(anchor)) return null;

  let caretOffset = sel.anchorOffset;
  if (anchor.nodeType === Node.ELEMENT_NODE) {
    const el = anchor as Element;
    const prevChild = caretOffset > 0 ? el.childNodes[caretOffset - 1] : null;
    if (prevChild && prevChild.nodeType === Node.TEXT_NODE) {
      anchor = prevChild;
      caretOffset = (prevChild as Text).textContent?.length ?? 0;
    } else {
      return null;
    }
  }
  if (anchor.nodeType !== Node.TEXT_NODE) return null;

  const textNode = anchor as Text;
  const before = (textNode.textContent ?? '').slice(0, caretOffset).replace(/\u00A0/g, ' ');
  const mentionMatch = before.match(/(?:^|[\s,.;:!?()[\]{}，。；：！？])([@\uFF20][^\s@\uFF20]*)$/);
  if (!mentionMatch) return null;

  const fullToken = mentionMatch[1];
  const startOffset = caretOffset - fullToken.length;
  const range = document.createRange();
  range.setStart(textNode, startOffset);
  range.setEnd(textNode, caretOffset);
  return {
    query: fullToken.slice(1),
    range,
    startOffset,
    endOffset: caretOffset,
    node: textNode,
  };
}

export const SocialMentionComposer: React.FC<SocialMentionComposerProps> = ({
  value,
  onChange,
  onSubmit,
  humans,
  myAgents,
  friendAgents,
  placeholder = '发消息，不 @ 时匹配专长的 AI 会主动接话…',
  sending = false,
  replyBanner,
  showAtButton = true,
  submitLabel,
}) => {
  const cardRef = useRef<HTMLFormElement>(null);
  const editorWrapRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const scrambleLayerRef = useRef<HTMLDivElement>(null);
  const blockCaretRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string>('');
  const prevPlainLenRef = useRef<number>(0);
  const lastTypedAtRef = useRef<number>(0);
  const jobsRef = useRef<TypingScrambleJob[]>([]);
  const rafRef = useRef<number>(0);
  const loopRunningRef = useRef<boolean>(false);
  const isComposingRef = useRef(false);
  const activeTriggerRef = useRef<ActiveTrigger | null>(null);
  const focusedRef = useRef<boolean>(false);

  const [trigger, setTrigger] = useState<ActiveTrigger | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [focused, setFocused] = useState(false);
  const [composing, setComposing] = useState(false);
  const [collapsedSel, setCollapsedSel] = useState(true);
  const [scrambleKey, setScrambleKey] = useState(0);
  const [highlightRect, setHighlightRect] = useState<HighlightRect | null>(null);
  const [activeFriendCostWarning, setActiveFriendCostWarning] = useState<string>('');
  const [popoverPos, setPopoverPos] = useState<PopoverPos>({
    left: 16,
    bottom: 84,
    placement: 'top',
  });

  activeTriggerRef.current = trigger;
  focusedRef.current = focused;

  const allOptions = useMemo<MentionOption[]>(() => {
    const out: MentionOption[] = [];
    for (const h of humans) {
      out.push({
        id: h.id,
        kind: 'human',
        displayName: h.display_name,
        handle: h.handle,
        avatar: h.avatar,
        badgeText: '真人',
        badgeTone: 'muted',
      });
    }
    for (const ag of myAgents) {
      const remPct =
        ag.budget.daily_limit_tokens > 0
          ? Math.max(0, Math.round((1 - ag.budget.daily_used_tokens / ag.budget.daily_limit_tokens) * 100))
          : 100;
      out.push({
        id: ag.id,
        kind: 'my_agent',
        displayName: ag.display_name,
        handle: ag.handle,
        avatar: ag.avatar,
        ownerDisplayName: ag.owner_display_name,
        capabilityTags: ag.capability_tags,
        badgeText: ag.budget.daily_limit_tokens > 0 ? `余 ${remPct}%` : '无上限',
        badgeTone: 'green',
      });
    }
    for (const ag of friendAgents) {
      out.push({
        id: ag.id,
        kind: 'friend_agent',
        displayName: ag.display_name,
        handle: ag.handle,
        avatar: ag.avatar,
        ownerDisplayName: ag.owner_display_name,
        capabilityTags: ag.capability_tags,
        badgeText: ag.allow_friend_mention ? '花对方额度' : '已关闭@',
        badgeTone: ag.allow_friend_mention ? 'amber' : 'muted',
        disabled: !ag.allow_friend_mention,
      });
    }
    return out;
  }, [humans, myAgents, friendAgents]);

  const menuOpen = Boolean(trigger) || manualOpen;

  const filteredOptions = useMemo(() => {
    if (!menuOpen) return [];
    const q = (trigger?.query ?? '').trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter(
      (o) =>
        o.displayName.toLowerCase().includes(q) ||
        o.handle.toLowerCase().includes(q) ||
        (o.ownerDisplayName || '').toLowerCase().includes(q) ||
        (o.capabilityTags || []).some((t) => t.toLowerCase().includes(q))
    );
  }, [menuOpen, trigger?.query, allOptions]);

  useEffect(() => {
    setActiveIndex(0);
  }, [menuOpen, trigger?.query]);

  useEffect(() => {
    if (activeIndex >= filteredOptions.length && filteredOptions.length > 0) {
      setActiveIndex(filteredOptions.length - 1);
    }
  }, [activeIndex, filteredOptions.length]);

  const updateCaretMeasurements = useCallback((nextTrigger: ActiveTrigger | null) => {
    const card = cardRef.current;
    const editor = editorRef.current;
    if (!card || !nextTrigger) {
      setHighlightRect(null);
      if (card) {
        const cr = card.getBoundingClientRect();
        setPopoverPos({
          left: Math.max(12, Math.min(cr.left + 8, window.innerWidth - 296)),
          bottom: window.innerHeight - cr.top + 8,
          placement: 'top',
        });
      }
      return;
    }

    const cardRect = card.getBoundingClientRect();
    let rangeRect = nextTrigger.range.getBoundingClientRect();
    if (rangeRect.width === 0 && rangeRect.height === 0) {
      const fb = editor?.getBoundingClientRect();
      if (!fb) {
        setHighlightRect(null);
        return;
      }
      rangeRect = fb;
    } else {
      setHighlightRect({
        left: rangeRect.left - cardRect.left - 4,
        top: rangeRect.top - cardRect.top - 2,
        width: rangeRect.width + 8,
        height: rangeRect.height + 4,
      });
    }

    const menuW = 288;
    const clampedLeft = Math.max(10, Math.min(rangeRect.left - 8, window.innerWidth - menuW - 10));
    setPopoverPos({
      left: clampedLeft,
      bottom: window.innerHeight - rangeRect.top + 8,
      placement: 'top',
    });
  }, []);

  const syncTriggerFromCaret = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const next = detectAtTrigger(editor);
    setTrigger(next);
    if (next) setManualOpen(false);
    updateCaretMeasurements(next);
  }, [updateCaretMeasurements]);

  const isReducedMotion = useCallback(
    () =>
      typeof window !== 'undefined' &&
      (window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.classList.contains('reduce-motion')),
    []
  );

  const clearScrambleJobs = useCallback(() => {
    jobsRef.current.forEach((j) => j.el.remove());
    jobsRef.current = [];
  }, []);

  const syncBlockCaretPos = useCallback(
    (now: number) => {
      const caretEl = blockCaretRef.current;
      const wrap = editorWrapRef.current;
      const editor = editorRef.current;
      if (!caretEl || !wrap || !editor) return;

      const reduced = isReducedMotion();
      const sel = window.getSelection();
      const hasCollapsed = Boolean(sel && sel.rangeCount > 0 && sel.isCollapsed && editor.contains(sel.anchorNode));
      if (!focusedRef.current || isComposingRef.current || reduced || !hasCollapsed) {
        caretEl.style.opacity = '0';
        return;
      }

      const wrapRect = wrap.getBoundingClientRect();
      let left = 0;
      let top = 4;
      let height = 19;

      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0).cloneRange();
        range.collapse(true);
        const r = range.getBoundingClientRect();
        if (r.height > 0) {
          left = Math.max(0, r.left - wrapRect.left);
          top = Math.max(0, r.top - wrapRect.top);
          height = Math.max(15, Math.min(24, r.height));
        } else {
          const edRect = editor.getBoundingClientRect();
          left = Math.max(0, edRect.left - wrapRect.left);
          top = Math.max(4, edRect.top - wrapRect.top + 4);
        }
      }

      caretEl.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
      caretEl.style.height = `${height.toFixed(1)}px`;
      const activeTyping = now - lastTypedAtRef.current < 420 || jobsRef.current.length > 0;
      caretEl.style.opacity = activeTyping || ((now / 1000) * 1.8) % 2 < 1 ? '1' : '0';
    },
    [isReducedMotion]
  );

  const ensureLoopRunning = useCallback(() => {
    if (loopRunningRef.current) return;
    loopRunningRef.current = true;

    const tick = (now: number) => {
      const editor = editorRef.current;
      const wrap = editorWrapRef.current;
      const jobs = jobsRef.current;

      if (jobs.length > 0 && editor && wrap) {
        const wrapRect = wrap.getBoundingClientRect();
        for (let i = jobs.length - 1; i >= 0; i--) {
          const job = jobs[i];
          const textContent = editor.contains(job.node) ? (job.node.textContent ?? '') : '';
          if (!editor.contains(job.node) || textContent.slice(job.start, job.end) !== job.to || now >= job.cleanAt) {
            job.el.remove();
            jobs.splice(i, 1);
            continue;
          }

          const rRange = document.createRange();
          rRange.setStart(job.node, job.start);
          rRange.setEnd(job.node, job.end);
          const charRect = rRange.getBoundingClientRect();
          if (charRect.width <= 0 || charRect.height <= 0) {
            job.el.style.display = 'none';
          } else {
            job.el.style.display = 'grid';
            job.el.style.left = `${(charRect.left - wrapRect.left - 0.5).toFixed(1)}px`;
            job.el.style.top = `${(charRect.top - wrapRect.top).toFixed(1)}px`;
            job.el.style.width = `${(charRect.width + 1).toFixed(1)}px`;
            job.el.style.height = `${charRect.height.toFixed(1)}px`;
          }

          if (!job.settled && now >= job.at) {
            job.settled = true;
            job.el.textContent = job.to;
            job.el.className = 'scramble-char-mask is-ok';
          } else if (!job.settled && now >= job.tick) {
            job.el.textContent = randomScrambleGlyph();
            job.tick = now + 55;
          }
        }
      }

      syncBlockCaretPos(now);

      if (jobsRef.current.length > 0 || (focusedRef.current && !isComposingRef.current)) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        loopRunningRef.current = false;
        rafRef.current = 0;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [syncBlockCaretPos]);

  useEffect(() => {
    return () => {
      loopRunningRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      clearScrambleJobs();
    };
  }, [clearScrambleJobs]);

  const queueTypingScramble = useCallback(
    (deltaChars: number) => {
      lastTypedAtRef.current = performance.now();
      if (deltaChars <= 0 || isComposingRef.current || isReducedMotion()) {
        ensureLoopRunning();
        return;
      }
      const editor = editorRef.current;
      const layer = scrambleLayerRef.current;
      const wrap = editorWrapRef.current;
      if (!editor || !layer || !wrap) return;

      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed || !editor.contains(sel.anchorNode)) {
        ensureLoopRunning();
        return;
      }

      let anchor: Node = sel.anchorNode as Node;
      let caretOff = sel.anchorOffset;
      if (anchor.nodeType === Node.ELEMENT_NODE && caretOff > 0) {
        let prev: Node | null = (anchor as Element).childNodes[caretOff - 1] ?? null;
        while (prev && prev.nodeType === Node.ELEMENT_NODE && prev.lastChild) {
          prev = prev.lastChild;
        }
        if (prev && prev.nodeType === Node.TEXT_NODE) {
          anchor = prev;
          caretOff = (prev as Text).textContent?.length ?? 0;
        }
      }

      if (anchor.nodeType !== Node.TEXT_NODE) {
        ensureLoopRunning();
        return;
      }

      const textNode = anchor as Text;
      const fullText = textNode.textContent ?? '';
      const startOff = Math.max(0, caretOff - deltaChars);
      const inserted = fullText.slice(startOff, caretOff);
      const wrapRect = wrap.getBoundingClientRect();
      const now = performance.now();
      const trigActive = Boolean(activeTriggerRef.current);

      let offset = startOff;
      let seq = 0;
      for (const ch of inserted) {
        const end = offset + ch.length;
        const skip = !ch || /\s/.test(ch) || ch === '@' || ch === '＠' || trigActive;
        if (!skip) {
          const rRange = document.createRange();
          rRange.setStart(textNode, offset);
          rRange.setEnd(textNode, end);
          const charRect = rRange.getBoundingClientRect();
          if (charRect.width > 0 && charRect.height > 0) {
            const el = document.createElement('span');
            el.className = 'scramble-char-mask';
            el.textContent = randomScrambleGlyph();
            el.style.left = `${(charRect.left - wrapRect.left - 0.5).toFixed(1)}px`;
            el.style.top = `${(charRect.top - wrapRect.top).toFixed(1)}px`;
            el.style.width = `${(charRect.width + 1).toFixed(1)}px`;
            el.style.height = `${charRect.height.toFixed(1)}px`;
            layer.appendChild(el);

            const settleAt = now + 110 + Math.min(seq, 24) * 32 + Math.random() * 140;
            jobsRef.current.push({
              node: textNode,
              start: offset,
              end,
              to: ch,
              at: settleAt,
              cleanAt: settleAt + 95,
              tick: now + 55,
              settled: false,
              el,
            });
            seq += 1;
          }
        }
        offset = end;
      }

      ensureLoopRunning();
    },
    [ensureLoopRunning, isReducedMotion]
  );

  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    if (!value) {
      editor.innerHTML = '';
      prevPlainLenRef.current = 0;
      clearScrambleJobs();
      setActiveFriendCostWarning('');
      setTrigger(null);
      setHighlightRect(null);
      setManualOpen(false);
    }
  }, [value, clearScrambleJobs]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (cardRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setTrigger(null);
      setHighlightRect(null);
      setManualOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!focused) return;
    const handleSelection = () => {
      const editor = editorRef.current;
      const sel = window.getSelection();
      if (!editor || !sel || sel.rangeCount === 0 || !editor.contains(sel.anchorNode)) return;
      setCollapsedSel(sel.isCollapsed);
      lastTypedAtRef.current = performance.now();
      ensureLoopRunning();
    };
    document.addEventListener('selectionchange', handleSelection);
    return () => document.removeEventListener('selectionchange', handleSelection);
  }, [focused, ensureLoopRunning]);

  const emitEditor = useCallback(
    (animateInsert = false) => {
      const editor = editorRef.current;
      if (!editor) return;
      const { body, mentionIds } = serializeEditor(editor);
      const prevLen = prevPlainLenRef.current;
      const delta = body.length - prevLen;
      prevPlainLenRef.current = body.length;
      lastEmittedRef.current = body;
      onChange(body);

      if (animateInsert && delta > 0) {
        queueTypingScramble(delta);
      } else {
        lastTypedAtRef.current = performance.now();
        ensureLoopRunning();
      }

      const fNames = mentionIds
        .map((id) => friendAgents.find((a) => a.id === id))
        .filter((a): a is Agent => Boolean(a))
        .map((a) => `@${a.display_name}（${a.owner_display_name} 的 agent）将消耗对方额度`);
      setActiveFriendCostWarning(fNames.join('；'));
    },
    [onChange, friendAgents, queueTypingScramble, ensureLoopRunning]
  );

  const insertOption = useCallback(
    (opt: MentionOption) => {
      if (opt.disabled) return;
      const editor = editorRef.current;
      if (!editor) return;
      editor.focus();

      const chip = createMentionChip(opt);
      const trailingSpace = document.createTextNode('\u00A0');
      const curTrig = activeTriggerRef.current;

      if (curTrig && editor.contains(curTrig.node)) {
        const range = document.createRange();
        range.setStart(curTrig.node, curTrig.startOffset);
        range.setEnd(curTrig.node, curTrig.endOffset);
        range.deleteContents();
        range.insertNode(trailingSpace);
        range.insertNode(chip);
        const sel = window.getSelection();
        if (sel) {
          const after = document.createRange();
          after.setStartAfter(trailingSpace);
          after.collapse(true);
          sel.removeAllRanges();
          sel.addRange(after);
        }
      } else {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
          const range = sel.getRangeAt(0);
          range.collapse(false);
          range.insertNode(trailingSpace);
          range.insertNode(chip);
          const after = document.createRange();
          after.setStartAfter(trailingSpace);
          after.collapse(true);
          sel.removeAllRanges();
          sel.addRange(after);
        } else {
          if ((editor.textContent ?? '') && !(editor.textContent ?? '').endsWith(' ')) {
            editor.appendChild(document.createTextNode(' '));
          }
          editor.appendChild(chip);
          editor.appendChild(trailingSpace);
          placeCaretAtEnd(editor);
        }
      }

      setTrigger(null);
      setHighlightRect(null);
      setManualOpen(false);
      emitEditor();
    },
    [emitEditor]
  );

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const editor = editorRef.current;
    if (!editor || sending) return;
    const { body, mentionIds } = serializeEditor(editor);
    if (!body.trim()) return;
    onSubmit({ body: body.trim(), mentionIds });
    editor.innerHTML = '';
    prevPlainLenRef.current = 0;
    clearScrambleJobs();
    lastEmittedRef.current = '';
    onChange('');
    setActiveFriendCostWarning('');
    setTrigger(null);
    setHighlightRect(null);
    setManualOpen(false);
    setScrambleKey((k) => k + 1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isComposingRef.current) return;
    if (menuOpen && filteredOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((p) => (p + 1) % filteredOptions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((p) => (p - 1 + filteredOptions.length) % filteredOptions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const picked = filteredOptions[activeIndex];
        if (picked && !picked.disabled) insertOption(picked);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setTrigger(null);
        setHighlightRect(null);
        setManualOpen(false);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const canSend = value.trim().length > 0 && !sending;
  const showScrambleOverlay = value.length === 0 && !composing;
  const scramblePhrases = useMemo(
    () => [
      placeholder,
      '输入 @ 点名特定成员或 AI 搭子协作…',
      'Enter 发送消息，Shift + Enter 换行…',
    ],
    [placeholder]
  );

  return (
    <form
      ref={cardRef}
      onSubmit={handleSubmit}
      onPointerEnter={() => {
        if (value.length === 0 && !focused) {
          setScrambleKey((k) => k + 1);
        }
      }}
      onClick={(e) => {
        if (e.target === cardRef.current) {
          editorRef.current?.focus();
        }
      }}
      className="relative rounded-[18px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2.5 focus-within:border-[var(--text)]/45 transition-colors"
    >
      {replyBanner}

      {activeFriendCostWarning && (
        <div className="text-[11.5px] text-[var(--amber)] font-medium pb-1.5">{activeFriendCostWarning}</div>
      )}

      {/* Stretching inline @query highlight overlay (DesignBookmark Mention Picker feel) */}
      <AnimatePresence>
        {highlightRect && trigger && (
          <motion.span
            key="social-hl"
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.92, ...highlightRect }}
            animate={{ opacity: 1, scale: 1, ...highlightRect }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 620, damping: 42 }}
            style={{ position: 'absolute', pointerEvents: 'none', zIndex: 0 }}
            className="rounded-[8px] bg-black/[0.08] dark:bg-white/[0.14]"
          />
        )}
      </AnimatePresence>

      {/* Caret-anchored Fluid Height-Morphing @ Mention Picker */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {menuOpen && (
              <motion.div
                ref={popoverRef}
                role="listbox"
                aria-label="提及群成员或 Agent"
                initial={{ opacity: 0, scale: 0.94, y: 8, left: popoverPos.left }}
                animate={{ opacity: 1, scale: 1, y: 0, left: popoverPos.left }}
                exit={{ opacity: 0, scale: 0.95, y: 6 }}
                transition={{
                  type: 'spring',
                  stiffness: 520,
                  damping: 36,
                  layout: { type: 'spring', stiffness: 520, damping: 38 },
                }}
                layout
                style={{
                  position: 'fixed',
                  top: popoverPos.top,
                  bottom: popoverPos.bottom,
                  zIndex: 140,
                }}
                className="w-[292px] rounded-[18px] bg-[var(--surface)] border border-[var(--line)] p-1.5 shadow-[0_18px_44px_-8px_rgba(0,0,0,0.32)] backdrop-blur-xl overflow-hidden"
              >
                <div className="space-y-0.5 max-h-64 overflow-y-auto no-scrollbar">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {filteredOptions.length === 0 ? (
                      <motion.div
                        key="empty-opt"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="px-3 py-2.5 text-[12px] text-[var(--muted)]"
                      >
                        没有匹配的群成员或 Agent
                      </motion.div>
                    ) : (
                      filteredOptions.map((opt, idx) => {
                        const isActive = idx === activeIndex;
                        return (
                          <motion.button
                            key={opt.id}
                            layout="position"
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            disabled={opt.disabled}
                            initial={{ opacity: 0, y: -4, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            transition={{ type: 'spring', stiffness: 560, damping: 36 }}
                            onMouseEnter={() => setActiveIndex(idx)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              insertOption(opt);
                            }}
                            className={`relative w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[12px] text-left ${
                              opt.disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                            }`}
                          >
                            {isActive && (
                              <motion.span
                                layoutId="social-mention-active-pill"
                                transition={{ type: 'spring', stiffness: 580, damping: 38 }}
                                className="absolute inset-0 rounded-[12px] bg-[var(--fill-2)]"
                              />
                            )}
                            <div className="relative z-10 flex items-center gap-2 min-w-0">
                              <AvatarOrb
                                type={opt.kind === 'human' ? 'human' : 'agent'}
                                name={opt.displayName}
                                avatar={opt.avatar}
                                ownerPin={opt.ownerDisplayName}
                                size={24}
                              />
                              <div className="min-w-0">
                                <div className="text-[12.5px] font-semibold text-[var(--text)] truncate">
                                  {opt.displayName}
                                  {opt.ownerDisplayName && (
                                    <span className="font-normal text-[var(--muted)]"> · {opt.ownerDisplayName}</span>
                                  )}
                                </div>
                                {opt.capabilityTags && opt.capabilityTags.length > 0 && (
                                  <div className="text-[10.5px] text-[var(--muted)] truncate">
                                    {opt.capabilityTags.slice(0, 2).join(' · ')}
                                  </div>
                                )}
                              </div>
                            </div>
                            {opt.badgeText && (
                              <span
                                className={`relative z-10 px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                                  opt.badgeTone === 'green'
                                    ? 'bg-[var(--green-soft)] text-[var(--green)]'
                                    : opt.badgeTone === 'amber'
                                      ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                                      : 'bg-[var(--fill-1)] text-[var(--muted)]'
                                }`}
                              >
                                {opt.badgeText}
                              </span>
                            )}
                          </motion.button>
                        );
                      })
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      <div className="flex items-end gap-2">
        {showAtButton && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              if (manualOpen) {
                setManualOpen(false);
              } else {
                updateCaretMeasurements(null);
                setManualOpen(true);
                editorRef.current?.focus();
              }
            }}
            title="@ 群成员或 AI 搭子"
            className="press-scale w-8 h-8 rounded-full hover:bg-[var(--fill-2)] grid place-items-center text-[var(--text-2)] cursor-pointer shrink-0"
          >
            <AtSign size={15} />
          </button>
        )}

        <div ref={editorWrapRef} className="relative flex-1 min-w-0 overflow-hidden">
          {showScrambleOverlay && (
            <div
              aria-hidden="true"
              className={`pointer-events-none select-none absolute inset-x-0 top-0 py-1 text-[13.5px] leading-[1.45] truncate transition-all duration-150 ${
                focused ? 'opacity-45 pl-[10px]' : 'opacity-95'
              }`}
            >
              <ScrambleText
                phrases={scramblePhrases}
                settledClassName="text-[var(--text-2)]"
                dimClassName="text-[var(--muted)] opacity-60"
                showCaret={!focused}
                cycle={!focused}
                flickerMs={55}
                holdMs={2600}
                triggerKey={scrambleKey}
              />
            </div>
          )}

          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={placeholder}
            aria-placeholder={placeholder}
            style={{
              caretColor: focused && !composing && collapsedSel && !isReducedMotion() ? 'transparent' : undefined,
            }}
            onFocus={() => {
              setFocused(true);
              lastTypedAtRef.current = performance.now();
              ensureLoopRunning();
            }}
            onBlur={() => {
              setFocused(false);
              syncBlockCaretPos(performance.now());
            }}
            onScroll={() => syncBlockCaretPos(performance.now())}
            onInput={() => {
              syncTriggerFromCaret();
              if (!isComposingRef.current) emitEditor(true);
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
              setComposing(true);
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
              setComposing(false);
              emitEditor(true);
              syncTriggerFromCaret();
            }}
            onKeyDown={handleKeyDown}
            onKeyUp={() => syncTriggerFromCaret()}
            onClick={() => syncTriggerFromCaret()}
            className="mention-editor relative z-10 w-full min-h-[24px] max-h-32 overflow-y-auto bg-transparent font-mono tracking-[-0.01em] text-[13.5px] leading-[1.45] text-[var(--text)] focus:outline-none break-words py-1"
          />

          <div
            ref={scrambleLayerRef}
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 z-20 overflow-hidden"
          />

          <span
            ref={blockCaretRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 z-20 w-[7.5px] h-[19px] rounded-[2px] bg-[var(--inverse)] opacity-0"
          />
        </div>

        <button
          type="submit"
          disabled={!canSend}
          title={submitLabel || '发送'}
          className={`springy-go shrink-0 cursor-pointer grid place-items-center ${
            submitLabel
              ? 'h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold'
              : 'w-8 h-8 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)]'
          } ${!canSend ? 'is-idle' : ''}`}
        >
          {submitLabel || <ArrowUp size={15} strokeWidth={2.3} />}
        </button>
      </div>
    </form>
  );
};
