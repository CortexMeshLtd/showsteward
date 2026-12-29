/**
 * S-O76: changing what only a theme of the streamer's own can hold, in the theme itself (S-O91) and wherever a page leads to
 * its theme (S-O77). One of their own opens where it is changed. A built-in one can't hold it, so a copy is made first, asked
 * for here, and the change that was asked for is made in the copy.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { OVERLAY_THEMES, type LookPlace, type OverlayThemeId } from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, Switch, useToaster } from "@showsteward/ui";
import { openInStudio } from "../alerts/edit-in-studio.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { themeRoute, themeTabRoute, type EditorTab } from "./look-routes.js";
import { ownCopyName } from "./edit-theme-format.js";
import { useThemeData } from "./own-themes-data.js";
import { nameProblem, type ThemeDraft } from "./own-themes-format.js";

export interface ThemeToEdit {
  readonly id: string;
  readonly name: string;
}
/** Where to go in it: a place in its Look, or its Pictures and fonts. */
type Where = { readonly at: LookPlace | null; readonly tab: EditorTab | null } | "files";
interface Asked {
  readonly id: OverlayThemeId;
  readonly name: string;
  readonly where: Where;
  readonly change: CarriedChange | null;
}

/** A change that was made to a built-in theme, for the copy to have. */
export interface CarriedChange {
  readonly label: string;
  readonly next: (draft: ThemeDraft) => ThemeDraft;
}
let carried: { readonly theme: string; readonly change: CarriedChange } | null = null;
/** The change this copy was made for, once. */
export function takeCarried(theme: string): CarriedChange | null {
  if (carried?.theme !== theme) return null;
  const { change } = carried;
  carried = null;
  return change;
}

const routeOf = (theme: string, where: Where): string => (where === "files" ? themeTabRoute(theme, "files") : themeRoute(theme, where.at, where.tab));

const builtIn = (id: string): OverlayThemeId | null => OVERLAY_THEMES.find((t) => t.id === id)?.id ?? null;

/**
 * `edit`: opens a theme where it is changed, in this window or from the dashboard in the Studio's. Every theme has a Look; only
 * one of the streamer's own has HTML to change.
 */
export function useEditTheme(): [edit: (theme: ThemeToEdit, at?: LookPlace | null, tab?: EditorTab | null) => void, dialog: ReactNode] {
  const [open, dialog, go] = useOwnCopy();
  const edit = useCallback(
    (theme: ThemeToEdit, at: LookPlace | null = null, tab: EditorTab | null = null): void =>
      tab === null ? go(theme.id, { at, tab }) : open(theme, { at, tab }),
    [open, go],
  );
  return [edit, dialog];
}

/** The same, for the theme's own page: a change that a built-in theme can't hold goes with the copy. */
export function useOwnCopy(): [
  open: (theme: ThemeToEdit, where: Where, change?: CarriedChange) => void,
  dialog: ReactNode,
  /** Without a copy. */
  go: (theme: string, where: Where) => void,
] {
  const bridge = useBridge();
  const toaster = useToaster();
  const [asked, setAsked] = useState<Asked | null>(null);
  const go = useCallback(
    (theme: string, where: Where): void => {
      openInStudio(bridge, routeOf(theme, where)).catch((err: unknown) => {
        toaster.show({ kind: "problem", title: "The theme didn't open", text: failureText(err, "change") });
      });
    },
    [bridge, toaster],
  );
  const open = useCallback(
    (theme: ThemeToEdit, where: Where, change?: CarriedChange): void => {
      const id = builtIn(theme.id);
      if (id) setAsked({ id, name: theme.name, where, change: change ?? null });
      else go(theme.id, where);
    },
    [go],
  );
  const dialog = asked && (
    <EditBuiltInDialog
      key={asked.id}
      theme={asked}
      onClose={() => setAsked(null)}
      onMade={(id) => {
        setAsked(null);
        carried = asked.change && { theme: id, change: asked.change };
        go(id, asked.where);
      }}
    />
  );
  return [open, dialog, go];
}

/** "Edit Marquee": what its copy is called, and whether it takes Marquee's place on stream with its first change. */
function EditBuiltInDialog({ theme, onClose, onMade }: { theme: Asked; onClose: () => void; onMade: (id: string) => void }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const { settings, own, problem: unread } = useThemeData("connected");
  const [typed, setTyped] = useState<string | null>(null);
  const [use, setUse] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  // The names there are have to be known first, or it could offer one that is taken.
  const cant = unread !== null && !(settings && own);
  const closing = useRef(onClose);
  closing.current = onClose;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  useEffect(() => {
    if (!cant) return;
    toaster.show({ kind: "problem", title: `${theme.name} can't be edited just now`, text: unread });
    closing.current();
  }, [cant, unread, theme.name, toaster]);
  if (!settings || !own) return null;

  const name = typed ?? ownCopyName(theme.name, own);
  const wrong = nameProblem(name, own);
  const inUse = settings.theme === theme.id;
  const start = async (): Promise<void> => {
    if (wrong || busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const made = await bridge.request("overlayThemes.create", {
        name: name.trim(),
        from: { kind: "built-in", id: theme.id },
        ...(inUse && use ? { useOnSave: true } : {}),
      });
      // Closed meanwhile: it is made all the same, and nobody is taken away from what they are doing.
      if (here.current) onMade(made.id);
      else toaster.show({ kind: "done", title: `${made.name} created`, text: "It is under Your themes in Themes." });
    } catch (err) {
      setFailed(failureText(err, "save"));
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} className="dialog ot-edit" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose}>
      <h2 id={`${ids}-title`}>Make {theme.name} your own</h2>
      <p id={`${ids}-body`}>
        {theme.name} comes with ShowSteward, so your change goes in a copy of it. {theme.name} itself stays as it is.
      </p>
      <div className="field">
        <label htmlFor={`${ids}-name`}>Name</label>
        <input
          id={`${ids}-name`}
          className="input ot-name"
          value={name}
          ref={autofocus}
          maxLength={60}
          aria-invalid={wrong !== null}
          aria-describedby={wrong ? `${ids}-problem` : undefined}
          onChange={(e) => setTyped(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void start();
          }}
        />
        {wrong && (
          <span className="error" id={`${ids}-problem`}>
            {wrong}
          </span>
        )}
      </div>
      {inUse && (
        <label className="row ot-edit-use">
          <Switch on={use} onChange={setUse} />
          <span>Put it on my stream with the change</span>
        </label>
      )}
      {failed && <Banner tone="bad" title="The copy wasn't made" text={failed} asWritten />}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label="Make the copy" variant="primary" busy={busy} disabled={wrong !== null} onClick={() => void start()} />
      </div>
    </Dialog>
  );
}
