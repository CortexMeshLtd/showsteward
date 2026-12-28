/**
 * S-O01 Overlay themes (Studio, Look): one theme for everything ShowSteward draws on stream (the
 * alerts, chat, now playing, widgets and name tags). "Your themes" (decision 37) sit above the
 * built-in ones, newest first; those can be looked through by the kind of game they are for, and each keeps an accent colour and a font. "Edit" is on every theme
 * (S-O76): on a built-in one it makes a copy to edit (edit-theme.tsx). "Use this theme"
 * (`overlayTheme.use`) also moves the alerts to the theme's matching alert set when they play one of the
 * built-in themed sets; alerts on a set of the streamer's own keep theirs, and the toast says so.
 * Accent and font save at once (`overlayTheme.tweak`).
 *
 * Import a theme… (S-O45) checks a theme page or file chosen in the file dialog, or dropped on the
 * window, before anything is added. Export… (S-O43) asks which of the two to save, into the exports
 * folder. Make one by hand… (S-O47) makes a theme page to change in a text editor. Delete (S-O11) asks
 * first and, for the theme in use, switches the overlay to another one.
 *
 * The settings follow `settings.changed`, so a change made elsewhere (a restore, a profile import)
 * shows here at once.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react";
import {
  OVERLAY_THEMES,
  overlayThemeTweak,
  mayBeGame,
  mayBeTheme,
  THEME_FILE_EXTENSION,
  THEME_PAGE_EXTENSION,
  type LookSummary,
  type OverlayThemeFont,
  type OverlayThemeId,
  type OwnTheme,
  type OwnThemeExportCheck,
  type ThemeExportKind,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, Icon, PageHeader, useToaster, spell, spelt } from "@showsteward/ui";
import type { ConnectionState, PickedFile } from "../../bridge/api.js";
import type { ThemeExported, ThemePageToMake } from "../../bridge/themes-api.js";
import { useBridge, useTopic } from "../bridge.js";
import { themeLooksShown } from "../widget-looks/look-rows.js";
import { failureText } from "../commands/commands-format.js";
import { useDelayedSave } from "../shell/delayed-save.js";
import { useEditTheme, type ThemeToEdit } from "./edit-theme.js";
import { previewRoute } from "./layout-format.js";
import { themeRoute } from "./look-routes.js";
import { builtInLook, DeleteThemeDialog, NewThemeDialog, ownLook, ThemeCardStage } from "./own-theme-dialogs.js";
import { useThemeData } from "./own-themes-data.js";
import { ThemeGames, themesShown, type GameShown } from "./theme-games.js";
import { newestFirst, ownThemeLine, ownThemeUsedToast, themeNameOf } from "./own-themes-format.js";
import { FONT_CHOICES, isThemeSwatch, themeAccent, themeInfo, themeUsedToast } from "./overlays-format.js";
import { ExportThemeDialog, ThemeExportedDialog } from "./theme-export-dialogs.js";
import { ImportThemeDialog } from "./theme-import-dialog.js";
import { MakePageDialog, PageMadeDialog } from "./theme-page-dialogs.js";
import { htmlCount, typePlace } from "./theme-places.js";
import type { PagePicture } from "./theme-share-parts.js";
import type { FileToCheck } from "./use-file-check.js";
import { useWindowFileDrop } from "./window-file-drop.js";

/** How long the custom colour waits after the last move before it saves. */
const CUSTOM_SAVE_DELAY_MS = 300;

const NO_LOOKS: readonly LookSummary[] = [];

type OpenDialog =
  | { kind: "new" }
  | { kind: "import"; chosen: FileToCheck }
  | { kind: "export"; theme: OwnTheme; check: OwnThemeExportCheck }
  /** `elsewhere`: it was for a place the streamer chose, so "Try again" asks where again. */
  | { kind: "exported"; theme: OwnTheme; exported: ThemeExported; elsewhere: boolean; looks: readonly string[] }
  | { kind: "by-hand" }
  | { kind: "page-made"; name: string; made: ThemeExported }
  | { kind: "delete"; theme: OwnTheme };

