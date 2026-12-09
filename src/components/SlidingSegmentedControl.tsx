import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface SegmentOption<T extends string> {
  value: T;
  label: React.ReactNode;
}

interface SlidingSegmentedControlProps<T extends string> {
  options: Array<SegmentOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  className?: string;
  buttonClassName?: string;
  equalWidth?: boolean;
  variant?: 'surface' | 'sheet';
}

export function SlidingSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  buttonClassName = '',
  equalWidth = false,
  variant = 'surface',
}: SlidingSegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasMeasuredRef = useRef(false);
  const [enableMotion, setEnableMotion] = useState(false);
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });

  const updateIndicator = React.useCallback(() => {
    const activeEl = btnRefs.current[value];
    const containerEl = containerRef.current;
    if (!activeEl || !containerEl) return;

    const nextLeft = activeEl.offsetLeft;
    const nextWidth = activeEl.offsetWidth;

    setIndicator((prev) => {
      if (prev.ready && prev.left === nextLeft && prev.width === nextWidth) {
        return prev;
      }
      return { left: nextLeft, width: nextWidth, ready: true };
    });

    if (!hasMeasuredRef.current) {
      hasMeasuredRef.current = true;
      requestAnimationFrame(() => {
        setEnableMotion(true);
      });
    }
  }, [value]);

  useIsomorphicLayoutEffect(() => {
    updateIndicator();
  }, [updateIndicator, options.length]);

  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      updateIndicator();
    });
    observer.observe(containerEl);
    for (const opt of options) {
      const btn = btnRefs.current[opt.value];
      if (btn) observer.observe(btn);
    }
    return () => observer.disconnect();
  }, [options, updateIndicator]);

  const trackBg =
    variant === 'sheet'
      ? 'bg-slate-100 dark:bg-[#0B0F17] dark:border dark:border-white/[0.07]'
      : 'bg-slate-200/75 dark:bg-[#131A26] dark:border dark:border-white/[0.08]';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative p-1 rounded-xl ${trackBg} ${
        equalWidth
          ? 'grid gap-1'
          : 'flex items-center gap-1'
      } ${className}`}
      style={
        equalWidth
          ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {/* Animated Sliding Active Highlight */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg bg-white dark:bg-[#1E293B] shadow-xs dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08)] ${
          enableMotion ? 'sliding-indicator' : ''
        }`}
        style={{
          width: indicator.ready ? `${indicator.width}px` : undefined,
          transform: `translate3d(${indicator.left}px, 0, 0)`,
          opacity: indicator.ready ? 1 : 0,
        }}
      />

      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[opt.value] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            data-press="segment"
            onClick={() => onChange(opt.value)}
            className={`relative z-10 min-h-[40px] rounded-lg text-xs font-semibold transition-colors duration-200 whitespace-nowrap flex items-center justify-center ${
              equalWidth ? 'px-2.5 py-2' : 'flex-1 sm:flex-none px-4 py-1.5'
            } ${
              active
                ? 'text-slate-950 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-200'
            } ${buttonClassName}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
