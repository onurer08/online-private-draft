import { useEffect, useState } from 'react';
import {
  clearGamepadMode,
  getGamepadFocusState,
  subscribeGamepadFocus,
} from '../hooks/useSpatialGamepad';
import { useAppStore } from '../store/useAppStore';

interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Unclipped EA SPORTS FC 27-style floating focus frame rendered above the whole UI
 * whenever the user navigates with a gamepad. Event-driven via ResizeObserver,
 * scroll/resize listeners, and DOM mutation observer (zero idle 60fps RAF churn!).
 */
export function GamepadFocusOverlay() {
  const windowFocused = useAppStore((s) => s.windowFocused);
  const [focusState, setFocusState] = useState(getGamepadFocusState);
  const [rect, setRect] = useState<Rect | null>(null);

  useEffect(() => {
    return subscribeGamepadFocus(() => {
      setFocusState(getGamepadFocusState());
    });
  }, []);

  useEffect(() => {
    if (!focusState.active || !focusState.element || !windowFocused) {
      setRect(null);
      return;
    }

    const el = focusState.element;
    let rafId = 0;

    const measureNow = (): void => {
      rafId = 0;
      if (!el.isConnected) {
        setRect(null);
        clearGamepadMode();
        return;
      }
      if (document.querySelector('[data-gp-offer-overlay="true"]') !== null) {
        setRect(null);
        return;
      }
      const modals = document.querySelectorAll<HTMLElement>('[data-gp-modal="true"]');
      if (modals.length > 0 && !modals[modals.length - 1]!.contains(el)) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2) {
        setRect(null);
      } else {
        setRect((prev) => {
          if (
            prev &&
            Math.abs(prev.left - r.left) < 0.5 &&
            Math.abs(prev.top - r.top) < 0.5 &&
            Math.abs(prev.width - r.width) < 0.5 &&
            Math.abs(prev.height - r.height) < 0.5
          ) {
            return prev;
          }
          return { left: r.left, top: r.top, width: r.width, height: r.height };
        });
      }
    };

    const scheduleMeasure = (): void => {
      if (rafId !== 0) return;
      rafId = requestAnimationFrame(measureNow);
    };

    scheduleMeasure();

    const resizeObserver = new ResizeObserver(scheduleMeasure);
    resizeObserver.observe(el);

    const mutationObserver = new MutationObserver(scheduleMeasure);
    mutationObserver.observe(document.body, { childList: true, subtree: true });

    window.addEventListener('resize', scheduleMeasure, { passive: true });
    window.addEventListener('scroll', scheduleMeasure, { passive: true, capture: true });

    return () => {
      if (rafId !== 0) cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
    };
  }, [focusState.active, focusState.element, windowFocused]);

  if (!focusState.active || !rect || !windowFocused) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[120] overflow-hidden" aria-hidden="true">
      <div
        style={{
          left: rect.left - 3,
          top: rect.top - 3,
          width: rect.width + 6,
          height: rect.height + 6,
          transition:
            'left 80ms cubic-bezier(0.22,1,0.36,1), top 80ms cubic-bezier(0.22,1,0.36,1), width 80ms cubic-bezier(0.22,1,0.36,1), height 80ms cubic-bezier(0.22,1,0.36,1)',
          boxShadow: '0 0 0 2px rgba(8,10,13,0.75), 0 0 18px rgba(184,255,44,0.55)',
        }}
        className="fixed rounded-[4px] border-2 border-[#B8FF2C]"
      >
        <div className="h-full w-full rounded-[2px] border border-white/55" />
        {/* 4 sharp EA FC white corner brackets */}
        <span className="absolute -top-[2px] -left-[2px] h-[9px] w-[9px] border-t-[2.5px] border-l-[2.5px] border-white" />
        <span className="absolute -top-[2px] -right-[2px] h-[9px] w-[9px] border-t-[2.5px] border-r-[2.5px] border-white" />
        <span className="absolute -bottom-[2px] -left-[2px] h-[9px] w-[9px] border-b-[2.5px] border-l-[2.5px] border-white" />
        <span className="absolute -right-[2px] -bottom-[2px] h-[9px] w-[9px] border-r-[2.5px] border-b-[2.5px] border-white" />
      </div>
    </div>
  );
}