export function ThemesView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const data = useThemeData(connection);
  const { settings, setSettings } = data;
  const own = data.own ?? [];
  const looks = useTopic("widgetLooks.state")?.looks ?? NO_LOOKS;
  const [edit, editDialog] = useEditTheme();
  const [games, setGames] = useState<GameShown>("all");
  const [dialog, setDrawn] = useState<OpenDialog | null>(null);
  /** The dialog open now, for what comes back after a wait. */
  const open = useRef<OpenDialog | null>(null);
  const setDialog = useCallback((next: OpenDialog | null): void => {
    open.current = next;
    setDrawn(next);
  }, []);
  /** Closes `kind`, unless another dialog has taken its place. */
  const closed = (kind: OpenDialog["kind"]) => (): void => {
    if (open.current?.kind === kind) setDialog(null);
  };
  const [picture, drawPicture] = usePagePicture();
  /** The theme S-O43 is being got ready for. */
  const [asking, setAsking] = useState<string | null>(null);
  const takeDrop = useRef<((files: readonly PickedFile[]) => void) | null>(null);
  const offline = connection !== "connected";

  const use = async (theme: string): Promise<void> => {
    if (!settings || settings.theme === theme) return;
    const before = settings;
    setSettings({ ...settings, theme });
    try {
      const result = await bridge.request("overlayTheme.use", { theme });
      setSettings(result.settings);
      const name = themeNameOf(theme, own);
      const toast = (OVERLAY_THEMES as readonly { id: string }[]).some((t) => t.id === theme)
        ? themeUsedToast(theme as OverlayThemeId, result.alerts.note)
        : ownThemeUsedToast(name ?? "Your theme", result.alerts.note);
      toaster.show({ kind: "done", title: toast.title, text: toast.text });
    } catch (err) {
      setSettings(before);
      toaster.show({ kind: "problem", title: "The theme did not change", text: failureText(err, "change") });
    }
  };

  const tweak = async (theme: OverlayThemeId, change: { accent?: string | null; font?: OverlayThemeFont }): Promise<void> => {
    if (!settings) return;
    const before = settings;
    setSettings({ ...settings, tweaks: { ...settings.tweaks, [theme]: { ...overlayThemeTweak(settings, theme), ...change } } });
    try {
      setSettings(await bridge.request("overlayTheme.tweak", { theme, ...change }));
    } catch (err) {
      setSettings(before);
      toaster.show({ kind: "problem", title: "Not saved", text: failureText(err, "save") });
    }
  };

  /** S-O45: checked in its dialog, which shows once there is something to show. */
  const importFile = (file: PickedFile): void => setDialog({ kind: "import", chosen: { file } });

  const pickFile = async (): Promise<void> => {
    try {
      const [file] = await bridge.files.pick("theme");
      if (file) importFile(file);
    } catch (err) {
      toaster.show({ kind: "problem", title: "The file window didn't open", text: failureText(err, "change") });
    }
  };

  const dropped = async (files: File[]): Promise<void> => {
    const given = await bridge.files.dropped(files).catch(() => [] as PickedFile[]);
    if (open.current?.kind === "by-hand") {
      takeDrop.current?.(given);
      return;
    }
    if (open.current && open.current.kind !== "import") return;
    const theme = given.find((f) => mayBeTheme(f.name));
    if (theme) importFile(theme);
    else
      toaster.show({
        kind: "info",
        title: "That isn't a theme",
        text: given.some((f) => mayBeGame(f.name))
          ? "It is a game. Import it from Game layouts instead."
          : `Themes end in ${THEME_PAGE_EXTENSION} or ${THEME_FILE_EXTENSION}. Pictures and fonts go in a theme's files in the theme editor.`,
      });
  };
  // Any other dialog is about something else, so it takes no files.
  const dropping = useWindowFileDrop(
    !offline && settings !== null && (dialog === null || dialog.kind === "import" || dialog.kind === "by-hand"),
    (files) => void dropped(files),
  );

  /** S-O43: what an export would be, then the dialog. The picture of the page follows when it is drawn. */
  const askExport = async (theme: OwnTheme): Promise<void> => {
    if (asking) return;
    setAsking(theme.id);
    try {
      const check = await bridge.request("overlayThemes.exportCheck", { id: theme.id });
      if (open.current) return;
      const going = (check.looks ?? []).filter((l) => l.why === null);
      drawPicture(
        check.page.fits ? theme.id : null,
        going.map((l) => l.id),
      );
      setDialog({ kind: "export", theme, check });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${theme.name} couldn't be exported`, text: failureText(err, "save") });
    } finally {
      setAsking(null);
    }
  };

  /** Into the exports folder, then S-O44. Resolves to why it couldn't be asked for, or null. */
  const exportTheme = async (theme: OwnTheme, kind: ThemeExportKind, remember: boolean, looks: readonly string[]): Promise<string | null> => {
    try {
      const exported = await bridge.themes.exportFile(theme.id, { kind, remember, looks });
      const now = open.current;
      if ((now?.kind === "export" || now?.kind === "exported") && now.theme.id === theme.id)
        setDialog({ kind: "exported", theme, exported, elsewhere: false, looks });
      // Its dialog was closed meanwhile: the file is there all the same.
      else if (exported.result.saved)
        toaster.show({ kind: "done", title: `${theme.name} is exported`, text: `${exported.fileName} is in ${exported.folder}.` });
      else toaster.show({ kind: "problem", title: `${theme.name} couldn't be exported`, text: `${exported.result.title}. ${exported.result.reason}` });
      return null;
    } catch (err) {
      return failureText(err, "save");
    }
  };

  /** "Save a copy somewhere else…". After an export that failed, S-O44 shows how this one went. */
  const saveElsewhere = async (theme: OwnTheme, kind: ThemeExportKind, after: "saved" | "failed", looks: readonly string[]): Promise<void> => {
    const problem = (text: string): void => void toaster.show({ kind: "problem", title: `${theme.name} couldn't be saved`, text });
    try {
      const exported = await bridge.themes.saveCopy(theme.id, kind, looks);
      if (!exported) return;
      if (after === "failed" && open.current?.kind === "exported") setDialog({ kind: "exported", theme, exported, elsewhere: true, looks });
      else if (exported.result.saved) toaster.show({ kind: "done", title: `Saved a copy to ${exported.folder}` });
      else problem(`${exported.result.title}. ${exported.result.reason}`);
    } catch (err) {
      problem(failureText(err, "save"));
    }
  };

  /** "Save the theme file too": beside the page, and not remembered as the kind to start on. */
  const saveFileToo = async (theme: OwnTheme, page: ThemeExported, looks: readonly string[]): Promise<boolean> => {
    const title = `${theme.name}'s theme file couldn't be saved`;
    try {
      const { result, fileName, folder } = await bridge.themes.exportFile(theme.id, { kind: "file", looks });
      if (result.saved) toaster.show({ kind: "done", title: `${fileName} saved ${folder === page.folder ? "in the same folder" : `in ${folder}`}` });
      else toaster.show({ kind: "problem", title, text: `${result.title}. ${result.reason}` });
      return result.saved;
    } catch (err) {
      toaster.show({ kind: "problem", title, text: failureText(err, "save") });
      return false;
    }
  };

  const openPage = async (file: string | null): Promise<void> => {
    if (!file) return;
    await bridge.themes.openPage(file).catch((err: unknown) => {
      toaster.show({ kind: "problem", title: "The page didn't open", text: failureText(err, "change") });
    });
  };
  const showFile = async (file: string | null): Promise<void> => {
    await bridge.themes.showFile(file ?? undefined).catch((err: unknown) => {
      toaster.show({ kind: "problem", title: "The folder didn't open", text: failureText(err, "change") });
    });
  };

  /** S-O47 "Make the page", then S-O48. */
  const makePage = async (page: ThemePageToMake): Promise<{ title: string; text: string } | null> => {
    const title = "The page wasn't made";
    try {
      const made = await bridge.themes.makePage(page);
      if (!made.result.saved) return { title: made.result.title, text: made.result.reason };
      if (open.current?.kind === "by-hand") setDialog({ kind: "page-made", name: page.name, made });
      else toaster.show({ kind: "done", title: `${page.name} is ready to change`, text: `${made.fileName} is in ${made.folder}.` });
      return null;
    } catch (err) {
      return { title, text: failureText(err, "save") };
    }
  };

  const mine = newestFirst(own);
  const disabled = offline || settings === null;
  return (
    <div className={`ovs-page${dropping ? " ot-dropping" : ""}`}>
      <PageHeader
        title="Overlay themes"
        headingId="overlay-themes-title"
        lead="A theme sets the look of everything ShowSteward draws on your stream. Press Edit to change its colours, its fonts, or any widget's HTML."
        actions={
          <>
            <a className={buttonClass({})} href={previewRoute()}>
              <Icon name="eye" /> Preview with sample events
            </a>
            <button type="button" className="btn" disabled={offline} onClick={() => void pickFile()}>
              <Icon name="download" /> Import a theme…
            </button>
            <button type="button" className="btn primary" disabled={disabled} onClick={() => setDialog({ kind: "new" })}>
              <Icon name="plus" /> New theme
            </button>
          </>
        }
      />
      <Banner
        className="ovs-banner"
        title="A theme applies to alerts, chat, now playing, widgets and name tags"
        text="Each theme also brings a matching alert set. Switching is safe: your layout and settings stay as they are, and so do your own animations."
      />
      {data.problem && <Banner tone="bad" title="ShowSteward could not read your themes" text={data.problem} asWritten />}

      <section className="sec ot-yours" aria-labelledby="ot-yours-title">
        <div className="sec-head">
          <h2 id="ot-yours-title">Your themes</h2>
          <button type="button" className="btn ghost sm" disabled={disabled} onClick={() => setDialog({ kind: "by-hand" })}>
            <Icon name="edit" size="sm" /> Make one by hand…
          </button>
        </div>
        {mine.length > 0 ? (
          <div className="grid g2 ovs-themes">
            {mine.map((theme) => (
              <OwnThemeColumn
                key={theme.id}
                theme={theme}
                looks={looks}
                inUse={settings?.theme === theme.id}
                disabled={disabled}
                onUse={() => void use(theme.id)}
                exporting={asking === theme.id}
                onExport={() => void askExport(theme)}
                onDelete={() => setDialog({ kind: "delete", theme })}
              />
            ))}
          </div>
        ) : (
          data.own !== null && (
            <div className="card empty ot-empty">
              <Icon name="palette" size="xl" />
              <b>No themes of your own yet</b>
              <p>Press Edit on one of the themes below to change every part of it, or start from scratch. Got a theme from a friend? Import it.</p>
              <div className="row">
                <button type="button" className="btn" disabled={offline} onClick={() => void pickFile()}>
                  <Icon name="download" size="sm" /> Import a theme…
                </button>
                <button type="button" className="btn primary" disabled={disabled} onClick={() => setDialog({ kind: "new" })}>
                  <Icon name="plus" size="sm" /> New theme
                </button>
              </div>
            </div>
          )
        )}
      </section>

      <section className="sec" aria-labelledby="ot-built-in-title">
        <div className="sec-head">
          <h2 id="ot-built-in-title">Built-in themes</h2>
          <span className="small muted">Change the accent and font here. Edit changes everything else, in a copy of your own.</span>
        </div>
        <ThemeGames all value={games} onChange={setGames} />
        <div className="grid g2 ovs-themes">
          {themesShown(games).map((id) => (
            <ThemeColumn
              key={id}
              id={id}
              settings={settings}
              disabled={disabled}
              onUse={() => void use(id)}
              onTweak={(change) => void tweak(id, change)}
              onEdit={edit}
            />
          ))}
        </div>
      </section>
      <p className="small dim ovs-foot">
        {spell('Colour and font changes are kept with each theme, so you can switch back without losing them. "Theme default" puts both back.')}
      </p>
      <p className="small dim ot-foot">Built-in themes can&apos;t be changed beyond that, so they are always there to go back to.</p>

      {dialog?.kind === "new" && (
        <NewThemeDialog
          own={own}
          settings={settings}
          onClose={() => setDialog(null)}
          onCreated={(theme) => {
            data.setOwn([theme, ...own]);
            location.hash = themeRoute(theme.id);
          }}
        />
      )}
      {dialog?.kind === "import" && (
        <ImportThemeDialog
          chosen={dialog.chosen}
          own={own}
          inUse={settings?.theme ?? null}
          onChooseAgain={() => void pickFile()}
          onClose={closed("import")}
          onAdded={() => void data.reload()}
        />
      )}
      {dialog?.kind === "export" && (
        <ExportThemeDialog
          name={dialog.theme.name}
          check={dialog.check}
          picture={picture}
          looks={themeLooksShown(dialog.theme, looks)}
          onTicks={(ticked) => dialog.check.page.fits && drawPicture(dialog.theme.id, ticked)}
          onEditLook={(look) => {
            setDialog(null);
            location.hash = themeRoute(dialog.theme.id, typePlace(look.type), "html");
          }}
          onExport={(kind, remember, ticked) => exportTheme(dialog.theme, kind, remember, ticked)}
          onClose={closed("export")}
        />
      )}
      {dialog?.kind === "exported" && (
        <ThemeExportedDialog
          name={dialog.theme.name}
          exported={dialog.exported}
          picture={picture}
          onClose={closed("exported")}
          onTryAgain={async () => {
            const { theme, exported, elsewhere, looks } = dialog;
            if (elsewhere) return saveElsewhere(theme, exported.kind, "failed", looks);
            const failed = await exportTheme(theme, exported.kind, false, looks);
            if (failed) toaster.show({ kind: "problem", title: `${theme.name} couldn't be exported`, text: failed });
          }}
          onSaveElsewhere={() => saveElsewhere(dialog.theme, dialog.exported.kind, dialog.exported.result.saved ? "saved" : "failed", dialog.looks)}
          onShow={() => void showFile(dialog.exported.file)}
          onOpen={() => void openPage(dialog.exported.file)}
          onFileToo={() => saveFileToo(dialog.theme, dialog.exported, dialog.looks)}
        />
      )}
      {dialog?.kind === "by-hand" && (
        <MakePageDialog settings={settings} takeDrop={takeDrop} onMake={makePage} onEditor={() => setDialog({ kind: "new" })} onClose={closed("by-hand")} />
      )}
      {dialog?.kind === "page-made" && (
        <PageMadeDialog
          name={dialog.name}
          made={dialog.made}
          onShow={() => void showFile(dialog.made.file)}
          onOpen={() => void openPage(dialog.made.file)}
          onClose={closed("page-made")}
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteThemeDialog
          theme={dialog.theme}
          inUse={settings?.theme === dialog.theme.id}
          own={own}
          onClose={closed("delete")}
          onExportFirst={() => {
            setDialog(null);
            void askExport(dialog.theme);
          }}
          onDeleted={(next) => {
            setSettings(next);
            data.setOwn(own.filter((t) => t.id !== dialog.theme.id));
          }}
        />
      )}
      {editDialog}
    </div>
  );
}

