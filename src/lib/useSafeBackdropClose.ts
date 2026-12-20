import { useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react';

interface SafeBackdropOptions {
  /** Ref to the inner dialog/drawer card element */
  panelRef: RefObject<HTMLElement | null>;
  /** Called only on a deliberate tap/click clearly outside the dialog clearance zone */
  onClose: () => void;
  /** Minimum pixel clearance outside the panel border before an outside click closes it */
  safeMarginPx?: number;
  /** Max pointer travel distance (px) allowed to still count as a tap/click rather than a drag */
  maxDragPx?: number;
}

/**
 * Prevents accidental modal/drawer dismissal when:
 * 1) A user starts selecting text inside the dialog and releases the mouse outside it.
 * 2) A user taps/clicks accidentally just a few pixels outside the dialog border.
 *
 * Closing via backdrop requires BOTH pointerDown and click to originate directly on the backdrop
 * at least `safeMarginPx` away from the panel's bounding rectangle, with minimal drag distance.
 */
export function useSafeBackdropClose({
  panelRef,
  onClose,
  safeMarginPx = 28,
  maxDragPx = 12,
}: SafeBackdropOptions) {
  const downStateRef = useRef<{
    eligible: boolean;
    x: number;
    y: number;
  }>({ eligible: false, x: 0, y: 0 });

  const isClearlyOutsidePanel = (clientX: number, clientY: number): boolean => {
    const panel = panelRef.current;
    if (!panel) return true;
    const rect = panel.getBoundingClientRect();
    const insideExpandedZone =
      clientX >= rect.left - safeMarginPx &&
      clientX <= rect.right + safeMarginPx &&
      clientY >= rect.top - safeMarginPx &&
      clientY <= rect.bottom + safeMarginPx;
    return !insideExpandedZone;
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) {
      downStateRef.current = { eligible: false, x: 0, y: 0 };
      return;
    }
    const eligible = isClearlyOutsidePanel(e.clientX, e.clientY);
    downStateRef.current = { eligible, x: e.clientX, y: e.clientY };
  };

  const onClick = (e: MouseEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) {
      downStateRef.current = { eligible: false, x: 0, y: 0 };
      return;
    }
    const start = downStateRef.current;
    downStateRef.current = { eligible: false, x: 0, y: 0 };
    if (!start.eligible) return;

    const dx = Math.abs(e.clientX - start.x);
    const dy = Math.abs(e.clientY - start.y);
    if (dx > maxDragPx || dy > maxDragPx) return;

    if (!isClearlyOutsidePanel(e.clientX, e.clientY)) return;
    onClose();
  };

  return { onPointerDown, onClick };
}
