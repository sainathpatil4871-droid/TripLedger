import React, { useEffect, useRef, useState } from 'react';
import { formatAmount, round2 } from '../utils/calculations';

interface CountUpAmountProps {
  value: number;
  currency: string;
  showSign?: boolean;
  durationMs?: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const CountUpAmount: React.FC<CountUpAmountProps> = ({
  value,
  currency,
  showSign = false,
  durationMs = 400,
}) => {
  const target = round2(Number.isFinite(value) ? value : 0);
  const [displayed, setDisplayed] = useState<number>(() =>
    prefersReducedMotion() ? target : 0,
  );
  const displayedRef = useRef<number>(prefersReducedMotion() ? target : 0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      displayedRef.current = target;
      setDisplayed(target);
      return;
    }

    const from = displayedRef.current;
    if (Math.abs(target - from) < 0.005) {
      displayedRef.current = target;
      setDisplayed(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Smooth ease-out cubic settle
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = progress >= 1 ? target : round2(from + (target - from) * eased);

      displayedRef.current = next;
      setDisplayed(next);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [target, durationMs]);

  return <>{formatAmount(displayed, currency, showSign)}</>;
};
