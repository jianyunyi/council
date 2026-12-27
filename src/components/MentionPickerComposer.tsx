import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, AtSign, Cpu, Slash } from 'lucide-react';
import { AgentMember, SkillCommand } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { MorphSelect } from './MorphSelect';
import { GooQuickMenu, GooQuickActionId } from './GooQuickMenu';
import { SkillTagInputBar } from './SkillTagInputBar';
import { useI18n } from '../utils/i18n';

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
  editorHeight?: number;
  editorHeightLimit?: number;
  onEditorHeightChange?: (height: number) => void;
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

function splitSkillsAndBody(
  rawValue: string,
  skills: SkillCommand[]
): { extractedSkills: string[]; body: string } {
  if (!rawValue) return { extractedSkills: [], body: '' };
  const skillByLower = new Map<string, string>();
  skills.forEach((s) => skillByLower.set(s.command.toLowerCase(), s.command));

  const extractedSkills: string[] = [];
  const seen = new Set<string>();
  const regex = /(^|\s)(\/[a-zA-Z0-9_-]+)(?=\s|$)/g;

  let bodyParts: string[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rawValue)) !== null) {
    const leadingWs = match[1];
    const token = match[2];
    const canonical = skillByLower.get(token.toLowerCase());
    if (!canonical) continue;

    bodyParts.push(rawValue.slice(cursor, match.index));
    if (!seen.has(canonical)) {
      seen.add(canonical);
      extractedSkills.push(canonical);
    }

    let nextCursor = regex.lastIndex;
    if (leadingWs === '' && bodyParts.join('') === '' && rawValue[nextCursor] === ' ') {
      nextCursor += 1;
    }
    cursor = nextCursor;
  }

  bodyParts.push(rawValue.slice(cursor));
  return {
    extractedSkills,
    body: bodyParts.join(''),
  };
}

