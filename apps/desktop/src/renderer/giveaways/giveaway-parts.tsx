/**
 * Parts S-62 and S-63 share (decision 68): a giveaways.* call that says why it failed, a clock that ticks while a time
 * left is shown, and S-63's "can't open yet" question with the Core's reason.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { GiveawaysResult } from "@showsteward/protocol";
import { Button, Dialog, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";

/** A Core answer from a giveaways.* method, or null once it has been said why not (a toast). Never throws. */
export function useGiveawaysCall(): (call: () => Promise<GiveawaysResult>, failed: string) => Promise<GiveawaysResult | null> {
  const toaster = useToaster();
  return async (call, failed) => {
    try {
      const result = await call();
      if (!result.ok) toaster.show({ kind: "problem", title: failed, text: result.reason });
      return result;
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: failureText(err, "change") });
      return null;
    }
  };
}

/** Ticks once a second while `on`, for the time left in the open banner. */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

/** S-63 "Run now while another giveaway is open": the Core's reason, with a way to the dashboard. */
export function CantOpen({ name, reason, onClose }: { name: string; reason: string; onClose: () => void }): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} describedBy={`${id}-why`} onClose={onClose}>
      <div className="col own-dialog">
        <h2 id={`${id}-title`}>{name} can't open yet</h2>
        <p id={`${id}-why`}>{reason}</p>
        <div className="row end">
          <Button
            label="Open the dashboard"
            onClick={() => {
              void bridge.windows.open("dashboard");
              dialog.current?.close();
            }}
          />
          <Button label="OK" variant="primary" onClick={() => dialog.current?.close()} />
        </div>
      </div>
    </Dialog>
  );
}
