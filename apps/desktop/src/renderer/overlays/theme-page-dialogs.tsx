/**
 * Making a theme by hand (decision 73): S-O47 makes a web page with a theme in it, to change in a text
 * editor, and S-O48 says what to do with it. The streamer's own themes and the stream are left alone.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement, type RefObject } from "react";
import { OWN_THEME_LIMITS, type OverlayThemeSettings } from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, Icon } from "@showsteward/ui";
import type { PickedFile } from "../../bridge/api.js";
import type { ThemeExported, ThemePageToMake } from "../../bridge/themes-api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { SampleAlert, ThemeStage } from "./overlay-preview.js";
import { builtInLook, SCRATCH_LOOK } from "./own-theme-dialogs.js";
import { themeFileTypeProblem } from "./own-themes-format.js";
import { ThemeGames, themesShown, useGameShown } from "./theme-games.js";
import { pageStarts } from "./theme-share-format.js";
import { DialogBody, FileCard, PageLines, PickCards, useMainButton } from "./theme-share-parts.js";

type Part = "picture" | "font";
const PARTS: Readonly<Record<Part, { icon: "image" | "type"; title: string; types: string; pick: "image" | "font" }>> = {
  picture: { icon: "image", title: "A picture of your own", types: "PNG, JPG or WebP. You can skip this.", pick: "image" },
  font: { icon: "type", title: "A font of your own", types: "TTF, OTF or WOFF2. You can skip this.", pick: "font" },
};
const FONT_ENDING = /\.(?:ttf|otf|woff2?|ttc|fon)$/i;

// ---------------------------------------------------------------- S-O47

export function MakePageDialog({
  settings,
  called,
  takeDrop,
  onMake,
  onEditor,
  onClose,
}: {
  settings: OverlayThemeSettings | null;
  /** The name already given to it in New theme. */
  called: string | null;
  /** Files dropped on the window while this is open come here. */
  takeDrop: RefObject<((files: readonly PickedFile[]) => void) | null>;
  /** Resolves to why the page couldn't be made, or null. */
  onMake: (page: ThemePageToMake) => Promise<{ title: string; text: string } | null>;
  /** "Make it in ShowSteward". */
  onEditor: () => void;
  onClose: () => void;
}): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(called ?? "My first theme");
  const [start, setStart] = useState("scratch");
  const [games, setGames] = useGameShown(settings?.theme);
  const starts = pageStarts(themesShown(games));
  const [files, setFiles] = useState<Record<Part, PickedFile | null>>({ picture: null, font: null });
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const unnamed = name.trim() === "";

  const give = useCallback((part: Part, file: PickedFile): void => {
    const wrong = themeFileTypeProblem(file.name, part);
    setProblem(wrong ? { title: `"${file.name}" couldn't be used`, text: wrong } : null);
    if (!wrong) setFiles((f) => ({ ...f, [part]: file }));
  }, []);
  const choose = async (part: Part): Promise<void> => {
    try {
      const [file] = await bridge.files.pick(PARTS[part].pick);
      if (file) give(part, file);
    } catch (err) {
      setProblem({ title: "The file window didn't open", text: failureText(err, "change") });
    }
  };
  useEffect(() => {
    takeDrop.current = (dropped) => dropped.slice(0, 2).forEach((file) => give(FONT_ENDING.test(file.name) ? "font" : "picture", file));
    return () => void (takeDrop.current = null);
  }, [takeDrop, give]);

  const make = async (): Promise<void> => {
    if (busy || unnamed) return;
    setBusy(true);
    setProblem(null);
    const { from } = starts.find((s) => s.key === start)!;
    setProblem(await onMake({ name: name.trim(), from, picture: files.picture?.path ?? null, font: files.font?.path ?? null }));
    setBusy(false);
  };

  return (
    <Dialog ref={dialog} className="dialog wide tsh tsh-hand" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose}>
      <div>
        <h2 id={`${ids}-title`}>Make a theme by hand</h2>
        <p id={`${ids}-body`} className="tsh-lead">
          You get a web page with the theme inside. Change it in a text editor and refresh to see it.
        </p>
      </div>
      <DialogBody label="The theme to start with">
        <div className="field">
          <label htmlFor={`${ids}-name`}>Name</label>
          <input
            id={`${ids}-name`}
            className="input ot-name"
            value={name}
            ref={autofocus}
            maxLength={OWN_THEME_LIMITS.name}
            aria-invalid={unnamed}
            aria-describedby={unnamed ? `${ids}-unnamed` : undefined}
            onChange={(e) => setName(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void make();
            }}
          />
          {unnamed && (
            <span className="error" id={`${ids}-unnamed`}>
              Give it a name.
            </span>
          )}
        </div>
        <div className="field">
          <span className="label" id={`${ids}-from`}>
            Start from
          </span>
          <ThemeGames
            value={games}
            onChange={(game) => {
              setGames(game);
              // The one that was picked is no longer on show.
              if (start !== "scratch") setStart(themesShown(game)[0]!);
            }}
          />
          <PickCards
            className="tsh-starts"
            cardClass="tsh-start"
            labelledBy={`${ids}-from`}
            value={start}
            onPick={setStart}
            onEnter={() => void make()}
            cards={starts.map(({ key, from, title }) => ({
              key,
              content: (
                <>
                  <span aria-hidden="true">
                    <ThemeStage look={from.kind === "scratch" ? SCRATCH_LOOK : builtInLook(settings, from.id)} label={title}>
                      <SampleAlert />
                    </ThemeStage>
                  </span>
                  <b>{title}</b>
                </>
              ),
            }))}
          />
        </div>
        <div className="tsh-own">
          {(["picture", "font"] as const).map((part) => {
            const { icon, title, types } = PARTS[part];
            const file = files[part];
            return (
              <div key={part} className="card row" role="group" aria-labelledby={`${ids}-${part}`}>
                <Icon name={icon} />
                <div className="grow">
                  <b id={`${ids}-${part}`}>{title}</b>
                  <div className="small muted tsh-own-file">{file ? file.name : types}</div>
                </div>
                {file && (
                  <Button
                    label={part === "picture" ? "Leave the picture out" : "Leave the font out"}
                    iconOnly
                    icon="x"
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      // This button goes, so the keyboard moves to the one beside it.
                      (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
                      setFiles((f) => ({ ...f, [part]: null }));
                    }}
                  />
                )}
                <button type="button" className="btn sm" onClick={() => void choose(part)}>
                  {file ? "Change…" : "Choose…"}
                </button>
              </div>
            );
          })}
        </div>
        {problem && (
          <div role="alert">
            <Banner tone="bad" title={problem.title} text={problem.text} asWritten />
          </div>
        )}
      </DialogBody>
      <div className="row end">
        <span className="small muted grow">
          Rather not touch a file?{" "}
          <button type="button" className="tsh-link" onClick={onEditor}>
            Make it in ShowSteward
          </button>{" "}
          and export it from there.
        </span>
        <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
          Cancel
        </button>
        <Button label="Make the page" variant="primary" busy={busy} disabled={unnamed} onClick={() => void make()} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- S-O48

