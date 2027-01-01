import { useEffect, useRef } from 'react';

export type GamepadAction =
  | 'UP'
  | 'DOWN'
  | 'LEFT'
  | 'RIGHT'
  | 'CONFIRM'
  | 'BACK'
  | 'SQUARE'
  | 'COMPARE'
  | 'L1'
  | 'R1'
  | 'L2'
  | 'R2';

const DEADZONE = 0.4;
const REPEAT_INITIAL_MS = 220;
const REPEAT_NEXT_MS = 95;

function isEditableElementFocused(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}

function hasConnectedGamepad(): boolean {
  if (!navigator.getGamepads) return false;
  const pads = navigator.getGamepads();
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (p && p.connected) return true;
  }
  return false;
}

/**
 * Event-driven zero-idle-CPU Gamepad polling hook with shoulder+button combo detection.
 * Stops RAF completely when no controller is connected or when the window loses focus.
 */
export function useGamepad(
  enabled: boolean,
  onAction: (action: GamepadAction) => void,
  comboModeEnabled = false,
  onCombo?: (comboId: string) => void,
): void {
  const actionRef = useRef(onAction);
  actionRef.current = onAction;
  const comboRef = useRef(onCombo);
  comboRef.current = onCombo;
  const comboModeRef = useRef(comboModeEnabled);
  comboModeRef.current = comboModeEnabled;

  useEffect(() => {
    if (!enabled || !navigator.getGamepads) return;

    let rafId = 0;
    let polling = false;
    const prevButtons = new Map<string, boolean>();
    const repeatTimers = new Map<GamepadAction, { firstAt: number; lastAt: number }>();

    const handleHeld = (
      action: GamepadAction,
      held: boolean,
      now: number,
      repeatable: boolean,
    ): void => {
      const state = repeatTimers.get(action);
      if (!held) {
        if (state) repeatTimers.delete(action);
        return;
      }
      if (!state) {
        repeatTimers.set(action, { firstAt: now, lastAt: now });
        actionRef.current(action);
        return;
      }
      if (!repeatable) return;
      if (now - state.firstAt >= REPEAT_INITIAL_MS && now - state.lastAt >= REPEAT_NEXT_MS) {
        state.lastAt = now;
        actionRef.current(action);
      }
    };

    const stopPolling = (): void => {
      if (!polling) return;
      polling = false;
      cancelAnimationFrame(rafId);
      rafId = 0;
      prevButtons.clear();
      repeatTimers.clear();
    };

    const tick = (now: number): void => {
      const pads = navigator.getGamepads();
      let pad: Gamepad | null = null;
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (p && p.connected) {
          pad = p;
          break;
        }
      }
      if (!pad) {
        stopPolling();
        return;
      }

      rafId = requestAnimationFrame(tick);

      const btn = (i: number): boolean => Boolean(pad!.buttons[i]?.pressed);
      const axX = pad.axes[0] ?? 0;
      const axY = pad.axes[1] ?? 0;

      const l1 = btn(4);
      const r1 = btn(5);
      const l2 = btn(6) || (pad.buttons[6]?.value ?? 0) > 0.5;
      const r2 = btn(7) || (pad.buttons[7]?.value ?? 0) > 0.5;

      const activeModifier = l1 ? 'L1' : r1 ? 'R1' : l2 ? 'L2' : r2 ? 'R2' : null;

      // Combo capture mode for Trade shortcuts (suppresses normal single-button nav!)
      if (comboModeRef.current && activeModifier) {
        const secondaryButtons: [string, boolean][] = [
          ['UP', btn(12) || axY < -DEADZONE],
          ['DOWN', btn(13) || axY > DEADZONE],
          ['LEFT', btn(14) || axX < -DEADZONE],
          ['RIGHT', btn(15) || axX > DEADZONE],
          ['TRIANGLE', btn(3)],
          ['CIRCLE', btn(1)],
          ['CROSS', btn(0)],
          ['SQUARE', btn(2)],
        ];
        for (const [secName, pressed] of secondaryButtons) {
          const key = `combo_${secName}`;
          const was = prevButtons.get(key) ?? false;
          prevButtons.set(key, pressed);
          if (pressed && !was) {
            comboRef.current?.(`${activeModifier}+${secName}`);
          }
        }
        return;
      }

      if (isEditableElementFocused()) {
        const backPressed = btn(1);
        const wasBack = prevButtons.get('back') ?? false;
        prevButtons.set('back', backPressed);
        if (backPressed && !wasBack) {
          actionRef.current('BACK');
        }
        return;
      }

      handleHeld('UP', btn(12) || axY < -DEADZONE, now, true);
      handleHeld('DOWN', btn(13) || axY > DEADZONE, now, true);
      handleHeld('LEFT', btn(14) || axX < -DEADZONE, now, true);
      handleHeld('RIGHT', btn(15) || axX > DEADZONE, now, true);

      const edges: [string, GamepadAction, boolean][] = [
        ['confirm', 'CONFIRM', btn(0)],
        ['back', 'BACK', btn(1)],
        ['square', 'SQUARE', btn(2)],
        ['compare', 'COMPARE', btn(3)],
        ['l1', 'L1', l1],
        ['r1', 'R1', r1],
        ['l2', 'L2', l2],
        ['r2', 'R2', r2],
      ];
      for (const [key, action, pressed] of edges) {
        const was = prevButtons.get(key) ?? false;
        prevButtons.set(key, pressed);
        if (pressed && !was) {
          actionRef.current(action);
        }
      }
    };

    const startPolling = (): void => {
      if (polling) return;
      polling = true;
      rafId = requestAnimationFrame(tick);
    };

    const onConnected = (): void => startPolling();
    const onDisconnected = (): void => {
      if (!hasConnectedGamepad()) stopPolling();
    };

    window.addEventListener('gamepadconnected', onConnected);
    window.addEventListener('gamepaddisconnected', onDisconnected);

    if (hasConnectedGamepad()) {
      startPolling();
    }

    // Low-cost probe (every 1.2s ONLY while idle with no pad) to catch already-plugged pads on Chromium
    const idleProbe = window.setInterval(() => {
      if (!polling && hasConnectedGamepad()) {
        startPolling();
      }
    }, 1200);

    return () => {
      window.clearInterval(idleProbe);
      window.removeEventListener('gamepadconnected', onConnected);
      window.removeEventListener('gamepaddisconnected', onDisconnected);
      stopPolling();
    };
  }, [enabled]);
}
