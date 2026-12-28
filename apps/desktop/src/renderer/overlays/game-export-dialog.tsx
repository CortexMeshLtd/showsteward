/**
 * S-O82 Export a game (decision 78), from its menu on Game layouts: what goes in the file and a tick for its theme, then
 * where it went, or why it didn't. The window process picks the file (bridge/game-files-api.ts).
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { OVERLAY_THEMES, type GameExportCheck, type GameLayoutInfo, type GameLayoutsState, type OwnTheme, type PlayerLayout } from "@showsteward/protocol";
import { Banner, Button, Dialog, Icon, useBusy, useToaster } from "@showsteward/ui";
import type { GameExported } from "../../bridge/game-files-api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { ExportedDialog } from "./exported-dialog.js";
import { inTheFile, nameOnlyWords, pictureBoxes, themeTickWords } from "./game-files-format.js";
import { nameCounters } from "./layout-format.js";
import { Themed, ThemeStage, type ThemeLook } from "./overlay-preview.js";
import { builtInLook, ownLook } from "./own-theme-dialogs.js";
import type { ThemeData } from "./own-themes-data.js";
import { DialogBody, useMainButton } from "./theme-share-parts.js";

type Themes = Pick<ThemeData, "own" | "settings">;

interface Ready {
  check: GameExportCheck;
  /** One that couldn't be read just now has no drawing. */
  layouts: readonly { name: string; layout: PlayerLayout }[];
}

/** The theme the game has on stream: Default's when its own has been deleted. */
function themeOf(game: GameLayoutInfo, state: GameLayoutsState, { own, settings }: Themes): { own: OwnTheme | null; look: ThemeLook } {
  const id = game.wrong.includes("theme-gone") ? state.themeWithoutGame : game.theme;
  const mine = own?.find((t) => t.id === id) ?? null;
  return { own: mine, look: mine ? ownLook(mine) : builtInLook(settings, OVERLAY_THEMES.find((t) => t.id === id)?.id ?? "marquee") };
}

