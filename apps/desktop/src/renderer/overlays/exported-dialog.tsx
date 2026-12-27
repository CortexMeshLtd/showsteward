/** Where an exported file went, or why it couldn't be saved: S-O44 for a theme, S-O82 for a game. */
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { ThemeExportKind } from "@showsteward/protocol";
import { Banner, Button, Dialog, Icon } from "@showsteward/ui";
import { bytesWords } from "../assets/assets-format.js";
import { DialogBody, FileCard, useMainButton } from "./theme-share-parts.js";

/** How an export went, as the window process says it. */
export interface ExportedFile {
  readonly result: { readonly saved: true; readonly bytes: number } | { readonly saved: false; readonly title: string; readonly reason: string };
  readonly fileName: string;
  /** The folder it went to, in words. */
  readonly folder: string;
}

export function ExportedDialog({
  name,
  exported,
  kind = "file",
  above,
  below,
  foot,
  now = "",
  className = "tsh-exported",
  onClose,
  onTryAgain,
  onSaveElsewhere,
  onShow,
}: {
  name: string;
  exported: ExportedFile;
  /** Its picture on the card. */
  kind?: ThemeExportKind;
  above?: ReactNode;
  /** Under the card: what somebody does with the file. */
  below: ReactNode;
  /** The buttons on the right, the main one with `main`. Left out: Done. */
  foot?: (main: (el: HTMLElement | null) => void, close: () => void) => ReactNode;
  /** Changes when a button that was pressed has gone, so the main one takes the keyboard. */
  now?: string;
  /** The dialog's width. */
  className?: string;
  onClose: () => void;
  onTryAgain: () => Promise<void>;
  onSaveElsewhere: () => Promise<void>;
  onShow: () => void;
}): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [doing, setDoing] = useState<"again" | "elsewhere" | null>(null);
  const { result } = exported;
  const main = useMainButton(`${result.saved} ${now}`);
  const act = (what: NonNullable<typeof doing>, work: () => Promise<void>) => () => {
    if (doing) return;
    setDoing(what);
    void work().finally(() => setDoing(null));
  };
  const close = (): void => dialog.current?.close("done");

  if (!result.saved)
    return (
      <Dialog ref={dialog} className={`dialog tsh ${className}`} labelledBy={`${ids}-title`} describedBy={`${ids}-why`} onClose={onClose}>
        <h2 id={`${ids}-title`}>{name} couldn&apos;t be exported</h2>
        <DialogBody label="Why it couldn't be exported">
          <div id={`${ids}-why`} role="alert">
            <Banner tone="bad" title={result.title} text={result.reason} asWritten />
          </div>
        </DialogBody>
        <div className="row end">
          <button type="button" className="btn ghost" onClick={close}>
            Close
          </button>
          <Button label="Try again" busy={doing === "again"} onClick={act("again", onTryAgain)} />
          <Button label="Save somewhere else…" variant="primary" busy={doing === "elsewhere"} ref={main} onClick={act("elsewhere", onSaveElsewhere)} />
        </div>
      </Dialog>
    );
  return (
    <Dialog ref={dialog} className={`dialog tsh ${className}`} labelledBy={`${ids}-title`} describedBy={`${ids}-file`} onClose={onClose}>
      <h2 id={`${ids}-title`} className="row ot-export-title">
        <Icon name="check" className="ot-good" /> <span>{name} is exported</span>
      </h2>
      <DialogBody label="The exported file">
        {above}
        <div id={`${ids}-file`}>
          <FileCard kind={kind} name={exported.fileName} line={`${bytesWords(result.bytes)} · ${exported.folder}`}>
            <button type="button" className="btn sm" onClick={onShow}>
              <Icon name="folder" size="sm" /> Show in folder
            </button>
          </FileCard>
        </div>
        {below}
      </DialogBody>
      <div className="row end">
        <Button label="Save a copy somewhere else…" variant="ghost" busy={doing === "elsewhere"} onClick={act("elsewhere", onSaveElsewhere)} />
        <span className="spacer" />
        {foot ? (
          foot(main, close)
        ) : (
          <button type="button" className="btn primary" ref={main} onClick={close}>
            Done
          </button>
        )}
      </div>
    </Dialog>
  );
}
