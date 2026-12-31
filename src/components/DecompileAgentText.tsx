import React, { useEffect, useMemo, useState } from 'react';

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#%&*+=/<>';
const randomGlyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

const decodedMessageIds = new Set<string>();

export function markAgentMessageDecoded(id: string) {
  decodedMessageIds.add(id);
}

interface DecompileAgentTextProps {
  messageId: string;
  body: string;
  animate: boolean;
  replayNonce?: number;
}

function renderWithMentions(text: string) {
  const parts = text.split(/(@[\u4e00-\u9fa5A-Za-z0-9_-]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span
          key={idx}
          className="inline-block px-1.5 py-0.2 rounded-md font-semibold mx-0.5 bg-[var(--fill-2)] text-[var(--text)]"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const DecompileAgentText: React.FC<DecompileAgentTextProps> = ({
  messageId,
  body,
  animate,
  replayNonce = 0,
}) => {
  const chars = useMemo(() => Array.from(body), [body]);
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const shouldDecode = !reduced && (replayNonce > 0 || (animate && !decodedMessageIds.has(messageId)));

  const [revealed, setRevealed] = useState<number>(() => (shouldDecode ? 0 : chars.length));
  const [cipherTail, setCipherTail] = useState<string>('');

  useEffect(() => {
    if (!shouldDecode) {
      setRevealed(chars.length);
      setCipherTail('');
      return;
    }

    let raf = 0;
    let clock = 0;
    let last = performance.now();
    let flickerAt = 0;
    const total = chars.length;
    // Complete full decompile cleanly in ~650-950ms regardless of message length
    const targetDurationMs = Math.max(460, Math.min(920, total * 14));
    const msPerChar = targetDurationMs / Math.max(1, total);

    setRevealed(0);

    const tick = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      clock += dt;

      const nextCount = Math.min(total, Math.floor(clock / msPerChar));
      setRevealed(nextCount);

      if (nextCount < total) {
        if (clock >= flickerAt) {
          flickerAt = clock + 42;
          const tailLen = Math.min(5, total - nextCount);
          let g = '';
          for (let i = 0; i < tailLen; i++) {
            const ch = chars[nextCount + i];
            g += ch === ' ' || ch === '\n' ? ch : randomGlyph();
          }
          setCipherTail(g);
        }
        raf = requestAnimationFrame(tick);
      } else {
        setCipherTail('');
        decodedMessageIds.add(messageId);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, [messageId, chars, shouldDecode, replayNonce]);

  const settledText = chars.slice(0, revealed).join('');
  const decoding = revealed < chars.length;

  return (
    <div className="whitespace-pre-wrap break-words">
      {renderWithMentions(settledText)}
      {decoding && (
        <>
          <span className="font-mono text-[var(--muted)] tracking-[0.02em] select-none" aria-hidden="true">
            {cipherTail}
          </span>
          <span
            aria-hidden="true"
            className="inline-block w-[0.48em] h-[1.05em] ml-0.5 align-[-0.14em] rounded-[2px] bg-[var(--text)] opacity-80"
          />
        </>
      )}
    </div>
  );
};
