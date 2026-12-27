/** S-38 "Try this part": does it for real in OBS and on the overlay, and lists what was not sent. While live it asks first. */
import { useState, type ReactElement } from "react";
import type { ShowPart, ShowTryResult } from "@showsteward/protocol";
import { Button, Icon, useConfirm } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import type { ShowKeeper } from "./shows-keeper.js";

const LOOK = {
  done: { icon: "check", word: "Done" },
  listed: { icon: "list", word: "Not sent" },
  failed: { icon: "alert", word: "Didn't work" },
} as const;

export function TryPart({ keeper, show, part, online }: { keeper: ShowKeeper; show: string; part: ShowPart; online: boolean }): ReactElement {
  const bridge = useBridge();
  const [confirm, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<ShowTryResult | null>(null);

  const ask = async (whileLive: boolean): Promise<ShowTryResult> => {
    try {
      return await bridge.request("shows.try", { show, part: part.id, whileLive });
    } catch (err) {
      return { ok: false, reason: failureText(err, "change").replace(/^Nothing was changed/, "It wasn't tried"), live: false };
    }
  };
  const run = async (): Promise<void> => {
    setBusy(true);
    setAnswer(null);
    try {
      // What is tried is what the Core has, so what was just typed goes first.
      const saved = await keeper.settle(part.id);
      if (saved !== true) return setAnswer({ ok: false, reason: saved, live: false });
      let result = await ask(false);
      if (!result.ok && result.live) {
        const yes = await confirm({
          title: "You're live. Try this part anyway?",
          body: "Your viewers will see what it does in OBS and on the overlay, and hear the music. Chat messages and Twitch changes are still only listed.",
          confirmLabel: "Try it",
          cancelLabel: "Not now",
          tone: "danger",
        });
        if (!yes) return;
        result = await ask(true);
      }
      setAnswer(result);
    } finally {
      setBusy(false);
    }
  };
  const nothing = part.things.length === 0;
  return (
    <div className="card col sw-try">
      <p className="small muted">Does this part now, so you can see it in OBS. Chat messages and Twitch changes are only listed, not sent.</p>
      <Button
        label="Try this part"
        icon="play"
        busy={busy}
        disabled={!online || nothing}
        title={nothing ? "It does nothing yet" : undefined}
        onClick={() => void run()}
      />
      <div role="status" className="sw-tried">
        {answer && !answer.ok && (
          <span className="small doit-gap">
            <Icon name="alert" size="sm" /> {answer.reason}
          </span>
        )}
        {answer?.ok && (
          <ul aria-label="What it did">
            {answer.lines.map((line, i) => (
              <li key={i} className={`small ${line.done}`}>
                <Icon name={LOOK[line.done].icon} size="sm" />
                <span>
                  <span className="sr-only">{LOOK[line.done].word}: </span>
                  {line.text}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {confirmDialog}
    </div>
  );
}