/** S-O43's picture of a theme's page, drawn while the dialogs are up: undefined until it is there, null when there is none. */
function usePagePicture(): [picture: PagePicture, draw: (theme: string | null, looks?: readonly string[]) => void] {
  const bridge = useBridge();
  const [picture, setPicture] = useState<PagePicture>(null);
  const latest = useRef(0);
  const drawnFor = useRef<string | null>(null);
  useEffect(() => () => void latest.current++, []);
  const draw = useCallback(
    (theme: string | null, looks: readonly string[] = []): void => {
      const mine = ++latest.current;
      // The last one stays while the same theme is drawn with the HTML of one widget more or less.
      if (theme === null || drawnFor.current !== theme) setPicture(theme === null ? null : undefined);
      drawnFor.current = theme;
      if (theme === null) return;
      const got = (drawn: string | null): void => {
        if (mine === latest.current) setPicture(drawn);
      };
      bridge.themes.pagePicture(theme, looks).then(got, () => got(null));
    },
    [bridge],
  );
  return [picture, draw];
}

/** A theme of the streamer's own on S-O42: its card, then Edit, Export… and Delete. */
function OwnThemeColumn({
  theme,
  looks,
  inUse,
  disabled,
  exporting,
  onUse,
  onExport,
  onDelete,
}: {
  theme: OwnTheme;
  looks: readonly LookSummary[];
  inUse: boolean;
  disabled: boolean;
  /** Its picture is being looked at, before S-O43 opens. */
  exporting: boolean;
  onUse: () => void;
  onExport: () => void;
  onDelete: () => void;
}): ReactElement {
  const ids = useId();
  const count = htmlCount(theme);
  return (
    <div className={`card ovs-theme${inUse ? " on" : ""}`}>
      <button
        type="button"
        className="ovs-theme-card"
        aria-pressed={inUse}
        aria-labelledby={`${ids}-name`}
        aria-describedby={`${ids}-line`}
        disabled={disabled}
        onClick={onUse}
      >
        <ThemeCardStage
          look={ownLook(theme)}
          label={`${theme.name}: an alert, two chat lines and now playing${theme.looks ? ", with its own HTML" : ""}`}
          looks={themeLooksShown(theme, looks)}
        />
        <ThemeNameRow ids={ids} name={theme.name} line={ownThemeLine(theme)} html={count} inUse={inUse} />
      </button>
      <div className="row ovs-theme-foot ot-own-actions" role="group" aria-labelledby={`${ids}-name`}>
        <a className={buttonClass({ size: "sm" })} href={themeRoute(theme.id)}>
          <Icon name="edit" size="sm" /> Edit
        </a>
        <Button label="Export…" icon="upload" size="sm" disabled={disabled} busy={exporting} onClick={onExport} />
        <span className="spacer" />
        <button type="button" className="btn ghost sm danger" disabled={disabled} onClick={onDelete}>
          <Icon name="trash" size="sm" /> Delete
        </button>
      </div>
    </div>
  );
}

