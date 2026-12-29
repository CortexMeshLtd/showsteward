/**
 * S-M16, "What the labels mean": what each of the two labels does, and nothing about what a streamer may
 * play (decision 84). Never shown by itself (decision 50); it opens from "About the labels" on Sources and
 * "What the labels mean" in a label's menu.
 */
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Button, Dialog } from "@showsteward/ui";
import { LabelChip } from "../shared.js";

/** `[open, dialog]`: render `dialog`, call `open` from a button. */
export function useAboutLabels(): [open: () => void, dialog: ReactNode] {
  const [shown, setShown] = useState(false);
  return [() => setShown(true), shown && <AboutLabels onClose={() => setShown(false)} />];
}

function AboutLabels({ onClose }: { onClose: () => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Dialog ref={dialog} className="dialog music-labels" labelledBy={id} onClose={onClose}>
      <h2 id={id}>What the labels mean</h2>
      <div>
        <div className="music-label-row">
          <LabelChip label="stream" />
          <div className="grow">Your viewers hear it, and so do you. New music starts here.</div>
        </div>
        <div className="music-label-row">
          <LabelChip label="listen-only" />
          <div className="grow">Only you hear it. It is skipped while you're live, even if it's in a playlist or the queue.</div>
        </div>
      </div>
      <p className="small">You can change a label at any time in Music › Settings, under Sources.</p>
      <div className="row end">
        <Button label="Close" variant="primary" onClick={() => dialog.current?.close()} />
      </div>
    </Dialog>
  );
}
