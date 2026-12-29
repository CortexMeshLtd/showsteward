/**
 * "Ask your AI assistant" (S-O90) and "Ask AI" (S-O87): what to say to the streamer's own assistant, ready to copy. ShowSteward has
 * none itself: Claude, Codex and the others connect to it (S-26), and what they change shows here as it happens.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import { autofocus, Button, Dialog, useToaster } from "@showsteward/ui";
import { copyText } from "../app-pages/app-pages-data.js";
import { useTopic } from "../bridge.js";

const joined = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export function AskAssistantDialog({
  change,
  folder,
  onClose,
}: {
  /** The animation to change; none for a new one. */ change?: { readonly id: string; readonly name: string };
  /** Where a new one goes. */ folder?: string;
  onClose: () => void;
}): ReactElement {
  const toaster = useToaster();
  const state = useTopic("assistants.state");
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [wish, setWish] = useState("");
  const names = state?.enabled ? state.assistants.map((a) => a.name) : [];
  const words = change
    ? `In ShowSteward, change my animation "${change.name}" (${change.id}): ${wish.trim()}`
    : `In ShowSteward, make a new HTML animation${folder ? ` in the folder "${folder}"` : ""}: ${wish.trim()}`;
  const copy = async (): Promise<void> => {
    if (!wish.trim()) return;
    if (await copyText(words)) {
      toaster.show({ kind: "done", title: "Copied", text: "Paste it to your assistant." });
      dialog.current?.close("done");
    } else toaster.show({ kind: "problem", title: "Not copied", text: "Select the words and copy them yourself." });
  };
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} describedBy={`${id}-about`} onClose={onClose}>
      <form
        className="col"
        onSubmit={(event) => {
          event.preventDefault();
          void copy();
        }}
      >
        <h2 id={`${id}-title`}>{change ? "Ask your AI assistant to change it" : "Ask your AI assistant for one"}</h2>
        <div className="field">
          <label htmlFor={`${id}-wish`}>What do you want?</label>
          <textarea
            id={`${id}-wish`}
            ref={autofocus}
            className="input"
            rows={3}
            maxLength={600}
            placeholder={change ? "Make the hearts bigger and slower" : "Falling leaves, with the name in gold"}
            value={wish}
            onChange={(e) => setWish(e.currentTarget.value)}
          />
        </div>
        <p id={`${id}-about`} className="small muted">
          {names.length > 0 ? (
            <>
              Copy it, then paste it to <span translate="no">{joined(names)}</span>.{" "}
              {change ? "What it changes shows here, and you can go back to the version before." : "Nothing plays it until you pick it for something."}
            </>
          ) : (
            <>
              No assistant is connected yet. <a href="#assistants">Connect one</a>, then paste this to it.
            </>
          )}
        </p>
        <div className="row end">
          <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
          <Button label="Copy it" icon="copy" variant="primary" type="submit" disabled={!wish.trim()} />
        </div>
      </form>
    </Dialog>
  );
}
