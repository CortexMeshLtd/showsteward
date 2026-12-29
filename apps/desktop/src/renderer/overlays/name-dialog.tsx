/** A dialog that asks for a name: new layouts and their new name (S-O81), a game and its new name (S-O80), a sound on the mixer (S-64). */
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { GAME_LAYOUT_LIMITS } from "@showsteward/protocol";
import { Banner, Button, Dialog } from "@showsteward/ui";
import { ErrorLine, invalidProps } from "../commands/commands-ui.js";
import { failureText } from "../commands/commands-format.js";

export function NameDialog({
  title,
  text,
  label,
  start = "",
  confirm,
  maxLength = GAME_LAYOUT_LIMITS.name,
  placeholder = "Minecraft",
  sameIsNew = false,
  problemOf,
  onSave,
  onClose,
  fallbackFocus,
  children,
}: {
  /** May hold a name of the streamer's own. */
  title: string;
  text?: string;
  /** The box's: "Name", "Game". */
  label: string;
  start?: string;
  confirm: string;
  maxLength?: number;
  placeholder?: string;
  /** The name it starts with is only suggested, so it is saved as it is. Else nothing is saved when it wasn't changed. */
  sameIsNew?: boolean;
  /** Why it can't be this name; null when it can. */
  problemOf: (name: string) => string | null;
  /** Saves it. The dialog closes when it is done, and says why when it fails. */
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
  /** Under the name: what else there is to choose. */
  children?: ReactNode;
}): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(start);
  // Nothing is wrong with an empty box until it has been tried.
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wrong = tried ? problemOf(name) : null;

  const save = async (): Promise<void> => {
    if (busy) return;
    if (problemOf(name)) {
      setTried(true);
      box.current?.focus();
      return;
    }
    if (!sameIsNew && start !== "" && name.trim() === start) {
      dialog.current?.close("same");
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await onSave(name.trim());
      dialog.current?.close("saved");
    } catch (err) {
      setProblem(failureText(err, "save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} labelledBy={`${ids}-title`} describedBy={text ? `${ids}-text` : undefined} onClose={onClose} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`}>{title}</h2>
      {text && <p id={`${ids}-text`}>{text}</p>}
      <div className="field">
        <label htmlFor={`${ids}-name`}>{label}</label>
        <input
          ref={box}
          id={`${ids}-name`}
          className="input"
          value={name}
          maxLength={maxLength}
          placeholder={placeholder}
          autoComplete="off"
          {...invalidProps(`${ids}-wrong`, wrong)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
          }}
        />
        <ErrorLine id={`${ids}-wrong`} text={wrong} />
      </div>
      {children}
      {problem && <Banner tone="bad" title="Not saved" text={problem} asWritten />}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label={confirm} variant="primary" busy={busy} onClick={() => void save()} />
      </div>
    </Dialog>
  );
}