/** Asks what the export would be, then shows the dialogs. An export carries on if they are closed, and a message says how it went. */
export function ExportGame({
  game,
  state,
  themes,
  onClose,
}: {
  game: GameLayoutInfo;
  state: GameLayoutsState;
  themes: Themes;
  onClose: () => void;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const { id, name } = game;
  const [ready, setReady] = useState<Ready | null>(null);
  /** `elsewhere`: it was for a place the streamer chose, so "Try again" asks where again. */
  const [done, setDone] = useState<{ exported: GameExported; elsewhere: boolean; theme: boolean } | null>(null);
  const open = useRef(true);
  const closing = useRef(onClose);
  closing.current = onClose;
  const group = state.groups.find((g) => g.id === (game.wrong.includes("layouts-gone") ? null : game.group));
  /** Its layouts when this opened: a change on stream meanwhile doesn't ask again. */
  const asked = useRef(group?.layouts ?? []);

  useEffect(() => {
    let live = true;
    open.current = true;
    const read = async (): Promise<Ready> => {
      const [check, counters, layouts] = await Promise.all([
        bridge.request("gameLayouts.exportCheck", { id }),
        bridge.request("counters.list", {}).catch(() => null),
        Promise.all(asked.current.map((l) => bridge.request("overlayLayout.get", { layout: l.id }).catch(() => null))),
      ]);
      return {
        check,
        layouts: layouts.flatMap((l, i) =>
          l ? [{ name: asked.current[i]!.name, layout: { ...l.layout, widgets: nameCounters(l.layout.widgets, counters?.counters ?? null) } }] : [],
        ),
      };
    };
    read().then(
      (now) => {
        if (live) setReady(now);
      },
      (err: unknown) => {
        if (!live) return;
        toaster.show({ kind: "problem", title: `${name} couldn't be exported`, text: failureText(err, "save") });
        closing.current();
      },
    );
    return () => {
      live = false;
      open.current = false;
    };
  }, [bridge, toaster, id, name]);

  const problem = (title: string, text: string): void => void toaster.show({ kind: "problem", title, text });

  /** Into the exports folder. Resolves to why it couldn't be asked for, or null. */
  const exportIt = async (theme: boolean): Promise<string | null> => {
    try {
      const exported = await bridge.gameFiles.exportFile(id, theme);
      if (open.current) setDone({ exported, elsewhere: false, theme });
      else if (exported.result.saved) toaster.show({ kind: "done", title: `${name} is exported`, text: `${exported.fileName} is in ${exported.folder}.` });
      else problem(`${name} couldn't be exported`, `${exported.result.title}. ${exported.result.reason}`);
      return null;
    } catch (err) {
      return failureText(err, "save");
    }
  };
  /** "Save a copy somewhere else…". After an export that failed, the dialog shows how this one went. */
  const saveElsewhere = async (theme: boolean, failed: boolean): Promise<void> => {
    const title = `${name} couldn't be saved`;
    try {
      const exported = await bridge.gameFiles.saveCopy(id, theme);
      if (!exported) return;
      if (failed && open.current) setDone({ exported, elsewhere: true, theme });
      else if (exported.result.saved) toaster.show({ kind: "done", title: `Saved a copy to ${exported.folder}` });
      else problem(title, `${exported.result.title}. ${exported.result.reason}`);
    } catch (err) {
      problem(title, failureText(err, "save"));
    }
  };
  const showFile = async (file: string | null): Promise<void> => {
    await bridge.gameFiles.showFile(file ?? undefined).catch((err: unknown) => problem("The folder didn't open", failureText(err, "change")));
  };

  if (done) {
    const { exported, elsewhere, theme } = done;
    return (
      <ExportedDialog
        className="gf-dialog"
        name={name}
        exported={exported}
        below={<p className="small">Anyone with ShowSteward can add it with &quot;Import a game…&quot; on Game layouts.</p>}
        onClose={onClose}
        onTryAgain={async () => {
          if (elsewhere) return saveElsewhere(theme, true);
          const failed = await exportIt(theme);
          if (failed) problem(`${name} couldn't be exported`, failed);
        }}
        onSaveElsewhere={() => saveElsewhere(theme, !exported.result.saved)}
        onShow={() => void showFile(exported.file)}
      />
    );
  }
  return ready && <ExportDialog name={name} {...ready} theme={themeOf(game, state, themes)} onExport={exportIt} onClose={onClose} />;
}

function ExportDialog({
  name,
  check,
  layouts,
  theme,
  onExport,
  onClose,
}: Ready & {
  name: string;
  theme: ReturnType<typeof themeOf>;
  onExport: (theme: boolean) => Promise<string | null>;
  onClose: () => void;
}): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useMainButton("");
  const [withTheme, setWithTheme] = useState(true);
  const [busy, run] = useBusy();
  const [failed, setFailed] = useState<string | null>(null);
  const nameOnly = nameOnlyWords(check);

  const go = (): void => {
    if (busy) return;
    setFailed(null);
    void run(() => onExport(withTheme)).then(setFailed);
  };

  return (
    <Dialog ref={dialog} className="dialog tsh gf-dialog" labelledBy={`${ids}-title`} onClose={onClose}>
      <h2 id={`${ids}-title`}>Export {name}</h2>
      <DialogBody label="What to export">
        {layouts.length > 0 && (
          <div className="gf-pictures">
            {layouts.map((l, i) => (
              <LayoutPicture key={i} name={l.name} layout={l.layout} look={theme.look} />
            ))}
          </div>
        )}
        {check.theme.own && (
          <label className="check gf-theme">
            <input
              type="checkbox"
              className="box"
              checked={withTheme}
              disabled={busy}
              aria-labelledby={`${ids}-theme`}
              aria-describedby={`${ids}-theme-line`}
              onChange={(e) => setWithTheme(e.currentTarget.checked)}
            />
            <span>
              <span id={`${ids}-theme`}>
                Put its theme in, <b>{check.theme.name}</b>
              </span>
              <span className="small muted" id={`${ids}-theme-line`}>
                {themeTickWords(theme.own, check.theme.looks > 0)}
              </span>
            </span>
          </label>
        )}
        <div className="tsh-list">
          <div>
            <Icon name="layers" size="sm" />
            <span>{inTheFile(check)}</span>
          </div>
          {nameOnly && (
            <div>
              <Icon name="flag" size="sm" />
              <span>{nameOnly}</span>
            </div>
          )}
          {check.notes.map((note) => (
            <div key={note}>
              <Icon name="info" size="sm" />
              <span>{note}</span>
            </div>
          ))}
          <div>
            <Icon name="lock" size="sm" className="ot-good" />
            <span>Not in it: your viewers, donations, sign-ins or anything else you have set up.</span>
          </div>
        </div>
        {failed && (
          <div role="alert">
            <Banner tone="bad" title={`${name} couldn't be exported`} text={failed} asWritten />
          </div>
        )}
      </DialogBody>
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label="Export" variant="primary" icon="upload" busy={busy} ref={main} onClick={go} />
      </div>
    </Dialog>
  );
}

/** A card with one line of words, on a stream 1080 high. */
const CARD_ROOM = 170;

/** A layout drawn small in the game's theme: a text card for each widget, where it is, but never so low that its words are cut off. */
function LayoutPicture({ name, layout, look }: { name: string; layout: PlayerLayout; look: ThemeLook }): ReactElement {
  return (
    <figure>
      <ThemeStage look={look} label={`${name}, drawn small`}>
        {pictureBoxes(layout).map(({ id, words, left, top, width, height }) => (
          <Themed
            key={id}
            kind="text-label"
            box={[left * 19.2, Math.min(top * 10.8, 1080 - CARD_ROOM), width * 19.2, Math.max((height ?? 0) * 10.8, CARD_ROOM)]}
            scale={2.2}
            now={{ texts: { label: "", text: words }, classes: ["on-card"] }}
          />
        ))}
      </ThemeStage>
      <figcaption title={name}>{name}</figcaption>
    </figure>
  );
}
