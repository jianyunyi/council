import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, AtSign, Cpu, Slash } from 'lucide-react';
import { AgentMember, SkillCommand } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';

export interface MentionPickerComposerHandle {
  focus: () => void;
  insertTrigger: (trigger: '@' | '/') => void;
}

interface MentionPickerComposerProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: (val: string) => void;
  agents: AgentMember[];
  skills: SkillCommand[];
  dmAgent?: AgentMember;
  selectedModel: string;
  onSelectModel: (model: string) => void;
  isStreaming: boolean;
  sendOnEnter?: boolean;
  fontSize?: number;
}

interface ActiveTrigger {
  kind: 'mention' | 'skill';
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

const ORB_GRADIENTS: Record<string, string> = {
  'ag-deepseek': 'radial-gradient(circle at 30% 25%, #60a5fa 0%, #2563eb 52%, #00c29f 100%)',
  'ag-gpt': 'radial-gradient(circle at 30% 25%, #5eead4 0%, #0d9488 58%, #0f766e 100%)',
  'ag-claude': 'radial-gradient(circle at 30% 25%, #fcd34d 0%, #f97316 55%, #ea580c 100%)',
  'ag-kimi': 'radial-gradient(circle at 30% 25%, #f9a8d4 0%, #c084fc 52%, #7c3aed 100%)',
};

function getOrbGradient(agent: AgentMember): string {
  if (ORB_GRADIENTS[agent.id]) return ORB_GRADIENTS[agent.id];
  return `radial-gradient(circle at 30% 25%, ${agent.accentHex}dd 0%, ${agent.accentHex} 65%, #18181b 100%)`;
}

function serializeEditor(root: HTMLElement): string {
  const parts: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push((node.textContent ?? '').replace(/\u00A0/g, ' ').replace(/\u200B/g, ''));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const mention = el.getAttribute('data-mention');
    if (mention) {
      parts.push(mention);
      return;
    }
    const skill = el.getAttribute('data-skill');
    if (skill) {
      parts.push(skill);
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
  return parts.join('').replace(/\n+$/, '');
}

function createChipElement(
  kind: 'mention' | 'skill',
  token: string,
  displayLabel: string
): HTMLSpanElement {
  const span = document.createElement('span');
  span.contentEditable = 'false';
  if (kind === 'mention') {
    span.setAttribute('data-mention', token);
    span.className = 'mention-chip';
  } else {
    span.setAttribute('data-skill', token);
    span.className = 'skill-chip';
  }
  span.textContent = displayLabel;
  return span;
}

function populateEditor(
  root: HTMLElement,
  value: string,
  agents: AgentMember[],
  skills: SkillCommand[]
) {
  root.innerHTML = '';
  if (!value) return;

  const agentByHandle = new Map<string, AgentMember>();
  agents.forEach((a) => agentByHandle.set(a.handle.toLowerCase(), a));
  const skillSet = new Set(skills.map((s) => s.command.toLowerCase()));

  const regex = /(@[a-zA-Z0-9_-]+|\/[a-z0-9-]+|\n)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(value)) !== null) {
    if (match.index > lastIndex) {
      root.appendChild(document.createTextNode(value.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token === '\n') {
      root.appendChild(document.createElement('br'));
    } else if (token.startsWith('@')) {
      const ag = agentByHandle.get(token.toLowerCase());
      if (ag) {
        root.appendChild(createChipElement('mention', ag.handle, `@${ag.name}`));
      } else {
        root.appendChild(document.createTextNode(token));
      }
    } else if (token.startsWith('/')) {
      if (skillSet.has(token.toLowerCase())) {
        root.appendChild(createChipElement('skill', token, token));
      } else {
        root.appendChild(document.createTextNode(token));
      }
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < value.length) {
    root.appendChild(document.createTextNode(value.slice(lastIndex)));
  }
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

function detectTrigger(root: HTMLElement, allowMentions: boolean): ActiveTrigger | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
  const anchor = sel.anchorNode;
  if (!anchor || !root.contains(anchor) || anchor.nodeType !== Node.TEXT_NODE) {
    return null;
  }

  const textNode = anchor as Text;
  const caretOffset = sel.anchorOffset;
  const before = (textNode.textContent ?? '').slice(0, caretOffset).replace(/\u00A0/g, ' ');

  if (allowMentions) {
    const mentionMatch = before.match(/(?:^|[\s,.;:!?()[\]{}])(@[^\s@]*)$/);
    if (mentionMatch) {
      const fullToken = mentionMatch[1];
      const startOffset = caretOffset - fullToken.length;
      const range = document.createRange();
      range.setStart(textNode, startOffset);
      range.setEnd(textNode, caretOffset);
      return {
        kind: 'mention',
        query: fullToken.slice(1),
        range,
        startOffset,
        endOffset: caretOffset,
        node: textNode,
      };
    }
  }

  const skillMatch = before.match(/(?:^|\s)(\/[a-zA-Z0-9_-]*)$/);
  if (skillMatch) {
    const fullToken = skillMatch[1];
    const startOffset = caretOffset - fullToken.length;
    const range = document.createRange();
    range.setStart(textNode, startOffset);
    range.setEnd(textNode, caretOffset);
    return {
      kind: 'skill',
      query: fullToken.slice(1),
      range,
      startOffset,
      endOffset: caretOffset,
      node: textNode,
    };
  }

  return null;
}

export const MentionPickerComposer = React.forwardRef<
  MentionPickerComposerHandle,
  MentionPickerComposerProps
>(
  (
    {
      value,
      onChange,
      onSubmit,
      agents,
      skills,
      dmAgent,
      selectedModel,
      onSelectModel,
      isStreaming,
      sendOnEnter = true,
      fontSize = 14,
    },
    ref
  ) => {
    const cardRef = useRef<HTMLFormElement>(null);
    const editorRef = useRef<HTMLDivElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);
    const lastEmittedRef = useRef<string>('');
    const isComposingRef = useRef(false);
    const activeTriggerRef = useRef<ActiveTrigger | null>(null);

    const [trigger, setTrigger] = useState<ActiveTrigger | null>(null);
    const [manualMode, setManualMode] = useState<'mention' | 'skill' | null>(null);
    const [activeIndex, setActiveIndex] = useState(0);
    const [highlightRect, setHighlightRect] = useState<HighlightRect | null>(null);
    const [popoverPos, setPopoverPos] = useState<PopoverPos>({
      left: 14,
      bottom: 68,
      placement: 'top',
    });

    activeTriggerRef.current = trigger;

    const enabledAgents = useMemo(
      () => agents.filter((a) => a.enabledInWorkspace),
      [agents]
    );

    const activeMenuKind: 'mention' | 'skill' | null =
      trigger?.kind ?? manualMode;

    const filteredAgents = useMemo(() => {
      if (activeMenuKind !== 'mention') return [];
      const q = (trigger?.query ?? '').trim().toLowerCase();
      if (!q) return enabledAgents;
      return enabledAgents.filter(
        (ag) =>
          ag.name.toLowerCase().includes(q) ||
          ag.handle.slice(1).toLowerCase().includes(q) ||
          ag.model.toLowerCase().includes(q) ||
          ag.role.toLowerCase().includes(q)
      );
    }, [activeMenuKind, trigger?.query, enabledAgents]);

    const filteredSkills = useMemo(() => {
      if (activeMenuKind !== 'skill') return [];
      const q = (trigger?.query ?? '').trim().toLowerCase();
      if (!q) return skills;
      return skills.filter(
        (s) =>
          s.command.slice(1).toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q)
      );
    }, [activeMenuKind, trigger?.query, skills]);

    const itemCount =
      activeMenuKind === 'mention'
        ? filteredAgents.length
        : activeMenuKind === 'skill'
        ? filteredSkills.length
        : 0;

    // Reset active highlight to first row when query or menu kind changes
    useEffect(() => {
      setActiveIndex(0);
    }, [activeMenuKind, trigger?.query]);

    // Clamp activeIndex if filtered list shrinks
    useEffect(() => {
      if (activeIndex >= itemCount && itemCount > 0) {
        setActiveIndex(itemCount - 1);
      }
    }, [itemCount, activeIndex]);

    const updateCaretMeasurements = useCallback((nextTrigger: ActiveTrigger | null) => {
      const card = cardRef.current;
      if (!card || !nextTrigger) {
        setHighlightRect(null);
        return;
      }

      const cardRect = card.getBoundingClientRect();
      const rangeRect = nextTrigger.range.getBoundingClientRect();

      if (rangeRect.width === 0 && rangeRect.height === 0) {
        setHighlightRect(null);
        return;
      }

      const relLeft = rangeRect.left - cardRect.left;
      const relTop = rangeRect.top - cardRect.top;

      setHighlightRect({
        left: relLeft - 4,
        top: relTop - 2,
        width: rangeRect.width + 8,
        height: rangeRect.height + 4,
      });

      const menuW = nextTrigger.kind === 'skill' ? 320 : 268;
      const clampedLeft = Math.max(8, Math.min(relLeft - 8, cardRect.width - menuW - 8));

      const estHeight = Math.min(280, Math.max(88, 56 * Math.max(1, 3)));
      const spaceBelow = window.innerHeight - rangeRect.bottom;

      if (spaceBelow >= estHeight + 18) {
        setPopoverPos({
          left: Math.max(8, clampedLeft),
          top: relTop + rangeRect.height + 10,
          placement: 'bottom',
        });
      } else {
        setPopoverPos({
          left: Math.max(8, clampedLeft),
          bottom: cardRect.height - relTop + 10,
          placement: 'top',
        });
      }
    }, []);

    const syncTriggerFromCaret = useCallback(() => {
      const editor = editorRef.current;
      if (!editor) return;
      const next = detectTrigger(editor, !dmAgent);
      setTrigger(next);
      if (next) {
        setManualMode(null);
      }
      updateCaretMeasurements(next);
    }, [dmAgent, updateCaretMeasurements]);

    // Sync external value changes (quick prompts, sidebar @mention, Browser quote, submit reset)
    useLayoutEffect(() => {
      const editor = editorRef.current;
      if (!editor) return;
      if (value === lastEmittedRef.current) return;

      lastEmittedRef.current = value;
      populateEditor(editor, value, agents, skills);
      if (!value) {
        setTrigger(null);
        setHighlightRect(null);
        setManualMode(null);
      } else if (document.activeElement === editor) {
        placeCaretAtEnd(editor);
        syncTriggerFromCaret();
      }
    }, [value, agents, skills, syncTriggerFromCaret]);

    // Keep caret highlight & popover aligned on window resize
    useEffect(() => {
      if (!trigger) return;
      const onResize = () => updateCaretMeasurements(activeTriggerRef.current);
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }, [trigger, updateCaretMeasurements]);

    // Close manual popover on outside click
    useEffect(() => {
      if (!activeMenuKind) return;
      const onPointerDown = (e: MouseEvent) => {
        const target = e.target as Node;
        if (cardRef.current?.contains(target)) return;
        setTrigger(null);
        setHighlightRect(null);
        setManualMode(null);
      };
      document.addEventListener('mousedown', onPointerDown);
      return () => document.removeEventListener('mousedown', onPointerDown);
    }, [activeMenuKind]);

    const emitValue = useCallback(() => {
      const editor = editorRef.current;
      if (!editor) return;
      const serialized = serializeEditor(editor);
      lastEmittedRef.current = serialized;
      onChange(serialized);
    }, [onChange]);

    const insertChip = useCallback(
      (kind: 'mention' | 'skill', token: string, displayLabel: string) => {
        const editor = editorRef.current;
        if (!editor) return;

        editor.focus();
        const currentTrigger = activeTriggerRef.current;
        const chip = createChipElement(kind, token, displayLabel);
        const trailingSpace = document.createTextNode('\u00A0');

        if (currentTrigger && editor.contains(currentTrigger.node)) {
          const range = document.createRange();
          range.setStart(currentTrigger.node, currentTrigger.startOffset);
          range.setEnd(currentTrigger.node, currentTrigger.endOffset);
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
          // Opened manually via @AI / Skills button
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
            if (editor.childNodes.length > 0) {
              const lastText = editor.textContent ?? '';
              if (lastText && !lastText.endsWith(' ') && !lastText.endsWith('\u00A0')) {
                editor.appendChild(document.createTextNode(' '));
              }
            }
            editor.appendChild(chip);
            editor.appendChild(trailingSpace);
            placeCaretAtEnd(editor);
          }
        }

        setTrigger(null);
        setHighlightRect(null);
        setManualMode(null);
        emitValue();
      },
      [emitValue]
    );

    const openManualTrigger = useCallback(
      (kind: 'mention' | 'skill') => {
        if (manualMode === kind && !trigger) {
          setManualMode(null);
          return;
        }
        setManualMode(kind);
        setTrigger(null);
        setHighlightRect(null);
        const card = cardRef.current;
        if (card) {
          setPopoverPos({
            left: kind === 'skill' ? 68 : 12,
            bottom: card.offsetHeight + 10,
            placement: 'top',
          });
        }
      },
      [manualMode, trigger]
    );

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          const editor = editorRef.current;
          if (!editor) return;
          editor.focus();
          placeCaretAtEnd(editor);
        },
        insertTrigger: (trig: '@' | '/') => {
          const editor = editorRef.current;
          if (!editor) return;
          editor.focus();
          placeCaretAtEnd(editor);
          const currentText = serializeEditor(editor);
          const prefix =
            currentText && !currentText.endsWith(' ') && !currentText.endsWith('\n')
              ? ' '
              : '';
          editor.appendChild(document.createTextNode(`${prefix}${trig}`));
          placeCaretAtEnd(editor);
          emitValue();
          syncTriggerFromCaret();
        },
      }),
      [emitValue, syncTriggerFromCaret]
    );

    const handleFormSubmit = (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const editor = editorRef.current;
      const serialized = editor ? serializeEditor(editor) : value;
      const trimmed = serialized.trim();
      if (!trimmed) return;
      onSubmit(trimmed);
      if (editor) editor.innerHTML = '';
      lastEmittedRef.current = '';
      onChange('');
      setTrigger(null);
      setHighlightRect(null);
      setManualMode(null);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (isComposingRef.current) return;

      if (activeMenuKind && itemCount > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveIndex((prev) => (prev + 1) % itemCount);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveIndex((prev) => (prev - 1 + itemCount) % itemCount);
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          if (activeMenuKind === 'mention') {
            const ag = filteredAgents[activeIndex];
            if (ag) insertChip('mention', ag.handle, `@${ag.name}`);
          } else {
            const sk = filteredSkills[activeIndex];
            if (sk) insertChip('skill', sk.command, sk.command);
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setTrigger(null);
          setHighlightRect(null);
          setManualMode(null);
          return;
        }
      } else if (e.key === 'Escape' && activeMenuKind) {
        e.preventDefault();
        setTrigger(null);
        setHighlightRect(null);
        setManualMode(null);
        return;
      }

      if (sendOnEnter) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          handleFormSubmit();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleFormSubmit();
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      const plain = e.clipboardData.getData('text/plain');
      if (!plain) return;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const textNode = document.createTextNode(plain);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      emitValue();
      syncTriggerFromCaret();
    };

    const canSend = value.trim().length > 0;
    const isOpen = !!activeMenuKind && (itemCount > 0 || !!trigger);

    return (
      <form
        ref={cardRef}
        onSubmit={handleFormSubmit}
        className="relative rounded-[22px] bg-[var(--surface-panel)] dark:bg-[#1C1C1E] border border-[var(--border-hairline)] px-4 pt-3.5 pb-2.5 focus-within:border-teal-600/50 dark:focus-within:border-white/20 transition-colors"
      >
        {/* Active inline @query pill highlight overlay (zero DOM mutation while typing) */}
        <AnimatePresence>
          {highlightRect && trigger && (
            <motion.span
              key={`hl-${trigger.kind}`}
              aria-hidden="true"
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ duration: 0.12 }}
              style={{
                position: 'absolute',
                left: highlightRect.left,
                top: highlightRect.top,
                width: highlightRect.width,
                height: highlightRect.height,
                pointerEvents: 'none',
                zIndex: 0,
              }}
              className={
                trigger.kind === 'skill'
                  ? 'rounded-md bg-violet-500/15 dark:bg-[#BA88FF]/20'
                  : 'rounded-md bg-black/[0.08] dark:bg-white/[0.13]'
              }
            />
          )}
        </AnimatePresence>

        {/* Caret-anchored Spring Mention / Skill Picker Popover */}
        <AnimatePresence>
          {isOpen && (
            <motion.div
              ref={popoverRef}
              key={activeMenuKind}
              role="listbox"
              aria-label={
                activeMenuKind === 'skill' ? 'Council skills' : 'Mention AI member'
              }
              initial={{
                opacity: 0,
                scale: 0.95,
                y: popoverPos.placement === 'top' ? 6 : -6,
              }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{
                opacity: 0,
                scale: 0.96,
                y: popoverPos.placement === 'top' ? 4 : -4,
              }}
              transition={{ type: 'spring', stiffness: 520, damping: 36 }}
              layout
              style={{
                position: 'absolute',
                left: popoverPos.left,
                top: popoverPos.top,
                bottom: popoverPos.bottom,
                zIndex: 30,
              }}
              className={`${
                activeMenuKind === 'skill' ? 'w-80' : 'w-[268px]'
              } rounded-[18px] bg-[var(--surface-card)] dark:bg-[#232325] border border-[var(--border-hairline)] p-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.28)] backdrop-blur-xl overflow-hidden`}
            >
              {activeMenuKind === 'mention' && (
                <div className="space-y-0.5 max-h-64 overflow-y-auto no-scrollbar">
                  {filteredAgents.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-[var(--text-muted)]">
                      No matching AI model
                    </div>
                  ) : (
                    filteredAgents.map((ag, idx) => {
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={ag.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            insertChip('mention', ag.handle, `@${ag.name}`);
                          }}
                          className="relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[12px] text-left cursor-pointer"
                        >
                          {isActive && (
                            <motion.span
                              layoutId="mention-picker-active-pill"
                              transition={{
                                type: 'spring',
                                stiffness: 580,
                                damping: 38,
                              }}
                              className="absolute inset-0 rounded-[12px] bg-black/[0.06] dark:bg-white/[0.10]"
                            />
                          )}
                          <span
                            style={{ background: getOrbGradient(ag) }}
                            className="relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-white shadow-inner"
                          >
                            <ModelBadgeIcon modelKey={ag.model} className="w-3.5 h-3.5" />
                          </span>
                          <span className="relative z-10 min-w-0 flex items-baseline gap-1.5 truncate">
                            <span className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                              {ag.name}
                            </span>
                            <span className="text-[12.5px] text-[var(--text-muted)] shrink-0">
                              {ag.handle}
                            </span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {activeMenuKind === 'skill' && (
                <div className="space-y-0.5 max-h-64 overflow-y-auto no-scrollbar">
                  {filteredSkills.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-[var(--text-muted)]">
                      No matching /skill command
                    </div>
                  ) : (
                    filteredSkills.map((skill, idx) => {
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={skill.command}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            insertChip('skill', skill.command, skill.command);
                          }}
                          className="relative w-full text-left px-2.5 py-2 rounded-[12px] cursor-pointer"
                        >
                          {isActive && (
                            <motion.span
                              layoutId="skill-picker-active-pill"
                              transition={{
                                type: 'spring',
                                stiffness: 580,
                                damping: 38,
                              }}
                              className="absolute inset-0 rounded-[12px] bg-violet-500/10 dark:bg-[#BA88FF]/15"
                            />
                          )}
                          <div className="relative z-10 flex items-center justify-between gap-2">
                            <span className="text-xs font-mono font-semibold text-violet-700 dark:text-[#BA88FF]">
                              {skill.command}
                            </span>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {skill.category}
                            </span>
                          </div>
                          <div className="relative z-10 text-[11.5px] text-[var(--text-secondary)] mt-0.5 truncate">
                            {skill.description}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Inline Rich Editor */}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Message composer"
          data-placeholder={
            isStreaming
              ? 'Queue a follow-up message...'
              : dmAgent
              ? `Message ${dmAgent.name}...`
              : 'Ask Council anything...'
          }
          onInput={() => {
            if (isComposingRef.current) return;
            emitValue();
            syncTriggerFromCaret();
          }}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false;
            emitValue();
            syncTriggerFromCaret();
          }}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => {
            if (
              e.key === 'ArrowLeft' ||
              e.key === 'ArrowRight' ||
              e.key === 'Home' ||
              e.key === 'End'
            ) {
              syncTriggerFromCaret();
            }
          }}
          onClick={() => syncTriggerFromCaret()}
          onPaste={handlePaste}
          style={{ fontSize: `${fontSize}px`, lineHeight: 1.55 }}
          className="mention-editor relative z-10 min-h-[46px] max-h-40 overflow-y-auto bg-transparent text-[var(--text-primary)] focus:outline-none break-words"
        />

        {/* Composer Bottom Bar */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0 flex-wrap">
            {!dmAgent ? (
              <button
                type="button"
                onClick={() => openManualTrigger('mention')}
                className="press-scale inline-flex items-center gap-1 px-2 py-1 rounded-full text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer whitespace-nowrap"
              >
                <AtSign className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Type @ to mention</span>
                <span className="sm:hidden">@</span>
              </button>
            ) : (
              <span className="text-[12px] text-[var(--text-muted)] px-1 truncate">
                {sendOnEnter ? 'Enter 发送 · Shift+Enter 换行' : '⌘/Ctrl+Enter 发送'}
              </span>
            )}

            <button
              type="button"
              onClick={() => openManualTrigger('skill')}
              className="press-scale inline-flex items-center gap-1 px-2 py-1 rounded-full text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer whitespace-nowrap"
            >
              <Slash className="w-3.5 h-3.5 text-violet-600/80 dark:text-[#BA88FF]/90" />
              <span>Skills</span>
            </button>

            {!dmAgent && (
              <label className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer">
                <Cpu className="w-3 h-3 shrink-0" />
                <select
                  aria-label="Select Magpie model"
                  value={
                    enabledAgents.some((ag) => ag.model === selectedModel)
                      ? selectedModel
                      : 'Magpie Quorum (4 Models)'
                  }
                  onChange={(e) => onSelectModel(e.target.value)}
                  className="bg-transparent font-medium text-[var(--text-secondary)] focus:outline-none cursor-pointer"
                >
                  <option value="Magpie Quorum (4 Models)">
                    Quorum ({enabledAgents.length})
                  </option>
                  {enabledAgents.map((ag) => (
                    <option key={ag.id} value={ag.model}>
                      {ag.model} ({ag.handle})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <button
            type="submit"
            disabled={!canSend}
            aria-label={isStreaming ? 'Queue message' : 'Send message'}
            title={
              isStreaming
                ? 'Queue follow-up'
                : sendOnEnter
                ? 'Send (Enter)'
                : 'Send (⌘/Ctrl+Enter)'
            }
            className={`press-scale w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all duration-150 cursor-pointer disabled:cursor-default ${
              canSend
                ? 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-[#0B0C0E] dark:hover:bg-zinc-200 scale-100'
                : 'bg-black/[0.08] text-[var(--text-muted)] dark:bg-white/[0.08] dark:text-zinc-500 scale-95'
            }`}
          >
            <ArrowUp className="w-4 h-4 stroke-[2.25]" />
          </button>
        </div>
      </form>
    );
  }
);

MentionPickerComposer.displayName = 'MentionPickerComposer';
