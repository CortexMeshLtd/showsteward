/** The pre-show check for one part of a window: what the Core says, changes shown at once, and what a line's button does. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PreshowLine, PreshowResult, PreshowState } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { openObs } from "../connections/open-obs.js";
import { usePermissionAsk } from "../connections/twitch-shared.js";
import { createChangeQueue, type ChangeQueue } from "../shell/change-queue.js";
import { StreamInfoDialog } from "../status/stream-info-dialog.js";
import type { SettingsChange } from "./preshow-format.js";

export interface PreshowData {
  /** Null until the Core has said. */
  state: PreshowState | null;
  tick: (id: string, on: boolean) => Promise<void>;
  /** S-39's settings. Null once saved, else why not (also said in a toast, unless `quiet`). */
  save: (change: SettingsChange, quiet?: boolean) => Promise<string | null>;
  check: () => Promise<void>;
  stop: () => Promise<void>;
}

/** The Core's answer. A refusal is thrown the way failureText reads one, so the Core's own words are shown. */
function taken(result: PreshowResult): PreshowState {
  if (!result.ok) throw Object.assign(new Error(result.reason), { code: "bad_request" });
  return result.state;
}

export function usePreshow(): PreshowData {
  const bridge = useBridge();
  const toaster = useToaster();
  const server = useTopic("preshow.state");
  const [state, setState] = useState<PreshowState | null>(null);
  const queue = useRef<ChangeQueue<PreshowState> | null>(null);
  queue.current ??= createChangeQueue<PreshowState>(setState);
  useEffect(() => {
    if (server) queue.current!.follow(server);
  }, [server]);

  const ask = async (method: "preshow.check" | "preshow.stop", title: string): Promise<void> => {
    try {
      taken(await bridge.request(method, {}));
    } catch (err) {
      toaster.show({ kind: "problem", title, text: failureText(err, "change") });
    }
  };
  return {
    state,
    async tick(id, on) {
      const problem = await queue.current!.change(
        (s) => ({ ...s, ticked: [...s.ticked.filter((t) => t !== id), ...(on ? [id] : [])] }),
        async () => taken(await bridge.request("preshow.tick", { id, on })),
      );
      if (problem !== null) toaster.show({ kind: "problem", title: "Not ticked", text: problem });
    },
    async save(change, quiet = false) {
      const problem = await queue.current!.change(
        (s) => ({ ...s, settings: change(s.settings) }),
        async (s) => taken(await bridge.request("preshow.saveSettings", { settings: change(s.settings) })),
      );
      if (problem !== null && !quiet) toaster.show({ kind: "problem", title: "Not saved", text: problem });
      return problem;
    },
    check: () => ask("preshow.check", "The check didn't start"),
    stop: () => ask("preshow.stop", "The check didn't stop"),
  };
}

export interface LineFixes {
  /** Does what the line's button says. Resolves when it is done, or has been said why not. */
  press: (line: PreshowLine) => Promise<void>;
  /** The line whose button is at work. */
  busy: string | null;
  dialogs: ReactNode;
}

/** `fallback`: where the keyboard goes when a line has gone with the button that was pressed, so it isn't lost. */
export function useLineFixes(fallback: () => HTMLElement | null | undefined): LineFixes {
  const bridge = useBridge();
  const toaster = useToaster();
  const auth = useTopic("twitch.auth");
  const [needs, askDialog] = usePermissionAsk(auth);
  const [busy, setBusy] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const pressed = useRef<Element | null>(null);

  // After every draw: the line can go some time after the Core has answered.
  useEffect(() => {
    if (busy !== null || pressed.current === null || pressed.current.isConnected) return;
    pressed.current = null;
    if (document.activeElement === document.body) fallback()?.focus();
  });

  const run = async ({ id, fix }: PreshowLine): Promise<void> => {
    switch (fix?.do) {
      case "core":
        return void taken(await bridge.request("preshow.fix", { line: id }));
      case "stream-info":
        return setInfoOpen(true);
      case "allow":
        return void (fix.feature && (await needs(fix.feature)));
      case "studio":
        return bridge.windows.open("studio", `#${fix.route ?? ""}`);
      case "open-obs":
        return openObs(bridge, toaster);
    }
  };
  return {
    busy,
    async press(line) {
      if (busy !== null) return;
      pressed.current = document.activeElement;
      setBusy(line.id);
      try {
        await run(line);
      } catch (err) {
        toaster.show({ kind: "problem", title: `${line.fix?.label ?? "That"}: not done`, text: failureText(err, "change") });
      } finally {
        setBusy(null);
      }
    },
    dialogs: (
      <>
        {askDialog}
        {infoOpen && <StreamInfoDialog auth={auth} onClose={() => setInfoOpen(false)} />}
      </>
    ),
  };
}

/** The microphone's level while it is sent; it falls to nothing when no more comes. Null: none has come. */
export function useMicrophoneLevel(listening: boolean): { level: number; muted: boolean; heard: boolean } | null {
  const bridge = useBridge();
  const [level, setLevel] = useState<{ level: number; muted: boolean; heard: boolean } | null>(null);
  useEffect(() => {
    if (!listening) return;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const stop = bridge.subscribe("preshow.level", (next) => {
      setLevel(next);
      clearTimeout(quiet);
      quiet = setTimeout(() => setLevel(null), 1_000);
    });
    return () => {
      stop();
      clearTimeout(quiet);
      setLevel(null);
    };
  }, [bridge, listening]);
  return level;
}
