/** "Add a site" for the web player (S-M17, S-M10): its name, its address and its label. A site that can't be used says why. */
import { useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { MUSIC_LABEL_WORDS, MUSIC_LABELS, type MusicLabel } from "@showsteward/protocol";
import { Button, Dialog, Field } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { siteAddress } from "./setup/sources-format.js";

export function AddSiteDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (name: string) => void }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState<MusicLabel>("stream");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    if (!name.trim() || !url.trim()) return setProblem("Give the site a name and its address.");
    setBusy(true);
    setProblem(null);
    try {
      const { ok, message } = await bridge.request("webPlayer.addSite", { name: name.trim(), url: siteAddress(url), label });
      if (!ok) return setProblem(message ?? "That address can't be used. Check it and try again.");
      onAdded(name.trim());
      dialog.current?.close();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The site was not added. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} labelledBy={id} onClose={onClose}>
      <form className="col" onSubmit={(event) => void submit(event)}>
        <h2 id={id}>Add a site</h2>
        <p>It opens in the web player, and its sound goes where its label says.</p>
        <p className="small muted">
          Some services, such as Spotify, play only in their own app or an ordinary browser. For those, add the app under "What another app is playing".
        </p>
        <Field label="Name">
          <input className="input" maxLength={60} value={name} onChange={(event) => setName(event.currentTarget.value)} />
        </Field>
        <Field label="Address" error={problem ?? undefined} help="It has to start with https://">
          <input className="input" maxLength={500} placeholder="https://" value={url} onChange={(event) => setUrl(event.currentTarget.value)} />
        </Field>
        <Field label="Label for this site">
          <select className="select" value={label} onChange={(event) => setLabel(event.currentTarget.value as MusicLabel)}>
            {MUSIC_LABELS.map((choice) => (
              <option key={choice} value={choice}>
                {MUSIC_LABEL_WORDS[choice]}
              </option>
            ))}
          </select>
        </Field>
        <div className="row end">
          <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close()} />
          <Button label="Add site" variant="primary" type="submit" busy={busy} />
        </div>
      </form>
    </Dialog>
  );
}
