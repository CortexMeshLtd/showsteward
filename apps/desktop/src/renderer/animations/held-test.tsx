/**
 * Tests of an animation that stays until hidden (S-A02 Lower third "Stays on screen until you hide
 * it"), still on the overlay. A test of one holds like the real thing (`animations.test` and
 * `rules.testAnimation` answer `holds: true`), so the screen that sent it shows "Hide it" until it
 * is hidden (`animations.hide`, which also hides the plays rules started) or until the hour the
 * Core lets it stay is up. Kept here, not in a screen, so the button is still there after moving
 * between the Studio's screens.
 */
import { useCallback, useState, useSyncExternalStore, type ReactElement } from "react";
import { Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";

/** The Core hides a held test after an hour (ANIMATION_HOLD_MAX_MS); the button goes then too. */
export const HELD_TEST_MS = 60 * 60 * 1000;

/** Animation id -> the timer that forgets it after the hour. */
const held = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
let version = 0;
const changed = (): void => {
  version++;
  for (const listener of [...listeners]) listener();
};

/** A test of this animation is on the overlay, holding until it is hidden. */
export function markHeldTest(animation: string): void {
  const was = held.get(animation);
  if (was) clearTimeout(was);
  held.set(
    animation,
    setTimeout(() => forgetHeldTest(animation), HELD_TEST_MS),
  );
  changed();
}

export function forgetHeldTest(animation: string): void {
  const was = held.get(animation);
  if (was === undefined) return;
  clearTimeout(was);
  held.delete(animation);
  changed();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Whether a test of this animation is holding on the overlay now. */
export function useHeldTest(animation: string | null): boolean {
  useSyncExternalStore(subscribe, () => version);
  return animation !== null && held.has(animation);
}

/**
 * "Hide it": shown while a test of `animation` holds on the overlay. Hides it (and any play of it a
 * rule started) through `animations.hide`.
 */
export function HideHeldButton({ animation, className }: { animation: string; className?: string }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const on = useHeldTest(animation);
  const [busy, setBusy] = useState(false);
  const hide = useCallback(async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const { hidden } = await bridge.request("animations.hide", { id: animation });
      forgetHeldTest(animation);
      toaster.show({ kind: "done", title: hidden === 0 ? "It had already gone from the overlay" : "Hidden. It is playing its way out" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not hidden", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }, [animation, bridge, busy, toaster]);
  if (!on) return null;
  return (
    <button
      type="button"
      className={["btn", "held-hide", className].filter(Boolean).join(" ")}
      aria-busy={busy ? "true" : undefined}
      title="It stays on screen until you hide it, for at most an hour"
      onClick={() => void hide()}
    >
      <Icon name="eyeoff" size="sm" /> Hide it
    </button>
  );
}
