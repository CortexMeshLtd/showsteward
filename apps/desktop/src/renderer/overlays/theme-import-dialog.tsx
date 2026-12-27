/**
 * Import a theme (decision 73): S-O45, a theme page or a theme file checked and shown before anything
 * is added, and S-O46, why one can't be. The file is only ever read by the Core, as text: what is drawn
 * here is ShowSteward's own drawing of the values that would be added.
 *
 * The widgets' HTML in it (S-O52 to S-O54, S-O60; theme-import-looks.tsx) is opened one at a time, and only
 * those kept are named to the Core, by the hash of what was on show.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import {
  isLookWidgetType,
  ownFontAlias,
  type ArrivedLookInfo,
  type LookType,
  type OwnTheme,
  type OwnThemeInspection,
  type ThemeRefusal,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import type { ThemeLook } from "./overlay-preview.js";
import { ThemeCardStage } from "./own-theme-dialogs.js";
import { addedToast, addNote, alertSetLine, fileLine, insideLines, kindByName, otherMistakes, refusedFileLine, takesWords } from "./theme-share-format.js";
import { DialogBody, FileCard, PageLines, useMainButton } from "./theme-share-parts.js";
import { ArrivingLooks, openedLook, standingOf, useLookSteps } from "./theme-import-looks.js";
import { notAdded, useFileCheck, type FileToCheck } from "./use-file-check.js";
import { useMedia } from "./use-media.js";
import { forKind, leftOutText, listOf, lookTheme, restIsFine, withoutWords, type Stays } from "../widget-looks/arriving-format.js";
import type { ThemeLooksShown } from "../widget-looks/look-rows.js";

type Good = Extract<OwnThemeInspection, { ok: true }>;

/** A theme not yet added. `font` is the name its font was loaded under (usePreviewFont); null until it is. */
const fileLook = (inspection: Good, font: string | null): ThemeLook => ({
  theme: inspection.theme.look,
  accent: inspection.theme.parts.alerts.accent,
  font: "theme",
  own: {
    parts: inspection.theme.parts,
    picture: inspection.previewPicture ? "preview" : null,
    font: font && inspection.theme.font ? { asset: font, family: inspection.theme.font.family } : null,
  },
  pictureUrl: inspection.previewPicture,
  fontLoaded: true,
});

let previewFonts = 0;

/** A font face from base64 bytes, added to this window; null when the bytes can't be read. */
function addFontFace(family: string, base64: string): FontFace | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const face = new FontFace(family, bytes);
    document.fonts.add(face);
    return face;
  } catch {
    return null;
  }
}

/**
 * The font inside a theme not yet added, loaded into this window from the bytes the check sent (the
 * window takes no font from a data: address), for the preview only. It is never added to the media
 * library, and it is taken out of the window when the dialog closes or another file is chosen.
 * Returns the name it is loaded under (ownFontAlias makes the family), or null: none in the file, too
 * large to send, not loaded yet, or a file that won't load (the preview then uses Nunito).
 */
function usePreviewFont(base64: string | null): string | null {
  const [loaded, setLoaded] = useState<{ from: string; key: string } | null>(null);
  useEffect(() => {
    if (!base64 || typeof FontFace === "undefined") return;
    const key = `preview-${++previewFonts}`;
    const face = addFontFace(ownFontAlias(key), base64);
    if (!face) return;
    let live = true;
    void face.load().then(
      () => {
        if (live) setLoaded({ from: base64, key });
      },
      () => document.fonts.delete(face),
    );
    return () => {
      live = false;
      document.fonts.delete(face);
    };
  }, [base64]);
  return base64 && loaded?.from === base64 ? loaded.key : null;
}

const NO_LOOKS: readonly ArrivedLookInfo[] = [];