const STEPS = [
  ["Open it in your browser", "Leave it open. This is where you see the theme."],
  [
    "Open the same file in a text editor",
    navigator.userAgent.includes("Windows")
      ? "In the folder, right-click it, then Open with, then Notepad."
      : "In the folder, right-click it, then Open with, then a text editor.",
  ],
  ["Change a value, save, refresh", "A mistake is shown at the top of the page, with its line."],
] as const;

export function PageMadeDialog({
  name,
  made,
  onShow,
  onOpen,
  onClose,
}: {
  name: string;
  made: ThemeExported;
  onShow: () => void;
  onOpen: () => void;
  onClose: () => void;
}): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useMainButton(null);
  return (
    <Dialog ref={dialog} className="dialog wide tsh tsh-hand" labelledBy={`${ids}-title`} describedBy={`${ids}-steps`} onClose={onClose}>
      <h2 id={`${ids}-title`} className="row ot-export-title">
        <Icon name="check" className="ot-good" /> <span>{name} is ready to change</span>
      </h2>
      <DialogBody label="What to do next">
        <FileCard kind="page" name={made.fileName} line={made.folder}>
          <button type="button" className="btn sm" onClick={onShow}>
            <Icon name="folder" size="sm" /> Show in folder
          </button>
        </FileCard>
        <div className="tsh-two">
          <ol className="tsh-steps" id={`${ids}-steps`}>
            {STEPS.map(([title, text]) => (
              <li key={title}>
                <div>
                  <b>{title}</b>
                  <span>{text}</span>
                </div>
              </li>
            ))}
          </ol>
          {made.result.saved && <PageLines lines={made.result.lines} label="A few lines from the file" />}
        </div>
        <p className="small">When you like it, import it here like any other theme, or send the file to somebody.</p>
      </DialogBody>
      <div className="row end">
        <button type="button" className="btn ghost" onClick={() => dialog.current?.close("done")}>
          Done
        </button>
        <Button label="Open it in my browser" variant="primary" icon="external" ref={main} onClick={onOpen} />
      </div>
    </Dialog>
  );
}
