/**
 * A growing, handwritten text box for Margins. With typed plans on, lines that start "next:" or "tomorrow:"
 * light up as you type: a coloured copy of the text is painted under a see-through <textarea>, so typing,
 * selection, autocorrect and screen readers all behave like a plain text box (the copy is aria-hidden).
 */
import { Fragment, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { planSegments } from '@/engine/margins';
import { cx } from '../ui';

export function PlanText({
  value,
  onChange,
  typedPlans,
  className,
  placeholder,
  autoFocus,
  onKeyDown,
  rows = 1,
  label,
  onRef,
}: {
  value: string;
  onChange: (v: string) => void;
  typedPlans: boolean;
  /** Font, size, line height and padding: applied to the box and the highlight alike so they line up. */
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  rows?: number;
  label: string;
  onRef?: (el: HTMLTextAreaElement | null) => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight}px`;
  }, [value]);
  useLayoutEffect(() => {
    if (!autoFocus || !ref.current) return;
    const t = ref.current;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shared = cx('whitespace-pre-wrap break-words', className);
  return (
    <div className="relative">
      {typedPlans && (
        <div aria-hidden className={cx(shared, 'pointer-events-none absolute inset-0 text-ink')}>
          {planSegments(value).map((segs, i) => (
            <Fragment key={i}>
              {i > 0 && '\n'}
              {segs.map((seg, k) =>
                seg.kind === 'label' ? (
                  <span key={k} className="rounded bg-tomato/10 text-tomato shadow-[0_0_0_2px_rgb(var(--pm-tomato)/0.1)]">
                    {seg.text}
                  </span>
                ) : seg.kind === 'plan' ? (
                  <span key={k} className="underline decoration-tomato/60 decoration-dotted underline-offset-[5px]">
                    {seg.text}
                  </span>
                ) : (
                  <Fragment key={k}>{seg.text}</Fragment>
                ),
              )}
            </Fragment>
          ))}
          {'\n'}
        </div>
      )}
      <textarea
        ref={(el) => {
          ref.current = el;
          onRef?.(el);
        }}
        aria-label={label}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        className={cx(
          shared,
          'relative block w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-ink/35',
          typedPlans && 'text-transparent caret-[rgb(var(--pm-ink))] selection:bg-halo/60',
        )}
      />
    </div>
  );
}