/** Checks a file, then shows S-O45 or S-O46. Nothing is on the screen until there is an answer, or a second has gone by. */
export function ImportThemeDialog({
  chosen,
  own,
  inUse,
  onChooseAgain,
  onClose,
  onAdded,
}: {
  chosen: FileToCheck;
  own: readonly OwnTheme[];
  /** The id of the theme on the overlay now: replacing that one changes the stream at once. */
  inUse: string | null;
  onChooseAgain: () => void;
  onClose: () => void;
  /** The streamer's themes have changed: one was added or replaced, or that was taken back. */
  onAdded: () => void;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [clash, setClash] = useState<"keep-both" | "replace">("keep-both");
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const small = useMedia("(max-width: 800px), (max-height: 600px)");
  const { shown, checking, check } = useFileCheck<OwnThemeInspection>(chosen, {
    ask: (path) => bridge.request("overlayThemes.inspect", { path }),
    onAnswer: ({ file, inspection }, before) => {
      const same = before?.file.path === file.path;
      // "Check again" says it looked, whichever way it went.
      if (same && !before.inspection.ok) {
        if (inspection.ok) toaster.show({ kind: "done", title: "Checked. It can be added now." });
        else if (inspection.reason === before.inspection.reason) toaster.show({ kind: "info", title: "Checked again. It is still the same." });
      }
      steps.arrived(inspection.ok ? (inspection.looks ?? NO_LOOKS) : undefined, same);
      setClash("keep-both");
      setFailed(null);
    },
    onNothing: onClose,
  });
  const good = shown?.inspection.ok ? shown.inspection : null;
  const previewFont = usePreviewFont(good?.previewFont ?? null);
  const slow = checking?.slow ? checking.file : null;

  const looks = good?.looks ?? NO_LOOKS;
  const steps = useLookSteps(dialog, looks);
  const { answers, waiting, kept, unfit, show } = steps;
  const main = useMainButton(slow ?? `${shown?.file.path} ${steps.views}`);

  const undo = async (id: string, name: string): Promise<void> => {
    try {
      const result = await bridge.request("overlayThemes.undoImport", { id });
      if (result.ok) toaster.show({ kind: "done", title: `${name} taken back`, text: "Your themes are as they were before the file." });
      else toaster.show({ kind: "problem", title: `${name} wasn't taken back`, text: result.reason });
      onAdded();
    } catch (err) {
      toaster.show({ kind: "problem", title: `${name} wasn't taken back`, text: failureText(err, "change") });
    }
  };

  /** Only those kept go with it. */
  const add = async (withLooks = true): Promise<void> => {
    if (!shown || !good || adding || checking) return;
    setAdding(true);
    setFailed(null);
    try {
      const result = await bridge.request("overlayThemes.import", {
        path: shown.file.path,
        clash,
        looks: withLooks ? kept.flatMap(({ hash }) => (hash ? [hash] : [])) : [],
      });
      const { id, name } = result.theme;
      toaster.show({
        kind: "done",
        title: addedToast({ name, replaced: result.replaced }, good.clash !== null, id === inUse, withoutWords(result.leftOut.length, looks.length)),
        text: leftOutText(result.leftOut),
        lifetimeMs: 10_000,
        action: { label: "Undo", run: () => void undo(id, name) },
      });
      onAdded();
      dialog.current?.close("added");
    } catch (err) {
      setFailed(notAdded(err));
      setAdding(false);
      // Said beside the buttons, so it is seen from one widget's own view too.
      steps.leave();
    }
  };

  if (!slow && !shown) return null;
  const close = (): void => dialog.current?.close("cancel");
  const chooseAgain = (
    <button type="button" className="btn sm" onClick={onChooseAgain}>
      Choose a different file
    </button>
  );
  const frame = (
    describedBy: string | undefined,
    middle: ReactElement,
    foot: ReactElement,
    narrow = false,
    one: { title: string; count: string | null } | null = null,
  ): ReactElement => (
    <Dialog
      ref={dialog}
      className={`dialog wide tsh tsh-import${narrow ? " tsh-refused" : ""}${one ? " lks-step" : ""}`}
      labelledBy={`${ids}-title`}
      describedBy={describedBy}
      onClose={onClose}
    >
      <div className="row">
        <h2 id={`${ids}-title`} className="grow">
          {one?.title ?? "Import a theme"}
        </h2>
        {one?.count && <Chip>{one.count}</Chip>}
      </div>
      {/* From its top each time: another one, or back at the list. */}
      <DialogBody key={steps.views} label={one ? "About this HTML" : "About this theme"}>
        {middle}
      </DialogBody>
      {foot}
    </Dialog>
  );

  if (slow || !shown) {
    const file = slow!;
    const kind = kindByName(file.name);
    return frame(
      undefined,
      <>
        <FileCard kind={kind} name={file.name} line={fileLine(kind, file.path)}>
          {chooseAgain}
        </FileCard>
        <CheckingSteps page={kind === "page"} />
      </>,
      <div className="row end">
        <span className="small muted grow">{addNote(false)}</span>
        <button type="button" className="btn ghost" ref={main} onClick={close}>
          Cancel
        </button>
        <button type="button" className="btn primary" disabled>
          Add theme
        </button>
      </div>,
    );
  }

  const { file, inspection } = shown;
  if (!inspection.ok) {
    const { refusal } = inspection;
    return frame(
      `${ids}-why`,
      <Refused id={`${ids}-why`} kind={inspection.file.kind} name={inspection.file.name} path={file.path} refusal={refusal} />,
      <div className="row end">
        <button type="button" className="btn ghost" onClick={close}>
          Close
        </button>
        {refusal.kind === "line" ? (
          <>
            <button type="button" className="btn" onClick={onChooseAgain}>
              Choose a different file
            </button>
            <Button label="Check again" variant="primary" icon="refresh" busy={checking !== null} ref={main} onClick={() => void check(file)} />
          </>
        ) : refusal.kind === "newer" ? (
          <a className={buttonClass({ variant: "primary" })} href="#about" ref={main} onClick={close}>
            Check for an update
          </a>
        ) : (
          <Button label="Choose a different file" variant="primary" busy={checking !== null} ref={main} onClick={onChooseAgain} />
        )}
      </div>,
      true,
    );
  }

  const { theme } = inspection;
  const page = inspection.file.kind === "page";
  const mine = own.find((t) => t.name === inspection.clash);
  const stays: Stays = new Set(clash === "replace" ? (Object.keys(mine?.looks ?? {}) as LookType[]) : []);
  /** What its widgets are drawn in: its own font isn't on the overlay's pages before it is added. */
  const drawnIn = lookTheme({ look: theme.look, parts: theme.parts });
  const without = <Button label="Add without the HTML" busy={adding} onClick={() => void add(false)} />;
  const several = waiting.some((l) => l.type && !isLookWidgetType(l.type)) ? "parts" : "widgets";
  const withoutThem = (
    <Button
      label={kept.length === 0 && looks.length > 1 ? "Add without the HTML" : unfit.length === 1 ? "Add without it" : "Add without them"}
      variant="primary"
      busy={adding || checking !== null}
      ref={main}
      onClick={() => void add()}
    />
  );

  const opened = openedLook(steps, {
    ids,
    file: inspection.file,
    theme,
    main,
    again: { busy: checking !== null, run: () => void check(file) },
    done: withoutThem,
  });
  if (opened) return frame(opened.describedBy, opened.middle, opened.foot, false, opened);

  const shownLooks: ThemeLooksShown | undefined =
    looks.length === 0
      ? undefined
      : {
          theme: drawnIn,
          frames: Object.fromEntries(
            looks.flatMap((l) => (l.type ? [[l.type, ["left", "bad", "newer"].includes(standingOf(l, answers)) ? null : l.frame]] : [])),
          ),
        };
  const from = theme.madeFrom ? `Made from ${theme.madeFrom}` : looks.length > 0 ? "Started from scratch" : null;
  const fileCard = (
    <FileCard kind={inspection.file.kind} name={inspection.file.name} line={fileLine(inspection.file.kind, file.path)}>
      {chooseAgain}
    </FileCard>
  );
  const list = looks.length > 0 && (
    <ArrivingLooks
      looks={looks}
      answers={answers}
      stays={stays}
      theme={drawnIn}
      small={small}
      onOpen={(at) => show({ view: standingOf(looks[at]!, answers) === "bad" ? "wrong" : "look", at })}
      onLeave={close}
    />
  );
  const rest = unfit.length > 0 && (
    <Banner
      tone="info"
      title={
        small ? `${unfit.length === 1 ? unfit[0]!.name : `HTML for ${unfit.length} parts`} can't be added. The rest is fine` : "The rest of the theme is fine"
      }
      text={restIsFine(looks, answers, stays)}
      asWritten
    />
  );
  /** S-O60: the widgets come before the file's name, because they are what the main button is about. */
  const short = small && looks.length > 0;
  return frame(
    `${ids}-note`,
    <>
      {short ? rest : fileCard}
      <div className="tsh-two">
        <div className="tsh-look">
          <ThemeCardStage look={fileLook(inspection, previewFont)} label={`${theme.name}, as it looks`} looks={shownLooks} />
          {inspection.clash === null && !short && (
            <div>
              <b>{theme.name}</b> {(unfit.length > 0 || from) && <span className="small muted">{unfit.length > 0 ? "As it will be added" : from}</span>}
            </div>
          )}
        </div>
        {short && (
          <div className="lks-brings">
            <b>{theme.name}</b>
            <span className="small muted">
              {from}. Brings HTML {listOf(looks.map(forKind))}.
            </span>
          </div>
        )}
        {!short && (
          <div className="tsh-list">
            <h3 className="tsh-h4">What&apos;s inside</h3>
            {insideLines(inspection).map((line) => (
              <div key={line.icon}>
                <Icon name={line.icon} size="sm" />
                <span>{line.text}</span>
              </div>
            ))}
            {(inspection.clash === null || looks.length > 0) && (
              <div>
                <Icon name="bell" size="sm" />
                <span>{alertSetLine(theme.alertSet)}</span>
              </div>
            )}
            {looks.map((l, at) => (
              <div key={at}>
                <Icon name="layers" size="sm" />
                <span>HTML {forKind(l)}</span>
              </div>
            ))}
            {!page && (
              <div>
                <Icon name="shield" size="sm" className="ot-good" />
                <span>Each one is checked. A theme file holds nothing else.</span>
              </div>
            )}
            {page && inspection.clash !== null && (
              <div>
                <Icon name="shield" size="sm" className="ot-good" />
                <span>The rest of the web page is left behind. It is never opened or run here.</span>
              </div>
            )}
          </div>
        )}
      </div>
      {list}
      {!short && rest}
      {inspection.clash === null && short && fileCard}
      {page && inspection.clash === null && (
        <div className="tsh-sort">
          <div>
            <b>
              <Icon name="check" size="sm" className="ot-good" /> ShowSteward takes
            </b>
            {takesWords(theme, looks.length > 0)}
          </div>
          <div>
            <b>
              <Icon name="x" size="sm" /> It leaves behind
            </b>
            The rest of the web page. It is never opened or run here
          </div>
        </div>
      )}
      {inspection.clash !== null && (
        <fieldset className="card ot-clash">
          <legend className="sr-only">The name is taken</legend>
          <div className="row">
            <Icon name="alert" className="ot-warn" />
            <div className="grow">
              <b>You already have a theme called &quot;{inspection.clash}&quot;</b>
              <div className="small muted">Choose what to do with the one that is arriving.</div>
            </div>
          </div>
          <div className="col ot-clash-choices">
            <label className="check">
              <input type="radio" className="radio" name={`${ids}-clash`} checked={clash === "keep-both"} onChange={() => setClash("keep-both")} />
              <span>
                Keep both. Add this one as &quot;{inspection.keepBothName}&quot; <span className="dim small tsh-aside">(recommended)</span>
              </span>
            </label>
            <label className="check">
              <input type="radio" className="radio" name={`${ids}-clash`} checked={clash === "replace"} onChange={() => setClash("replace")} />
              Replace mine with this one
            </label>
          </div>
        </fieldset>
      )}
      {inspection.clash !== null && short && fileCard}
      {failed && (
        <div role="alert">
          <Banner tone="bad" title="The theme wasn't added" text={failed} asWritten />
        </div>
      )}
    </>,
    <div className="row end">
      <span className={`small muted grow${short ? " sr-only" : ""}`} id={`${ids}-note`} aria-live="polite">
        {addNote(clash === "replace" && mine !== undefined && mine.id === inUse)}
      </span>
      <button type="button" className="btn ghost" onClick={close}>
        Cancel
      </button>
      {short && <span className="spacer" />}
      {waiting.length > 0 ? (
        <>
          {without}
          <Button
            label={waiting.length === 1 ? `Look at ${waiting[0]!.name}` : `Look at the ${waiting.length} ${several}`}
            asWritten
            variant="primary"
            icon="eye"
            busy={adding || checking !== null}
            ref={main}
            onClick={() => show({ view: "look", at: looks.indexOf(waiting[0]!) })}
          />
        </>
      ) : (
        <>
          {kept.length > 0 && without}
          {unfit.length > 0 ? (
            withoutThem
          ) : (
            <Button label="Add theme" variant="primary" busy={adding || checking !== null} ref={main} onClick={() => void add()} />
          )}
        </>
      )}
    </div>,
  );
}

/** What is being done with the file. The Core answers once, at the end, so no step is ticked before that. */
function CheckingSteps({ page }: { page: boolean }): ReactElement {
  return (
    <div className="tsh-checks" role="status">
      <div>
        <span className="spinner sm" aria-hidden="true" /> Finding the theme in the {page ? "page" : "file"}
      </div>
      <div className="wait">
        <span aria-hidden="true" /> Checking its values
      </div>
      <div className="wait">
        <span aria-hidden="true" /> Checking its picture and font
      </div>
    </div>
  );
}

/** S-O46: one plain reason; for a page changed by hand, its line, the lines around it and the other mistakes. */
function Refused({ id, kind, name, path, refusal }: { id: string; kind: "page" | "file"; name: string; path: string; refusal: ThemeRefusal }): ReactElement {
  const others = otherMistakes(refusal);
  return (
    <>
      <FileCard kind={kind} name={name} line={refusedFileLine(path)} quiet />
      <div id={id} role="alert">
        <Banner tone="bad" title={refusal.title} text={refusal.text} asWritten />
      </div>
      {refusal.around.length > 0 && <PageLines lines={refusal.around} bad={refusal.line} label="The lines around the mistake" />}
      {others.lines.length > 0 && (
        <div className="small tsh-others">
          <b>{others.lines.length === 1 ? "One more line needs putting right" : "More lines that need putting right"}</b>
          <ul>
            {others.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
          {others.more && <span>{others.more}</span>}
        </div>
      )}
      {refusal.kind === "line" && (
        <p className="small">Open the file in a text editor, change the {refusal.mistakes > 1 ? "lines" : "line"} and save it. Then press Check again.</p>
      )}
    </>
  );
}
