/**
 * The cooldown for every command (S-12): one wait between any two commands, and one before the same viewer can use another.
 * Each command's own cooldown counts as well. Opened from under the list, and from a command it holds back.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import type { CommandsSettingsMessage } from "@showsteward/protocol";
import { Banner, Button, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText, minutesText, readNumber, sharedCooldownWords } from "./commands-format.js";

export function SharedCooldownDialog({
  settings,
  onSaved,
  onClose,
}: {
  settings: CommandsSettingsMessage;
  onSaved: () => void;
  onClose: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [all, setAll] = useState(String(settings.sharedCooldownSeconds));
  const [each, setEach] = useState(minutesText(settings.sharedUserCooldownSeconds));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save(): Promise<void> {
    if (busy) return;
    const seconds = readNumber(all, "a number of seconds between any two commands");
    const minutes = readNumber(each, "a number of minutes for each viewer");
    if (!seconds.ok || !minutes.ok) {
      setProblem(!seconds.ok ? seconds.error : !minutes.ok ? minutes.error : null);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const saved = await bridge.request("commands.saveSettings", {
        settings: { sharedCooldownSeconds: seconds.value, sharedUserCooldownSeconds: Math.round(minutes.value * 60) },
      });
      toaster.show({ kind: "done", title: `Cooldown for every command: ${sharedCooldownWords(saved)}` });
      onSaved();
      dialog.current?.close("saved");
    } catch (err) {
      setProblem(failureText(err, "save"));
    } finally {
      setBusy(false);
    }
  }

  const box = (id: string, value: string, set: (text: string) => void, mode: "numeric" | "decimal", unit: string): ReactElement => (
    <span className="row">
      <input
        id={id}
        className="input num cmd-num"
        type="text"
        inputMode={mode}
        autoComplete="off"
        aria-describedby={`${id}-unit`}
        value={value}
        onChange={(event) => set(event.currentTarget.value)}
      />
      <span className="muted small" id={`${id}-unit`}>
        {unit}
      </span>
    </span>
  );

  return (
    <Dialog ref={dialog} className="dialog" labelledBy={`${ids}-title`} describedBy={`${ids}-text`} onClose={onClose}>
      <div className="row">
        <h2 className="grow" id={`${ids}-title`}>
          Cooldown for every command
        </h2>
        <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={() => dialog.current?.close()}>
          <Icon name="x" />
        </button>
      </div>
      <p id={`${ids}-text`}>Slows chat down when it gets busy. A command&apos;s own cooldown still counts too. 0 is no wait.</p>
      <div role="alert">{problem && <Banner tone="warn" title="The cooldown was not saved" text={problem} asWritten />}</div>
      <div className="field">
        <label htmlFor={`${ids}-all`}>Between any two commands</label>
        {box(`${ids}-all`, all, setAll, "numeric", "seconds")}
      </div>
      <div className="field">
        <label htmlFor={`${ids}-each`}>Before the same viewer can use another</label>
        {box(`${ids}-each`, each, setEach, "decimal", "minutes")}
      </div>
      <div className="row">
        <span className="spacer" />
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close()} />
        <Button label="Save" variant="primary" busy={busy} onClick={() => void save()} />
      </div>
    </Dialog>
  );
}
