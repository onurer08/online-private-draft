import { audioEngine } from '../audio/audioEngine';
import type { GamepadAction } from './useGamepad';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]):not([data-gp-skip="true"]), input:not([disabled]):not([data-gp-skip="true"]), [tabindex="0"]:not([data-gp-skip="true"]), [data-gp-focusable="true"]:not([data-gp-skip="true"])';

export interface GamepadFocusState {
  readonly active: boolean;
  readonly element: HTMLElement | null;
}

let gpModeActive = false;
let gpFocusedEl: HTMLElement | null = null;
const listeners = new Set<() => void>();
let pointerCleanupInstalled = false;

function notify(): void {
  for (const cb of listeners) cb();
}

export function subscribeGamepadFocus(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getGamepadFocusState(): GamepadFocusState {
  return { active: gpModeActive, element: gpFocusedEl };
}

export function setGamepadFocusElement(el: HTMLElement | null): void {
  if (gpFocusedEl && gpFocusedEl !== el) {
    delete gpFocusedEl.dataset.gpFocused;
  }
  gpFocusedEl = el;
  gpModeActive = true;
  document.documentElement.dataset.gpActive = 'true';
  if (el) {
    el.dataset.gpFocused = 'true';
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  notify();
}

export function clearGamepadFocusElement(): void {
  if (!gpFocusedEl) return;
  delete gpFocusedEl.dataset.gpFocused;
  gpFocusedEl = null;
  notify();
}

export function clearGamepadMode(): void {
  if (!gpModeActive && !gpFocusedEl) return;
  if (gpFocusedEl) {
    delete gpFocusedEl.dataset.gpFocused;
    gpFocusedEl = null;
  }
  gpModeActive = false;
  delete document.documentElement.dataset.gpActive;
  notify();
}

export function installPointerClearListener(): void {
  if (pointerCleanupInstalled) return;
  pointerCleanupInstalled = true;
  let lastX: number | null = null;
  let lastY: number | null = null;

  window.addEventListener(
    'pointermove',
    (e) => {
      if (lastX === null || lastY === null) {
        lastX = e.clientX;
        lastY = e.clientY;
        return;
      }
      if (Math.hypot(e.clientX - lastX, e.clientY - lastY) > 10) {
        lastX = e.clientX;
        lastY = e.clientY;
        clearGamepadMode();
      }
    },
    { passive: true },
  );

  window.addEventListener(
    'mousedown',
    () => {
      clearGamepadMode();
    },
    { passive: true },
  );
}

function getActiveScope(): HTMLElement | null {
  const modals = document.querySelectorAll<HTMLElement>('[data-gp-modal="true"]');
  if (modals.length > 0) return modals[modals.length - 1] ?? null;
  return document.querySelector<HTMLElement>('main');
}

function isElementVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4;
}

function getVisibleFocusables(scope: HTMLElement): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isElementVisible);
}

function findScrollAncestor(el: HTMLElement, scope: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = el.parentElement;
  while (cur && cur !== scope.parentElement) {
    if (cur.classList.contains('opd-scroll')) return cur;
    cur = cur.parentElement;
  }
  return null;
}

export function focusBestElementInScope(preferredSelector?: string, force = false): boolean {
  if (!gpModeActive && !force) return false;
  const scope = getActiveScope();
  if (!scope) return false;

  const pickFirstVisible = (selector: string): HTMLElement | null => {
    const matches = Array.from(scope.querySelectorAll<HTMLElement>(selector));
    return matches.find(isElementVisible) ?? null;
  };

  const target =
    (preferredSelector ? pickFirstVisible(preferredSelector) : null) ??
    pickFirstVisible('[data-gp-initial="true"]') ??
    pickFirstVisible('[data-slot-empty="true"]') ??
    getVisibleFocusables(scope)[0] ??
    null;

  if (!target) return false;
  setGamepadFocusElement(target);
  return true;
}

function findBestDirectional(
  items: HTMLElement[],
  activeEl: HTMLElement,
  action: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT',
): HTMLElement | null {
  const cur = activeEl.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of items) {
    if (el === activeEl) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    const primary =
      action === 'RIGHT' ? dx : action === 'LEFT' ? -dx : action === 'DOWN' ? dy : -dy;
    const cross =
      action === 'RIGHT' || action === 'LEFT' ? Math.abs(dy) : Math.abs(dx);

    if (primary <= 4) continue;
    const score = primary + cross * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

/**
 * Spatial D-pad / Left-Stick navigation across ANY screen or modal inside OPD.
 * Uses directional cone weighting + scroll-container nudging for virtualized lists.
 */
export function handleSpatialGamepadAction(
  action: GamepadAction,
  onFallbackBack: () => void,
): boolean {
  const scope = getActiveScope();
  if (!scope) return false;

  if (
    action === 'UP' ||
    action === 'DOWN' ||
    action === 'LEFT' ||
    action === 'RIGHT' ||
    action === 'CONFIRM' ||
    action === 'BACK'
  ) {
    gpModeActive = true;
    document.documentElement.dataset.gpActive = 'true';
    notify();
  }

  if (action === 'BACK') {
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      active.blur();
      audioEngine.play('back');
      return true;
    }
    const cancelBtn = scope.querySelector<HTMLElement>('[data-gp-cancel="true"]');
    if (cancelBtn) {
      cancelBtn.click();
      audioEngine.play('back');
      return true;
    }
    onFallbackBack();
    return true;
  }

  let items = getVisibleFocusables(scope);
  if (items.length === 0) return false;

  const activeDoc = document.activeElement as HTMLElement | null;
  const activeInScope =
    gpFocusedEl && gpFocusedEl.isConnected && scope.contains(gpFocusedEl)
      ? gpFocusedEl
      : activeDoc && scope.contains(activeDoc)
        ? activeDoc
        : null;

  if (action === 'CONFIRM') {
    const target = activeInScope ?? items[0]!;
    setGamepadFocusElement(target);
    if (target.tagName === 'INPUT') {
      audioEngine.play('confirm');
      return true;
    }
    target.click();
    return true;
  }

  if (action !== 'UP' && action !== 'DOWN' && action !== 'LEFT' && action !== 'RIGHT') {
    return false;
  }

  if (!activeInScope) {
    const target =
      scope.querySelector<HTMLElement>('[data-gp-initial="true"]') ??
      scope.querySelector<HTMLElement>('[data-slot-empty="true"]') ??
      items[0]!;
    setGamepadFocusElement(isElementVisible(target) ? target : items[0]!);
    audioEngine.play('tick');
    return true;
  }

  let best = findBestDirectional(items, activeInScope, action);

  // Scroll virtualized `.opd-scroll` lists smoothly when reaching visible edge
  if (!best && (action === 'UP' || action === 'DOWN')) {
    const scroller = findScrollAncestor(activeInScope, scope);
    if (scroller) {
      const prevTop = scroller.scrollTop;
      scroller.scrollTop += action === 'DOWN' ? 56 : -56;
      if (scroller.scrollTop !== prevTop) {
        items = getVisibleFocusables(scope);
        best = findBestDirectional(items, activeInScope, action);
      }
    }
  }

  if (best) {
    setGamepadFocusElement(best);
    audioEngine.play('tick');
    return true;
  }
  return false;
}