function combineSkillsAndBody(activeSkills: string[], body: string): string {
  if (activeSkills.length === 0) return body;
  const prefix = activeSkills.join(' ');
  if (!body) return prefix;
  if (body.startsWith(' ') || body.startsWith('\n')) return `${prefix}${body}`;
  return `${prefix} ${body}`;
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

  if (anchor.nodeType !== Node.TEXT_NODE) {
    return null;
  }

  const textNode = anchor as Text;
  const before = (textNode.textContent ?? '').slice(0, caretOffset).replace(/\u00A0/g, ' ');

  if (allowMentions) {
    const mentionMatch = before.match(
      /(?:^|[\s,.;:!?()[\]{}，。；：！？])([@\uFF20][^\s@\uFF20]*)$/
    );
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
      editorHeight,
      editorHeightLimit,
      onEditorHeightChange,
    },
    ref
  ) => {
    const { t } = useI18n();
    const cardRef = useRef<HTMLFormElement>(null);
    const editorRef = useRef<HTMLDivElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);
    const lastEmittedRef = useRef<string>('');
    const isComposingRef = useRef(false);
    const activeTriggerRef = useRef<ActiveTrigger | null>(null);
    const activeSkillsRef = useRef<string[]>([]);

    const [activeSkills, setActiveSkills] = useState<string[]>([]);
    const [submitClearToken, setSubmitClearToken] = useState(0);
    const [trigger, setTrigger] = useState<ActiveTrigger | null>(null);
    const [manualMode, setManualMode] = useState<'mention' | 'skill' | null>(null);
    const [activeIndex, setActiveIndex] = useState(0);
    const [highlightRect, setHighlightRect] = useState<HighlightRect | null>(null);
    const [popoverPos, setPopoverPos] = useState<PopoverPos>({
      left: 14,
      bottom: 68,
      placement: 'top',
    });

    useLayoutEffect(() => {
      const editor = editorRef.current;
      if (!editor || !onEditorHeightChange) return;
      const update = () => onEditorHeightChange(editor.offsetHeight);
      update();
      const observer = new ResizeObserver(update);
      observer.observe(editor);
      return () => observer.disconnect();
    }, [onEditorHeightChange]);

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
      const editor = editorRef.current;
      if (!card || !nextTrigger) {
        setHighlightRect(null);
        return;
      }

      const cardRect = card.getBoundingClientRect();
      let rangeRect = nextTrigger.range.getBoundingClientRect();

      if (rangeRect.width === 0 && rangeRect.height === 0) {
        const fallbackRect = editor?.getBoundingClientRect();
        if (!fallbackRect) {
          setHighlightRect(null);
          return;
        }
        rangeRect = fallbackRect;
      } else {
        const relLeft = rangeRect.left - cardRect.left;
        const relTop = rangeRect.top - cardRect.top;
        setHighlightRect({
          left: relLeft - 4,
          top: relTop - 2,
          width: rangeRect.width + 8,
          height: rangeRect.height + 4,
        });
      }

      const menuW = nextTrigger.kind === 'skill' ? 320 : 258;
      const clampedLeft = Math.max(
        10,
        Math.min(rangeRect.left - 8, window.innerWidth - menuW - 10)
      );

      const estHeight = 230;
      const spaceBelow = window.innerHeight - rangeRect.bottom;

      if (spaceBelow >= estHeight + 18) {
        setPopoverPos({
          left: clampedLeft,
          top: rangeRect.bottom + 8,
          placement: 'bottom',
        });
      } else {
        const safeTop =
          activeSkillsRef.current.length > 0
            ? Math.min(rangeRect.top, cardRect.top)
            : rangeRect.top;
        setPopoverPos({
          left: clampedLeft,
          bottom: window.innerHeight - safeTop + 8,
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

    // Sync external value changes (quick prompts, sidebar @mention, Command Palette /skill, Browser quote, submit reset)
    useLayoutEffect(() => {
      const editor = editorRef.current;
      if (!editor) return;
      if (value === lastEmittedRef.current) return;

      lastEmittedRef.current = value;
      if (!value) {
        activeSkillsRef.current = [];
        setActiveSkills([]);
        populateEditor(editor, '', agents, skills);
        setTrigger(null);
        setHighlightRect(null);
        setManualMode(null);
        return;
      }

      const { extractedSkills, body } = splitSkillsAndBody(value, skills);
      activeSkillsRef.current = extractedSkills;
      setActiveSkills(extractedSkills);
      populateEditor(editor, body, agents, skills);
      if (document.activeElement === editor) {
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
        if (
          cardRef.current?.contains(target) ||
          popoverRef.current?.contains(target)
        ) {
          return;
        }
        setTrigger(null);
        setHighlightRect(null);
        setManualMode(null);
      };
      document.addEventListener('mousedown', onPointerDown);
      return () => document.removeEventListener('mousedown', onPointerDown);
    }, [activeMenuKind]);

    const emitValue = useCallback(
      (skillsOverride?: string[]) => {
        const editor = editorRef.current;
        if (!editor) return;
        const skillList = skillsOverride ?? activeSkillsRef.current;
        const bodySerialized = serializeEditor(editor);
        const combined = combineSkillsAndBody(skillList, bodySerialized);
        lastEmittedRef.current = combined;
        onChange(combined);
      },
      [onChange]
    );

    const handleRemoveSkill = useCallback(
      (command: string) => {
        const nextSkills = activeSkillsRef.current.filter((cmd) => cmd !== command);
        activeSkillsRef.current = nextSkills;
        setActiveSkills(nextSkills);
        emitValue(nextSkills);
        editorRef.current?.focus();
      },
      [emitValue]
    );

    const insertChip = useCallback(
      (kind: 'mention' | 'skill', token: string, displayLabel: string) => {
        const editor = editorRef.current;
        if (!editor) return;

        editor.focus();
        const currentTrigger = activeTriggerRef.current;

        if (kind === 'skill') {
          if (currentTrigger && editor.contains(currentTrigger.node)) {
            const range = document.createRange();
            range.setStart(currentTrigger.node, currentTrigger.startOffset);
            range.setEnd(currentTrigger.node, currentTrigger.endOffset);
            range.deleteContents();

            const sel = window.getSelection();
            if (sel) {
              range.collapse(true);
              sel.removeAllRanges();
              sel.addRange(range);
            }
          }

          const nextSkills = activeSkillsRef.current.includes(token)
            ? activeSkillsRef.current
            : [...activeSkillsRef.current, token];
          activeSkillsRef.current = nextSkills;
          setActiveSkills(nextSkills);
          setTrigger(null);
          setHighlightRect(null);
          setManualMode(null);
          emitValue(nextSkills);
          return;
        }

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
          const rect = card.getBoundingClientRect();
          const menuW = kind === 'skill' ? 320 : 258;
          setPopoverPos({
            left: Math.max(10, Math.min(rect.left + (kind === 'skill' ? 110 : 52), window.innerWidth - menuW - 10)),
            bottom: window.innerHeight - rect.top + 8,
            placement: 'top',
          });
        }
      },
      [manualMode, trigger]
    );

    const handleGooQuickAction = useCallback(
      (action: GooQuickActionId) => {
        const editor = editorRef.current;
        if (!editor) return;

        const appendSnippet = (snippet: string) => {
          const currentBody = serializeEditor(editor);
          const nextBody = currentBody.includes(snippet.trim())
            ? currentBody
            : `${currentBody}${currentBody && !currentBody.endsWith(' ') ? ' ' : ''}${snippet}`;
          populateEditor(editor, nextBody, agents, skills);
          editor.focus();
          placeCaretAtEnd(editor);
          emitValue();
        };

        if (action === 'voice') {
          const SpeechRec =
            typeof window !== 'undefined'
              ? (window as unknown as {
                  SpeechRecognition?: new () => {
                    lang: string;
                    interimResults: boolean;
                    maxAlternatives: number;
                    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
                    onerror: (() => void) | null;
                    start: () => void;
                  };
                  webkitSpeechRecognition?: new () => {
                    lang: string;
                    interimResults: boolean;
                    maxAlternatives: number;
                    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
                    onerror: (() => void) | null;
                    start: () => void;
                  };
                }).SpeechRecognition ||
                (window as unknown as {
                  webkitSpeechRecognition?: new () => {
                    lang: string;
                    interimResults: boolean;
                    maxAlternatives: number;
                    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
                    onerror: (() => void) | null;
                    start: () => void;
                  };
                }).webkitSpeechRecognition
              : undefined;

          if (SpeechRec) {
            try {
              const rec = new SpeechRec();
              rec.lang = t('zh-CN', 'en-US');
              rec.interimResults = false;
              rec.maxAlternatives = 1;
              rec.onresult = (event) => {
                const spoken = event.results?.[0]?.[0]?.transcript?.trim();
                if (spoken) appendSnippet(`${spoken} `);
              };
              rec.onerror = () => {
                appendSnippet(t('[语音转写草稿] ', '[Voice dictation draft] '));
              };
              rec.start();
              editor.focus();
              return;
            } catch {
              // Fallback below if browser blocks mic/speech init
            }
          }
          appendSnippet(t('[语音转写草稿] ', '[Voice dictation draft] '));
          return;
        }

        const snippets: Record<Exclude<GooQuickActionId, 'voice'>, string> = {
          camera: t('[窗口上下文已附加] ', '[Window context attached] '),
          photo: t('[参考截图附件] ', '[Reference screenshot attached] '),
          code: t('[当前沙盒代码上下文] ', '[Sandbox code context attached] '),
        };
        appendSnippet(snippets[action]);
      },
      [agents, emitValue, skills, t]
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
      const bodySerialized = editor ? serializeEditor(editor) : value;
      const trimmed = combineSkillsAndBody(activeSkillsRef.current, bodySerialized).trim();
      if (!trimmed) return;
      onSubmit(trimmed);
      activeSkillsRef.current = [];
      setActiveSkills([]);
      setSubmitClearToken((n) => n + 1);
      if (editor) editor.innerHTML = '';
      lastEmittedRef.current = '';
      onChange('');
      setTrigger(null);
      setHighlightRect(null);
      setManualMode(null);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (isComposingRef.current) return;

      if (
        e.key === 'Backspace' &&
        !activeMenuKind &&
        activeSkillsRef.current.length > 0 &&
        editorRef.current &&
        serializeEditor(editorRef.current) === ''
      ) {
        e.preventDefault();
        const lastSkill = activeSkillsRef.current[activeSkillsRef.current.length - 1];
        handleRemoveSkill(lastSkill);
        return;
      }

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

    const canSend = value.trim().length > 0 || activeSkills.length > 0;
    const isOpen = !!activeMenuKind && (itemCount > 0 || !!trigger);

    return (
      <form
        ref={cardRef}
        onSubmit={handleFormSubmit}
        className="relative rounded-[22px] bg-[var(--surface-panel)] dark:bg-[#1C1C1E] border border-[var(--border-hairline)] px-4 pt-3 pb-2.5 focus-within:border-teal-600/50 dark:focus-within:border-white/20 transition-colors"
      >
        {/* Attached /skill Tag Input chips (spring width/scale/opacity + sliding removal) */}
        <SkillTagInputBar
          skills={activeSkills}
          skillCatalog={skills}
          onRemoveSkill={handleRemoveSkill}
          submitClearToken={submitClearToken}
        />
        {/* Active inline @query pill highlight overlay (stretches fluidly per character like DesignBookmark Mention Picker) */}
        <AnimatePresence>
          {highlightRect && trigger && (
            <motion.span
              key={`hl-${trigger.kind}`}
              aria-hidden="true"
              initial={{
                opacity: 0,
                scale: 0.92,
                left: highlightRect.left,
                top: highlightRect.top,
                width: highlightRect.width,
                height: highlightRect.height,
              }}
              animate={{
                opacity: 1,
                scale: 1,
                left: highlightRect.left,
                top: highlightRect.top,
                width: highlightRect.width,
                height: highlightRect.height,
              }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 620, damping: 42 }}
              style={{
                position: 'absolute',
                pointerEvents: 'none',
                zIndex: 0,
              }}
              className={
                trigger.kind === 'skill'
                  ? 'rounded-[8px] bg-violet-500/15 dark:bg-[#BA88FF]/20'
                  : 'rounded-[8px] bg-black/[0.08] dark:bg-white/[0.14]'
              }
            />
          )}
        </AnimatePresence>

        {/* Caret-anchored Fluid Height-Morphing Mention / Skill Picker Popover (Portaled above all containers) */}
        {typeof document !== 'undefined' &&
          createPortal(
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
                    scale: 0.94,
                    y: popoverPos.placement === 'top' ? 8 : -8,
                    left: popoverPos.left,
                  }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    y: 0,
                    left: popoverPos.left,
                  }}
                  exit={{
                    opacity: 0,
                    scale: 0.95,
                    y: popoverPos.placement === 'top' ? 6 : -6,
                  }}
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
                    zIndex: 130,
                  }}
                  className={`${
                    activeMenuKind === 'skill' ? 'w-80' : 'w-[258px]'
                  } rounded-[18px] bg-[var(--surface-card)] dark:bg-[#242426] border border-black/[0.08] dark:border-white/[0.10] p-1.5 shadow-[0_18px_44px_-8px_rgba(0,0,0,0.45)] backdrop-blur-xl overflow-hidden`}
                >
                  {activeMenuKind === 'mention' && (
                    <div className="space-y-0.5 max-h-64 overflow-y-auto no-scrollbar">
                      <AnimatePresence mode="popLayout" initial={false}>
                        {filteredAgents.length === 0 ? (
                          <motion.div
                            key="empty-mention"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="px-3 py-2.5 text-xs text-[var(--text-muted)]"
                          >
                            No matching AI model
                          </motion.div>
                        ) : (
                          filteredAgents.map((ag, idx) => {
                            const isActive = idx === activeIndex;
                            return (
                              <motion.button
                                key={ag.id}
                                layout="position"
                                type="button"
                                role="option"
                                aria-selected={isActive}
                                initial={{ opacity: 0, y: -4, scale: 0.96 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.95 }}
                                transition={{
                                  type: 'spring',
                                  stiffness: 560,
                                  damping: 36,
                                }}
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
                                    className="absolute inset-0 rounded-[12px] bg-black/[0.06] dark:bg-white/[0.11]"
                                  />
                                )}
                                <span
                                  style={
                                    ag.avatarBgClass?.includes('av-mesh')
                                      ? undefined
                                      : { background: getOrbGradient(ag) }
                                  }
                                  className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-white ${
                                    ag.avatarBgClass || ''
                                  }`}
                                >
                                  <ModelBadgeIcon
                                    modelKey={ag.model}
                                    className="w-3 h-3 drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]"
                                  />
                                </span>
                                <span className="relative z-10 min-w-0 flex items-baseline gap-1.5 truncate">
                                  <span className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                                    {ag.name}
                                  </span>
                                  <span className="text-[12.5px] text-[var(--text-muted)] shrink-0">
                                    {ag.handle}
                                  </span>
                                </span>
                              </motion.button>
                            );
                          })
                        )}
                      </AnimatePresence>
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
                                <span className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                                  {activeSkills.includes(skill.command) && (
                                    <span className="px-1.5 py-0.5 rounded bg-violet-500/15 dark:bg-[#BA88FF]/20 text-violet-700 dark:text-[#DFC8FF] text-[10px] font-medium">
                                      {t('已添加', 'Added')}
                                    </span>
                                  )}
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
            </AnimatePresence>,
            document.body
          )}

        {/* Inline Rich Editor */}
        <div
          ref={editorRef}
          id="council-message-composer"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Message composer"
          data-placeholder={
            isStreaming
              ? t('输入追加指令加入队列...', 'Queue a follow-up message...')
              : dmAgent
              ? t(`给 ${dmAgent.name} 发送私聊指令...`, `Message ${dmAgent.name}...`)
              : t('向 AI Council 下达开发或审查目标...', 'Ask Council anything...')
          }
          onInput={() => {
            syncTriggerFromCaret();
            if (!isComposingRef.current) {
              emitValue();
            }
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
          onKeyUp={() => {
            syncTriggerFromCaret();
          }}
          onClick={() => syncTriggerFromCaret()}
          onPaste={handlePaste}
          style={{ fontSize: `${fontSize}px`, lineHeight: 1.55, height: editorHeight,
            maxHeight: editorHeight ?? (editorHeightLimit === undefined ? undefined : Math.min(160, editorHeightLimit)) }}
          className="mention-editor relative z-10 min-h-[46px] max-h-40 overflow-y-auto bg-transparent text-[var(--text-primary)] focus:outline-none break-words"
        />

        {/* Composer Bottom Bar */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <GooQuickMenu onSelectAction={handleGooQuickAction} />

            {!dmAgent ? (
              <button
                type="button"
                onClick={() => openManualTrigger('mention')}
                className="press-scale inline-flex items-center gap-1 px-2 py-1 rounded-full text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer whitespace-nowrap"
              >
                <AtSign className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('输入 @ 提及 AI', 'Type @ to mention')}</span>
                <span className="sm:hidden">@</span>
              </button>
            ) : (
              <span className="text-[12px] text-[var(--text-muted)] px-1 truncate">
                {sendOnEnter
                  ? t('Enter 发送 · Shift+Enter 换行', 'Enter to send · Shift+Enter newline')
                  : t('⌘/Ctrl+Enter 发送', '⌘/Ctrl+Enter to send')}
              </span>
            )}

            <button
              type="button"
              onClick={() => openManualTrigger('skill')}
              className="press-scale inline-flex items-center gap-1 px-2 py-1 rounded-full text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer whitespace-nowrap"
            >
              <Slash className="w-3.5 h-3.5 text-violet-600/80 dark:text-[#BA88FF]/90" />
              <span>{t('技能', 'Skills')}</span>
            </button>

            {!dmAgent && (
              <div className="hidden sm:inline-flex items-center">
                <MorphSelect
                  ariaLabel={t('选择调度模型', 'Select Council model')}
                  size="xs"
                  variant="pill"
                  placement="up"
                  menuMinWidth={240}
                  icon={<Cpu className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />}
                  value={
                    enabledAgents.some((ag) => ag.id === selectedModel)
                      ? selectedModel
                      : 'Magpie Quorum (4 Models)'
                  }
                  onChange={onSelectModel}
                  options={[
                    {
                      value: 'Magpie Quorum (4 Models)',
                      label: t(`全员协作 (${enabledAgents.length})`, `Quorum (${enabledAgents.length})`),
                      description: t('所有已激活模型协同分工', 'All active AI roles collaborate'),
                      badge: t('自动', 'Auto'),
                      icon: <Cpu className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />,
                    },
                    ...enabledAgents.map((ag) => ({
                      value: ag.id,
                      label: ag.model,
                      description: ag.role,
                      badge: ag.handle,
                      icon: (
                        <span
                          className={`w-5 h-5 rounded-[6px] inline-flex items-center justify-center ${ag.avatarBgClass} ${ag.avatarTextClass}`}
                        >
                          <ModelBadgeIcon modelKey={ag.model} className="w-3 h-3" />
                        </span>
                      ),
                    })),
                  ]}
                />
              </div>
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
