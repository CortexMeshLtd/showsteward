/**
 * MV-20 on the dashboard (decision 88): a mod asks for a microphone to be unmuted, above the chat. Viewers hear it only
 * once the streamer has pressed "Unmute it" here (`modView.answerUnmute`); "Not now" tells the mod. The question goes by
 * itself when the microphone is on again, and after 15 minutes.
 */
import { useState, type ReactElement } from "react";
import type { ModUnmuteAsk } from "@showsteward/protocol";
import { Banner, Button, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { unmuteAsks, unmuteWords } from "./dash-format.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

export function UnmuteAsks(): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const asks = unmuteAsks(useTopic("modView.state"));
  /** Being answered: its buttons wait. */
  const [busy, setBusy] = useState<string | null>(null);
  const reply = async (ask: ModUnmuteAsk, answer: "unmute" | "not-now"): Promise<void> => {
    const mod = ask.by.name || ask.by.login;
    const failed = answer === "unmute" ? `${ask.sound.name} wasn't unmuted` : `${mod} wasn't told`;
    setBusy(ask.id);
    try {
      const { ok, message } = await bridge.request("modView.answerUnmute", { askId: ask.id, answer });
      if (!ok) toaster.show({ kind: "problem", title: failed, text: message ?? NO_ANSWER });
      else toaster.show({ kind: "done", title: answer === "unmute" ? `${ask.sound.name} unmuted` : `${mod} has been told: not now` });
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: whyNot(err, NO_ANSWER) });
    }
    setBusy(null);
  };
  return (
    <div className="mvd-unmute" role="status">
      {asks.map((ask) => (
        <Banner
          key={ask.id}
          tone="info"
          icon="mic"
          asWritten
          {...unmuteWords(ask)}
          actions={
            <>
              <Button size="sm" variant="primary" label="Unmute it" disabled={busy === ask.id} onClick={() => void reply(ask, "unmute")} />
              <Button size="sm" label="Not now" disabled={busy === ask.id} onClick={() => void reply(ask, "not-now")} />
            </>
          }
        />
      ))}
    </div>
  );
}
