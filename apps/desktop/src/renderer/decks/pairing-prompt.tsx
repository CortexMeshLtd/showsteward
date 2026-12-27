/**
 * K-01's prompt on the PC: "Allow "Pixel 9" to control ShowSteward?", with the check code the phone
 * shows, Refuse and Allow. Shown over any Studio page while a device is asking (remote.state's
 * `pairing.asking`), so leaving S-21 doesn't leave the phone waiting. It goes by itself if the phone
 * cancels or the request runs out. Closing it any other way (Escape) is a no.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import type { RemoteApiState } from "@showsteward/protocol";
import { Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";

export function PairingPrompt(): ReactElement | null {
  const state = useTopic("remote.state");
  const asking = state?.pairing.asking[0];
  // Counts the closings whose answer didn't get through: the device still asks, so ask here again.
  const [again, setAgain] = useState(0);
  return asking ? <AllowDialog key={`${asking.id} ${again}`} asking={asking} onAgain={() => setAgain((n) => n + 1)} /> : null;
}

function AllowDialog({ asking, onAgain }: { asking: RemoteApiState["pairing"]["asking"][number]; onAgain: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const answering = useRef(false);
  const answer = async (allow: boolean): Promise<void> => {
    if (answering.current) return;
    answering.current = true;
    setBusy(true);
    try {
      await bridge.request("remote.pairAnswer", { id: asking.id, allow });
      toaster.show(allow ? { kind: "done", title: `${asking.name} is paired` } : { kind: "info", title: "Refused. Nothing was paired" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not answer the device", text: failureText(err, "change") });
      if (dialog.current && !dialog.current.open) onAgain();
    } finally {
      answering.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog ref={dialog} question labelledBy={`${ids}-title`} describedBy={`${ids}-text`} className="dialog dk-allow" onClose={() => void answer(false)}>
      <div className="row">
        <Icon name="phone" size="lg" className="dk-allow-icon" />
        <h2 id={`${ids}-title`}>Allow "{asking.name}" to control ShowSteward?</h2>
      </div>
      <div className="row between">
        <span className="label">Check code</span>
        <b className="mono num dk-check" data-check-code>
          {asking.check}
        </b>
      </div>
      <p id={`${ids}-text`}>
        Only allow it if the phone shows the same code. It will be able to press the buttons on its deck and nothing else. You can remove it at any time.
      </p>
      <div className="row end">
        <button type="button" className="btn" disabled={busy} onClick={() => void answer(false)}>
          Refuse
        </button>
        <button type="button" className="btn primary" disabled={busy} onClick={() => void answer(true)}>
          Allow
        </button>
      </div>
    </Dialog>
  );
}
