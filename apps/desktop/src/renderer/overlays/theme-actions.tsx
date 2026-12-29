/**
 * What can be done with a whole theme, on the Themes page and inside the theme (S-O01, S-O91): use it on stream, copy it,
 * export it (S-O43, S-O44) and delete it (S-O11), with their dialogs. "Use on stream" (`overlayTheme.use`) changes the alerts with
 * everything else (decision 92).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  isBuiltInOverlayTheme,
  OWN_THEME_LIMITS,
  type LookSummary,
  type OwnTheme,
  type OwnThemeExportCheck,
  type ThemeExportKind,
} from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ThemeExported } from "../../bridge/themes-api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { themeLooksShown } from "../widget-looks/look-rows.js";
import { themeRoute } from "./look-routes.js";
import { DeleteThemeDialog } from "./own-theme-dialogs.js";
import type { ThemeData } from "./own-themes-data.js";
import { ownCopyName } from "./edit-theme-format.js";
import { NameDialog } from "./name-dialog.js";
import { nameProblem, themeNameOf, themeUsedToast } from "./own-themes-format.js";
import { ExportThemeDialog, ThemeExportedDialog } from "./theme-export-dialogs.js";
import { typePlace } from "./theme-places.js";
import type { PagePicture } from "./theme-share-parts.js";

const NO_LOOKS: readonly LookSummary[] = [];

/** Puts a theme on stream, shown as chosen at once and put back when it can't be. */
export function useUseTheme({ settings, setSettings, own }: Pick<ThemeData, "settings" | "setSettings" | "own">): (theme: string) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (theme) => {
    if (!settings || settings.theme === theme) return;
    const before = settings;
    setSettings({ ...settings, theme });
    try {
      const result = await bridge.request("overlayTheme.use", { theme });
      setSettings(result.settings);
      toaster.show({ kind: "done", ...themeUsedToast(themeNameOf(theme, own ?? []) ?? "Your theme", result.alerts.changed) });
    } catch (err) {
      setSettings(before);
      toaster.show({ kind: "problem", title: "The theme did not change", text: failureText(err, "change") });
    }
  };
}

type OpenDialog =
  | { kind: "export"; theme: OwnTheme; check: OwnThemeExportCheck }
  /** `elsewhere`: it was for a place the streamer chose, so "Try again" asks where again. */
  | { kind: "exported"; theme: OwnTheme; exported: ThemeExported; elsewhere: boolean; looks: readonly string[] }
  | { kind: "copy"; id: string; name: string }
  | { kind: "delete"; theme: OwnTheme };

export interface ThemeActions {
  /** Export… */
  readonly exportTheme: (theme: OwnTheme) => void;
  /** The theme whose export is being got ready. */
  readonly exporting: string | null;
  /** Make a copy…, of a built-in theme or one of the streamer's own. It opens when it is made. */
  readonly copyTheme: (theme: { readonly id: string; readonly name: string }) => void;
  readonly deleteTheme: (theme: OwnTheme) => void;
  /** One of its dialogs is open. */
  readonly asking: boolean;
  readonly dialog: ReactNode;
}

/** `onDeleted`: once it has gone, with the theme's own page still open or not. */
export function useThemeActions(data: ThemeData, onDeleted?: () => void): ThemeActions {
  const bridge = useBridge();
  const toaster = useToaster();
  const own = data.own ?? [];
  const inUse = data.settings?.theme ?? null;
  const looks = useTopic("widgetLooks.state")?.looks ?? NO_LOOKS;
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
  const [asking, setAsking] = useState<string | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);

  /** S-O43: what an export would be, then the dialog. The picture of the page follows when it is drawn. */
  const askExport = async (theme: OwnTheme): Promise<void> => {
    if (asking) return;
    setAsking(theme.id);
    try {
      const check = await bridge.request("overlayThemes.exportCheck", { id: theme.id });
      if (open.current || !here.current) return;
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
  const [showFile, openPage] = useThemeFiles();

  return {
    exportTheme: (theme) => void askExport(theme),
    exporting: asking,
    copyTheme: ({ id, name }) => setDialog({ kind: "copy", id, name }),
    deleteTheme: (theme) => setDialog({ kind: "delete", theme }),
    asking: dialog !== null,
    dialog: (
      <>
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
        {dialog?.kind === "copy" && (
          <NameDialog
            title={`Copy ${dialog.name}`}
            text="With everything in it: its look, its HTML and what its alerts play. Your stream doesn't change until you use it."
            label="Name"
            start={ownCopyName(dialog.name, own)}
            confirm="Make the copy"
            sameIsNew
            maxLength={OWN_THEME_LIMITS.name}
            placeholder={ownCopyName(dialog.name, own)}
            problemOf={(name) => nameProblem(name, own)}
            onSave={async (name) => {
              const { id } = dialog;
              const made = await bridge.request("overlayThemes.create", {
                name,
                from: isBuiltInOverlayTheme(id) ? { kind: "built-in", id } : { kind: "own", id },
              });
              toaster.show({ kind: "done", title: `${made.name} created` });
              data.setOwn([made, ...own.filter((t) => t.id !== made.id)]);
              if (here.current) location.hash = themeRoute(made.id);
            }}
            onClose={closed("copy")}
            fallbackFocus={() => document.querySelector<HTMLElement>("#content h1")}
          />
        )}
        {dialog?.kind === "delete" && (
          <DeleteThemeDialog
            theme={dialog.theme}
            inUse={inUse === dialog.theme.id}
            own={own}
            onClose={closed("delete")}
            onExportFirst={() => {
              setDialog(null);
              void askExport(dialog.theme);
            }}
            onDeleted={(next) => {
              onDeleted?.();
              data.setSettings(next);
              data.setOwn(own.filter((t) => t.id !== dialog.theme.id));
            }}
          />
        )}
      </>
    ),
  };
}

/** Shows a file that was saved in its folder, or opens a page that was made. */
export function useThemeFiles(): [show: (file: string | null) => Promise<void>, open: (file: string | null) => Promise<void>] {
  const bridge = useBridge();
  const toaster = useToaster();
  return [
    async (file) => {
      await bridge.themes.showFile(file ?? undefined).catch((err: unknown) => {
        toaster.show({ kind: "problem", title: "The folder didn't open", text: failureText(err, "change") });
      });
    },
    async (file) => {
      if (!file) return;
      await bridge.themes.openPage(file).catch((err: unknown) => {
        toaster.show({ kind: "problem", title: "The page didn't open", text: failureText(err, "change") });
      });
    },
  ];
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
