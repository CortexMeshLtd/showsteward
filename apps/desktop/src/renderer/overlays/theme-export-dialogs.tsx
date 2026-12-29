/**
 * Exporting a theme (decision 73): S-O43 asks whether it goes as a web page or a file, and S-O44 says
 * where it went, or why it didn't. theme-actions.tsx opens them and does the
 * work, so an export carries on if its dialog is closed.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { LOOK_TYPES, type LeavingLook, type OwnThemeExportCheck, type ThemeExportKind } from "@showsteward/protocol";
import { autofocus, Banner, Button, Chip, Dialog, Icon, useBusy, useToaster } from "@showsteward/ui";
import type { ThemeExported } from "../../bridge/themes-api.js";
import { leavingLine, notInIt, onesLeftOut, pageTooBig, sayKind, saysWords } from "../widget-looks/arriving-format.js";
import { LookMini, type ThemeLooksShown } from "../widget-looks/look-rows.js";
import { ExportedDialog } from "./exported-dialog.js";
import { takeSavedToasts } from "./own-themes-data.js";
import { animationsWords, exportCardLines, inItWords, KIND_WORDS, smallerPictureWords } from "./theme-share-format.js";
import { DialogBody, PagePictureBox, PickCards, type PagePicture } from "./theme-share-parts.js";

// ---------------------------------------------------------------- S-O43 Export

export function ExportThemeDialog({
  name,
  check,
  picture,
  looks: drawnLooks,
  onTicks,
  onEditLook,
  onExport,
  onClose,
}: {
  name: string;
  check: OwnThemeExportCheck;
  picture: PagePicture;
  /** S-O51: the theme's widgets as they are drawn; undefined for a theme with no HTML of its own. */
  looks?: ThemeLooksShown | undefined;
  /** What is ticked has changed, so the page's picture has too. */
  onTicks: (looks: readonly string[]) => void;
  onEditLook: (look: LeavingLook) => void;
  /** `remember`: the kind was picked by hand. Resolves to why it couldn't be done, or null. */
  onExport: (kind: ThemeExportKind, remember: boolean, looks: readonly string[]) => Promise<string | null>;
  onClose: () => void;
}): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [wanted, setKind] = useState<ThemeExportKind>(check.kind);
  const [picked, setPicked] = useState(false);
  const [busy, run] = useBusy();
  const [failed, setFailed] = useState<string | null>(null);
  const inTheme = LOOK_TYPES.flatMap((type) => (check.looks ?? []).filter((l) => l.type === type));
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(inTheme.filter((l) => l.why === null).map((l) => l.id)));
  const looksTooBig = check.page.fits ? pageTooBig(check, ticked) : null;
  const fits = check.page.fits && looksTooBig === null;
  /** The kind picked, while it can be: untick one, and the page is picked again. */
  const kind = fits ? wanted : "file";
  const lines = looksTooBig === null ? exportCardLines(check) : { ...exportCardLines(check), page: looksTooBig };
  const smaller = fits ? smallerPictureWords(check) : null;
  const ones = onesLeftOut(check.ones ?? 0);
  const naming = inTheme.filter((l) => ticked.has(l.id) && l.says.length > 0);

  const tick = (id: string, on: boolean): void => {
    if (busy) return;
    const next = new Set(ticked);
    if (on) next.add(id);
    else next.delete(id);
    setTicked(next);
    onTicks([...next]);
  };

  const go = (): void => {
    if (busy) return;
    setFailed(null);
    // With only the file to choose, nothing was chosen.
    void run(() => onExport(kind, picked && fits, [...ticked])).then(setFailed);
  };

  return (
    <Dialog ref={dialog} className="dialog wide tsh tsh-export" labelledBy={`${ids}-title`} onClose={onClose}>
      <h2 id={`${ids}-title`}>Export {name}</h2>
      <DialogBody label="What to export">
        <PickCards
          className="grid g2 tsh-kinds"
          cardClass="tsh-kind"
          label="What to export"
          value={kind}
          onPick={(next) => {
            if (busy) return;
            setKind(next);
            setPicked(true);
          }}
          onEnter={go}
          pickedRef={autofocus}
          cards={[
            {
              key: "page",
              disabled: !fits,
              content: (
                <>
                  <PagePictureBox picture={picture} alt="" />
                  <span className="tsh-kind-name">
                    <b>{KIND_WORDS.page}</b> {fits ? <Chip tone="good">Recommended</Chip> : <Chip tone="warn">Too big</Chip>}
                  </span>
                  <span className="small muted">{lines.page}</span>
                </>
              ),
            },
            {
              key: "file",
              content: (
                <>
                  <span className="tsh-pic tsh-filepic">
                    <Icon name="package" size="xl" />
                  </span>
                  <span className="tsh-kind-name">
                    <b>{KIND_WORDS.file}</b>
                  </span>
                  <span className="small muted">{lines.file}</span>
                </>
              ),
            },
          ]}
        />
        {inTheme.length > 0 && (
          <section aria-labelledby={`${ids}-looks`}>
            <h3 className="tsh-h4 lks-h" id={`${ids}-looks`}>
              HTML to put in it
            </h3>
            <ul
              className="card lks-rows"
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.repeat) return;
                e.preventDefault();
                go();
              }}
            >
              {inTheme.map((look) => (
                <li key={look.id}>
                  <label className="lks-row">
                    <input
                      type="checkbox"
                      className="box"
                      aria-labelledby={`${ids}-${look.id}`}
                      aria-describedby={`${ids}-${look.id}-line`}
                      checked={ticked.has(look.id)}
                      disabled={look.why !== null}
                      onChange={(e) => tick(look.id, e.currentTarget.checked)}
                    />
                    <LookMini
                      type={look.type}
                      frame={drawnLooks?.frames[look.type] ?? null}
                      theme={drawnLooks?.theme}
                      off={look.why !== null}
                      label={look.name}
                    />
                    <span className="grow">
                      <b id={`${ids}-${look.id}`}>{look.name}</b>
                      <span className="small muted" id={`${ids}-${look.id}-line`}>
                        {look.why !== null
                          ? `Can't go in the file. ${look.why}`
                          : ticked.has(look.id)
                            ? leavingLine(look)
                            : "Stays out of the file. Your own theme keeps it"}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}
        {inTheme.some((l) => l.type === "alert" && ticked.has(l.id)) && (
          <Banner
            tone="info"
            title={`Only the card goes in ${sayKind(kind)}`}
            text="Your alerts' words, amounts and sounds stay yours. Someone who adds this theme keeps their own."
          />
        )}
        <div role="status" className="lks-news">
          {naming.map((look) => (
            <Banner
              key={look.id}
              tone="warn"
              title={`Your channel name is in the HTML of ${look.name}`}
              text={saysWords(look, sayKind(kind)) ?? ""}
              asWritten
              actions={<Button label="Edit HTML" size="sm" aria-label={`Edit HTML of ${look.name}`} onClick={() => onEditLook(look)} />}
            />
          ))}
        </div>
        {smaller && <Banner tone="warn" icon="image" title="The page gets a smaller copy of the picture" text={smaller} asWritten />}
        <div className="tsh-list">
          <div>
            <Icon name="sliders" size="sm" />
            <span>
              {inItWords(
                check,
                inTheme.filter((l) => ticked.has(l.id)).map((l) => l.type),
              )}
            </span>
          </div>
          {(check.animations ?? []).length > 0 && (
            <div>
              <Icon name="film" size="sm" />
              <span>{animationsWords(check.animations!)}</span>
            </div>
          )}
          {ones && (
            <div>
              <Icon name="info" size="sm" />
              <span>{ones}</span>
            </div>
          )}
          <div>
            <Icon name="lock" size="sm" className="ot-good" />
            <span>
              {inTheme.length > 0
                ? notInIt(naming.length > 0)
                : "Not in it: your channel, viewers, sign-ins, layouts or folders. The names people see on the page are made up."}
            </span>
          </div>
        </div>
        {failed && (
          <div role="alert">
            <Banner tone="bad" title={`${name} couldn't be exported`} text={failed} asWritten />
          </div>
        )}
      </DialogBody>
      <div className="row end">
        <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
          Cancel
        </button>
        <Button label="Export" variant="primary" icon="upload" busy={busy} onClick={go} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- S-O44 Exported

export function ThemeExportedDialog({
  name,
  exported,
  picture,
  onClose,
  onTryAgain,
  onSaveElsewhere,
  onShow,
  onOpen,
  onFileToo,
}: {
  name: string;
  exported: ThemeExported;
  picture: PagePicture;
  onClose: () => void;
  onTryAgain: () => Promise<void>;
  onSaveElsewhere: () => Promise<void>;
  onShow: () => void;
  /** "Open it to look": the page, in the streamer's own browser. */
  onOpen: () => void;
  /** Resolves to whether it was saved. */
  onFileToo: () => Promise<boolean>;
}): ReactElement {
  const toaster = useToaster();
  const [saving, run] = useBusy();
  /** Once is enough: again would only make another copy with a number on it. */
  const [fileToo, setFileToo] = useState(false);
  const { saved } = exported.result;
  // UX-138: the dialog says it is saved, so the theme's own "Saved" toast goes.
  useEffect(() => {
    if (!saved) return;
    for (const toast of takeSavedToasts()) toaster.dismiss(toast);
  }, [toaster, saved]);
  const saveFileToo = (): void => {
    if (!saving) void run(async () => setFileToo(await onFileToo()));
  };
  const again = { name, exported, kind: exported.kind, onClose, onTryAgain, onSaveElsewhere, onShow };
  if (exported.kind !== "page")
    return <ExportedDialog {...again} below={<p className="small">Anyone with ShowSteward can add it on Themes: New theme, then Open a file.</p>} />;
  return (
    <ExportedDialog
      {...again}
      now={String(fileToo)}
      above={picture !== null && <PagePictureBox picture={picture} alt={`${name}'s page, as it opens in a browser`} />}
      below={
        <div className="row">
          <span className="small muted grow">Some chat apps and email refuse web pages, or show them as text.</span>
          {fileToo ? (
            <span className="small">
              <Icon name="check" size="sm" className="ot-good" /> Theme file saved
            </span>
          ) : (
            <Button label="Save the theme file too" size="sm" busy={saving} onClick={saveFileToo} />
          )}
        </div>
      }
      foot={(main, close) => (
        <>
          <button type="button" className="btn" onClick={close}>
            Done
          </button>
          <Button label="Open it to look" variant="primary" icon="external" ref={main} onClick={onOpen} />
        </>
      )}
    />
  );
}
