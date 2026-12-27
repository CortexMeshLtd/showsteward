/**
 * S-12 "Add from a pack" (mock-up studio.html, #pack-dialog): the three built-in packs, ticked and added
 * together. Commands whose word is already used are skipped; !discord and !socials come switched off, to be
 * filled in on S-13. "Import a pack file" closes this and shows the open dialog for a .showsteward-pack file
 * (pack-file.tsx), whose contents are shown before anything is added.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import { Banner, Button, Dialog, Icon } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { addCount, commandsWord, packsToAdd } from "./command-packs-format.js";
import { PackCards, useAddPacks, useCommandPacks, useTicked } from "./command-packs.js";
import { failureText } from "./commands-format.js";

export interface PackDialogProps {
  connection: ConnectionState | null;
  /** "Import a pack file": this dialog closes, then the caller shows the open dialog. */
  onImportFile: () => void;
  onClose: () => void;
}

export function PackDialog({ connection, onImportFile, onClose }: PackDialogProps): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const { packs, problem: unread, reload } = useCommandPacks(connection);
  const add = useAddPacks();
  const [ticked, tick] = useTicked(["reactions"]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null);
  const count = packs ? addCount(packs, ticked) : 0;

  const go = async (): Promise<void> => {
    if (!packs || count === 0 || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await add(packsToAdd(packs, ticked));
      if (result.problem === null) dialog.current?.close("added");
      else setProblem({ title: "Not every command was added", text: result.problem });
    } catch (err) {
      setProblem({ title: "The commands were not added", text: failureText(err, "save") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} className="dialog wide pack-dialog" labelledBy={`${ids}-title`} describedBy={`${ids}-text`} onClose={onClose}>
      <div className="row">
        <h2 className="grow" id={`${ids}-title`}>
          Add from a pack
        </h2>
        <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={() => dialog.current?.close()}>
          <Icon name="x" />
        </button>
      </div>
      <p id={`${ids}-text`}>Ready-made commands. Each one comes with its animation and sensible cooldowns, and you can change anything afterwards.</p>
      <div role="alert">
        {problem ? (
          <Banner tone="warn" asWritten title={problem.title} text={problem.text} />
        ) : (
          !packs &&
          unread && (
            <Banner
              tone="warn"
              title="The packs could not be loaded"
              asWritten
              text={unread}
              actions={<Button label="Try again" size="sm" onClick={() => void reload()} />}
            />
          )
        )}
      </div>
      <div className="grid g2" role="group" aria-label="Packs">
        {packs && <PackCards packs={packs} ticked={ticked} look="lines" onTick={tick} />}
        <button
          type="button"
          className="card pick pack-card pack-import"
          disabled={connection !== "connected"}
          onClick={() => {
            dialog.current?.close("import");
            onImportFile();
          }}
        >
          <span className="row">
            <Icon name="download" size="lg" />
            <span className="grow">
              <b>Import a pack file</b>
              <span className="small muted">From a friend or the community. Media and settings only, never code.</span>
            </span>
          </span>
        </button>
      </div>
      <p className="small">Commands you already have are skipped, so nothing of yours is overwritten.</p>
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close()} />
        <Button
          label={count > 0 ? `Add ${commandsWord(count)}` : "Nothing to add"}
          variant="primary"
          busy={busy}
          disabled={count === 0 || connection !== "connected"}
          onClick={() => void go()}
        />
      </div>
    </Dialog>
  );
}
