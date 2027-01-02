/**
 * D-45's buttons on the Core's own warnings, in the strip and in compact mode: "I'm being quiet" and "Check it" on
 * the microphone, "5 more minutes" and "Switch to …" on a waiting scene; and S-48's "Go back now". The Core does
 * each; what it couldn't do comes back in its words. "Start it again" is on a mixer that stopped (decision 81). In compact
 * mode, D-18's Unmute too (UX-011).
 */
import { useState, type ReactElement } from "react";
import { Button, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import type { WarningLook } from "../status/stream-warnings.js";

/** D-18's Unmute: every muted microphone the warning names, unmuted in OBS. Throws what OBS said when one is not. */
export async function unmuteInObs(bridge: ReturnType<typeof useBridge>, mics: WarningLook["mics"]): Promise<void> {
  for (const mic of mics) await bridge.request("obs.setInputMuted", { inputUuid: mic.uuid, muted: false });
}

/** Unmute's words to a screen reader: the microphone by name when there is one. */
export const unmuteLabel = (look: WarningLook): string => (look.mics.length === 1 ? `Unmute "${look.mics[0]!.name}" in OBS` : "Unmute the microphones in OBS");

export interface WarningPresses {
  busy: string | null;
  /** D-18's Unmute, for compact mode (UX-011); the full dashboard's strip has its own. */
  unmute(look: WarningLook): Promise<void>;
  /** Decision 81: the mixer stopped, and the streamer's own sources in OBS are used meanwhile. */
  startMixer(): Promise<void>;
  quiet(): Promise<void>;
  moreTime(): Promise<void>;
  switchTo(scene: string): Promise<void>;
  adBack(): Promise<void>;
}

/** The Core's answer: whether it was done, and why not when it says. */
interface Pressed {
  ok: boolean;
  reason?: string | null;
}

export function useWarningPresses(): WarningPresses {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState<string | null>(null);
  const press = async (key: string, failed: string, send: () => Promise<Pressed>, done?: string): Promise<void> => {
    if (busy === key) return;
    setBusy(key);
    try {
      const result = await send();
      if (!result.ok) toaster.show({ kind: "problem", title: failed, ...(result.reason ? { text: result.reason } : {}) });
      else if (done) toaster.show({ kind: "done", title: done });
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: failureText(err, "change") });
    } finally {
      setBusy(null);
    }
  };
  return {
    busy,
    unmute: async (look) => {
      if (busy === "unmute") return;
      setBusy("unmute");
      try {
        await unmuteInObs(bridge, look.mics);
      } catch (err) {
        const message = (err as { message?: unknown } | null)?.message;
        toaster.show({ kind: "problem", title: "OBS did not unmute the microphone", text: typeof message === "string" && message ? message : "Try again." });
      } finally {
        setBusy(null);
      }
    },
    startMixer: () =>
      press("mixer", "The mixer didn't start", async () => {
        const { ok, message } = await bridge.request("mixer.restart", {});
        return { ok, reason: message };
      }),
    quiet: () => press("quiet", "Not done", () => bridge.request("warnings.quiet", {}), "No more about the microphone for 30 minutes"),
    moreTime: () => press("more", "Not done", () => bridge.request("warnings.moreTime", {})),
    switchTo: (scene) => press("switch", "The scene didn't change", () => bridge.request("warnings.switchTo", { scene })),
    adBack: () => press("ad-back", "The scene didn't change", () => bridge.request("warnings.adBack", {})),
  };
}

/** The buttons of one of the Core's own warnings. */
export function OwnWarningActions({
  look,
  presses,
  onCheck,
  compact = false,
}: {
  look: WarningLook;
  presses: WarningPresses;
  /** "Check it": the OBS panel's details. */
  onCheck?: () => void;
  compact?: boolean;
}): ReactElement | null {
  if (look.action === "unmute" && compact)
    return <Button label="Unmute" size="sm" aria-label={unmuteLabel(look)} busy={presses.busy === "unmute"} onClick={() => void presses.unmute(look)} />;
  if (look.action === "mixer")
    return (
      <Button
        label="Start it again"
        size="sm"
        variant="primary"
        aria-label="Start the mixer again"
        busy={presses.busy === "mixer"}
        onClick={() => void presses.startMixer()}
      />
    );
  if (look.action === "quiet")
    return (
      <>
        <Button label="I'm being quiet" size="sm" variant="ghost" busy={presses.busy === "quiet"} onClick={() => void presses.quiet()} />
        {!compact && onCheck && <Button label="Check it" size="sm" aria-label="Check the microphone in OBS" onClick={onCheck} />}
      </>
    );
  if (look.action === "waiting") {
    const back = look.back ?? null;
    return (
      <>
        <Button label="5 more minutes" size="sm" variant="ghost" busy={presses.busy === "more"} onClick={() => void presses.moreTime()} />
        {!compact && back && (
          <Button label={`Switch to ${back}`} asWritten size="sm" busy={presses.busy === "switch"} onClick={() => void presses.switchTo(back)} />
        )}
      </>
    );
  }
  return null;
}