/** `html`: "1 widget with its own HTML". */
function ThemeNameRow({
  ids,
  name,
  line,
  html = null,
  inUse,
}: {
  ids: string;
  name: string;
  line: string;
  html?: string | null;
  inUse: boolean;
}): ReactElement {
  return (
    <span className="row ovs-theme-row">
      <span className="grow">
        <b className="ovs-theme-name" id={`${ids}-name`}>
          {name}
        </b>
        <span id={`${ids}-line`}>
          <span className="muted small ovs-theme-line">{line}</span>
          {html && <Chip className="ot-html">{html}</Chip>}
        </span>
      </span>
      {inUse ? (
        <Chip tone="accent" icon="check">
          In use
        </Chip>
      ) : (
        <span className={buttonClass({ variant: "primary", size: "sm" })} aria-hidden="true">
          Use this theme
        </span>
      )}
    </span>
  );
}

function ThemeColumn({
  id,
  settings,
  disabled,
  onUse,
  onTweak,
  onEdit,
}: {
  id: OverlayThemeId;
  settings: ReturnType<typeof useThemeData>["settings"];
  disabled: boolean;
  onUse: () => void;
  onTweak: (change: { accent?: string | null; font?: OverlayThemeFont }) => void;
  onEdit: (theme: ThemeToEdit) => void;
}): ReactElement {
  const ids = useId();
  const info = themeInfo(id);
  const inUse = settings?.theme === id;
  const accent = settings ? themeAccent(settings, id) : info.accents[0]!.colour;
  const tweak = settings ? overlayThemeTweak(settings, id) : null;
  const font = tweak?.font ?? "theme";
  const look = builtInLook(settings, id);
  const custom = tweak?.accent ?? null;
  const customOn = custom !== null && !isThemeSwatch(id, custom);
  const colourInput = useRef<HTMLInputElement>(null);
  // The colour while the custom picker moves; saved a moment after it stops, or at once when the page goes.
  const [moving, setMoving] = useState<string | null>(null);
  const saver = useDelayedSave<"accent", string>(CUSTOM_SAVE_DELAY_MS, (_key, colour) => {
    setMoving(null);
    onTweak({ accent: colour });
  });

  const pickCustom = (colour: string): void => {
    setMoving(colour);
    saver.later("accent", colour);
  };

  return (
    <div className={`card ovs-theme${inUse ? " on" : ""}`}>
      <button
        type="button"
        className="ovs-theme-card"
        aria-pressed={inUse}
        aria-labelledby={`${ids}-name`}
        aria-describedby={`${ids}-line`}
        disabled={disabled}
        onClick={onUse}
      >
        <ThemeCardStage look={moving ? { theme: { ...look.theme, accent: moving } } : look} label={`${info.name}: an alert, two chat lines and now playing`} />
        <ThemeNameRow ids={ids} name={info.name} line={info.line} inUse={inUse} />
      </button>
      {/* UX-073: Accent and Font on a line each, their labels in one column, inside the card. */}
      <div className="ovs-theme-foot ovs-tweaks">
        <span className="label" id={`${ids}-accent`}>
          Accent
        </span>
        <span className="row ovs-tweak-line">
          <span className="row ovs-swatches" role="group" aria-labelledby={`${ids}-accent`}>
            {info.accents.map((swatch, i) => {
              const on = i === 0 ? custom === null : custom === swatch.colour;
              return (
                <button
                  key={swatch.colour}
                  type="button"
                  className="ovs-swatch"
                  style={{ background: swatch.colour }}
                  title={i === 0 ? `${swatch.name} (theme default)` : swatch.name}
                  aria-label={`${swatch.name}${i === 0 ? " (theme default)" : ""} for ${info.name}`}
                  aria-pressed={on}
                  disabled={disabled}
                  onClick={() => {
                    saver.drop("accent");
                    setMoving(null);
                    onTweak({ accent: i === 0 ? null : swatch.colour });
                  }}
                />
              );
            })}
          </span>
          <button
            type="button"
            className={buttonClass({ variant: "ghost", size: "sm", className: "ovs-custom" })}
            aria-pressed={customOn}
            disabled={disabled}
            onClick={() => colourInput.current?.click()}
          >
            {customOn && <span className="ovs-swatch ovs-swatch-sm" style={{ background: moving ?? custom }} aria-hidden="true" />}
            Custom…
          </button>
          <input
            ref={colourInput}
            className="ovs-colour-input"
            type="color"
            tabIndex={-1}
            aria-label={spelt`Custom accent colour for ${info.name}`}
            value={moving ?? accent}
            disabled={disabled}
            onChange={(event) => pickCustom(event.currentTarget.value)}
          />
        </span>
        <label className="label" htmlFor={`${ids}-font`}>
          Font
        </label>
        <span className="row ovs-tweak-line ot-copy-row">
          <select
            id={`${ids}-font`}
            className="select ovs-font"
            aria-label={`Font for ${info.name}`}
            value={font}
            disabled={disabled}
            onChange={(event) => onTweak({ font: event.currentTarget.value as OverlayThemeFont })}
          >
            {FONT_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
          <span className="spacer" />
          <Button
            className="ovs-edit"
            label="Edit"
            aria-label={`Edit ${info.name}`}
            icon="edit"
            size="sm"
            disabled={disabled}
            onClick={() => onEdit({ id, name: info.name })}
          />
        </span>
      </div>
    </div>
  );
}
