/**
 * What the mixer can hear now (`mixer.choices`). Read again every two seconds while the page can be seen, as nothing says when a
 * microphone is plugged in or a program opens (lesson 238), and at once when the streamer comes back to the window or opens a list.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MixerChoices, MixerState } from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { inOrder } from "./mixer-format.js";

/** One read takes the engine about 25 ms. Asked again sooner, the answer would be the same. */
const EVERY_MS = 2_000;
/** With the mixer off, reading keeps an engine running only for this, so not for longer than this after the page was last used. */
const UNUSED_MS = 5 * 60_000;

export interface Choices {
  /** The last answer, which stays while it is being read again; null before the first. */
  value: MixerChoices | null;
  /** Why it couldn't be read; null when it was. */
  problem: string | null;
  /** `now`: even if it was read a moment ago ("Try again"). */
  look: (now?: boolean) => void;
}

/** A list of them is open, or may be: a drop-down doesn't say. */
const choosing = (): boolean => document.activeElement instanceof HTMLSelectElement || document.querySelector(".mx-menu") !== null;

export function useChoices(connection: ConnectionState | null, state: MixerState | null): Choices {
  const bridge = useBridge();
  const connected = connection === "connected";
  const [value, setValue] = useState<MixerChoices | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asking = useRef(false);
  const at = useRef(-Infinity);
  const used = useRef(performance.now());
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const look = useCallback(
    (now = false): void => {
      if (asking.current || !connected || (!now && performance.now() - at.current < EVERY_MS / 2)) return;
      asking.current = true;
      void bridge
        .request("mixer.choices", {})
        .then(
          (read) => {
            if (!here.current) return;
            const held = choosing();
            setValue((before) => {
              const next = inOrder(read, held ? before : null);
              // The same again draws nothing again.
              return JSON.stringify(next) === JSON.stringify(before) ? before : next;
            });
            setProblem(null);
          },
          (err: unknown) => {
            if (here.current) setProblem(failureText(err, "change").replace(/^Nothing was changed/, "They couldn't be read"));
          },
        )
        .finally(() => {
          asking.current = false;
          at.current = performance.now();
        });
    },
    [bridge, connected],
  );
  useEffect(() => {
    look();
    const back = (): void => look();
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [look]);

  // Asking starts an engine that isn't there. One that can't start, or has stopped, is left to "Try again" and "Start it again".
  const on = state?.on === true;
  const may = on ? state.running === "running" : state?.supported === true && problem === null;
  useEffect(() => {
    if (!may) return;
    const inUse = (): void => void (used.current = performance.now());
    const uses = ["focus", "pointerdown", "keydown"] as const;
    inUse();
    for (const use of uses) window.addEventListener(use, inUse, true);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && (on || performance.now() - used.current < UNUSED_MS)) look();
    }, EVERY_MS);
    return () => {
      clearInterval(timer);
      for (const use of uses) window.removeEventListener(use, inUse, true);
    };
  }, [look, may, on]);
  return { value, problem, look };
}
