import { useEffect, useRef, useState } from 'react';

interface OverscrollEdgeGlowProps {
  disabled?: boolean;
}

const MAX_PULL_PX = 88;
const RESISTANCE = 0.38;
const REFRESH_TOUCH_THRESHOLD_PX = 52;
const REFRESH_WHEEL_THRESHOLD = 24;
const REFRESH_COOLDOWN_MS = 420;
const REFRESH_RESET_WINDOW_MS = 2600;
const REFRESH_REQUIRED_PULLS = 3;

function isInsideScrollableOrDialog(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[role="dialog"], [aria-modal="true"], input, textarea, select')) {
    return true;
  }
  let el: Element | null = target;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      el.scrollHeight > el.clientHeight + 4
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function OverscrollEdgeGlow({ disabled = false }: OverscrollEdgeGlowProps) {
  const [pull, setPull] = useState(0);
  const [edge, setEdge] = useState<'top' | 'bottom' | null>(null);
  const startYRef = useRef<number | null>(null);
  const wheelResetRef = useRef<number | null>(null);
  const activeTouchRef = useRef(false);
  const touchThresholdCountedRef = useRef(false);
  const pullCountRef = useRef(0);
  const lastPullTimestampRef = useRef(0);
  const countResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (disabled || typeof window === 'undefined') {
      setPull(0);
      setEdge(null);
      return;
    }

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mq?.matches) {
      setPull(0);
      setEdge(null);
      return;
    }

    const registerTopPull = () => {
      const now = Date.now();
      if (now - lastPullTimestampRef.current < REFRESH_COOLDOWN_MS) return;
      if (now - lastPullTimestampRef.current > REFRESH_RESET_WINDOW_MS) {
        pullCountRef.current = 0;
      }
      lastPullTimestampRef.current = now;
      pullCountRef.current += 1;

      if (countResetTimerRef.current !== null) {
        window.clearTimeout(countResetTimerRef.current);
      }
      countResetTimerRef.current = window.setTimeout(() => {
        pullCountRef.current = 0;
      }, REFRESH_RESET_WINDOW_MS);

      if (pullCountRef.current >= REFRESH_REQUIRED_PULLS) {
        pullCountRef.current = 0;
        window.location.reload();
      }
    };

    const clearPull = () => {
      startYRef.current = null;
      activeTouchRef.current = false;
      touchThresholdCountedRef.current = false;
      setPull(0);
      setEdge(null);
    };

    const atTop = () => window.scrollY <= 1;
    const atBottom = () => {
      const doc = document.documentElement;
      return window.scrollY + window.innerHeight >= doc.scrollHeight - 2;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || isInsideScrollableOrDialog(e.target)) {
        activeTouchRef.current = false;
        return;
      }
      startYRef.current = e.touches[0].clientY;
      activeTouchRef.current = true;
      touchThresholdCountedRef.current = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!activeTouchRef.current || startYRef.current === null || e.touches.length !== 1) return;
      const delta = e.touches[0].clientY - startYRef.current;
      if (delta > 6 && atTop()) {
        setEdge('top');
        const damped = Math.min(MAX_PULL_PX, (delta - 6) * RESISTANCE);
        setPull(damped);
        if (delta >= REFRESH_TOUCH_THRESHOLD_PX && !touchThresholdCountedRef.current) {
          touchThresholdCountedRef.current = true;
          registerTopPull();
        }
      } else if (delta < -6 && atBottom()) {
        setEdge('bottom');
        setPull(Math.min(MAX_PULL_PX, (Math.abs(delta) - 6) * RESISTANCE));
      } else {
        setPull(0);
        setEdge(null);
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (isInsideScrollableOrDialog(e.target)) return;
      if (e.deltaY < -8 && atTop()) {
        setEdge('top');
        setPull((prev) => Math.min(MAX_PULL_PX, Math.max(prev, Math.abs(e.deltaY) * 0.45)));
        if (Math.abs(e.deltaY) >= REFRESH_WHEEL_THRESHOLD) {
          registerTopPull();
        }
      } else if (e.deltaY > 8 && atBottom()) {
        setEdge('bottom');
        setPull((prev) => Math.min(MAX_PULL_PX, Math.max(prev, Math.abs(e.deltaY) * 0.45)));
      } else {
        return;
      }
      if (wheelResetRef.current !== null) {
        window.clearTimeout(wheelResetRef.current);
      }
      wheelResetRef.current = window.setTimeout(clearPull, 180);
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', clearPull, { passive: true });
    window.addEventListener('touchcancel', clearPull, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      if (wheelResetRef.current !== null) {
        window.clearTimeout(wheelResetRef.current);
      }
      if (countResetTimerRef.current !== null) {
        window.clearTimeout(countResetTimerRef.current);
      }
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', clearPull);
      window.removeEventListener('touchcancel', clearPull);
      window.removeEventListener('wheel', onWheel);
    };
  }, [disabled]);

  if (disabled || !edge || pull <= 2) return null;

  const intensity = Math.min(1, pull / MAX_PULL_PX);
  const arcDepth = Math.round(pull * 0.85);
  const isTop = edge === 'top';
  const path = isTop
    ? `M0,0 Q50,${arcDepth} 100,0 Z`
    : `M0,100 Q50,${100 - arcDepth} 100,100 Z`;

  return (
    <div
      aria-hidden="true"
      className={`no-print pointer-events-none fixed inset-x-0 z-30 h-20 overflow-hidden transition-opacity duration-150 ${
        isTop ? 'top-0' : 'bottom-0'
      }`}
      style={{ opacity: Math.min(0.6, intensity * 0.65) }}
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="w-full h-full block"
      >
        <defs>
          <linearGradient
            id={`dp-overscroll-grad-${edge}`}
            x1="0%"
            y1={isTop ? '0%' : '100%'}
            x2="0%"
            y2={isTop ? '100%' : '0%'}
          >
            <stop offset="0%" stopColor="var(--dp-accent)" stopOpacity="0.42" />
            <stop offset="65%" stopColor="var(--dp-accent-dark)" stopOpacity="0.18" />
            <stop offset="100%" stopColor="var(--dp-accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={path} fill={`url(#dp-overscroll-grad-${edge})`} />
      </svg>
    </div>
  );
}
