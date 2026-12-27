/**
 * S-O76: "Edit" on any theme, on its card and wherever a page leads to its theme (S-O77). One of the streamer's own opens in
 * the theme editor. A built-in one can't be changed, so a copy is made first, asked for here: nothing on stream changes until
 * that copy is saved.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { OVERLAY_THEMES, type OverlayThemeId } from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, Switch, useToaster } from "@showsteward/ui";
import { openInStudio } from "../alerts/edit-in-studio.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { themeRoute, type EditorAt, type EditorTab } from "./look-routes.js";
import { ownCopyName } from "./edit-theme-format.js";
import { useThemeData } from "./own-themes-data.js";
import { nameProblem } from "./own-themes-format.js";

export interface ThemeToEdit {
  readonly id: string;
  readonly name: string;
}
interface Asked {
  readonly id: OverlayThemeId;
  readonly name: string;
  readonly at: EditorAt | null;
  readonly tab: EditorTab | null;
}

const builtIn = (id: string): OverlayThemeId | null => OVERLAY_THEMES.find((t) => t.id === id)?.id ?? null;

/** `edit`: opens the theme editor, in this window or from the dashboard in the Studio's. */
export function useEditTheme(): [edit: (theme: ThemeToEdit, at?: EditorAt | null, tab?: EditorTab | null) => void, dialog: ReactNode] {
  const bridge = useBridge();
  const toaster = useToaster();
  const [asked, setAsked] = useState<Asked | null>(null);
  const open = useCallback(
    (theme: string, at: EditorAt | null, tab: EditorTab | null): void => {
      openInStudio(bridge, themeRoute(theme, at, tab)).catch((err: unknown) => {
        toaster.show({ kind: "problem", title: "The theme editor didn't open", text: failureText(err, "change") });
      });
    },
    [bridge, toaster],
  );
  const edit = useCallback(
    (theme: ThemeToEdit, at: EditorAt | null = null, tab: EditorTab | null = null): void => {
      const id = builtIn(theme.id);
      if (id) setAsked({ id, name: theme.name, at, tab });
      else open(theme.id, at, tab);
    },
    [open],
  );
  const dialog = asked && (
    <EditBuiltInDialog
      key={asked.id}
      theme={asked}
      onClose={() => setAsked(null)}
      onMade={(id) => {
        setAsked(null);
        open(id, asked.at, asked.tab);
      }}
    />
  );
  return [edit, dialog];
}

/** "Edit Marquee": what its copy is called, and whether it takes Marquee's place once it is saved. */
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
      else toaster.show({ kind: "done", title: `${made.name} created`, text: "It is under Your themes in Overlay themes." });
    } catch (err) {
      setFailed(failureText(err, "save"));
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} className="dialog ot-edit" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose}>
      <h2 id={`${ids}-title`}>Edit {theme.name}</h2>
      <p id={`${ids}-body`}>
        {theme.name} is built in, so you&apos;ll be editing a copy of it. {theme.name} itself stays as it is.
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
          <span>Use it on my overlay when I save</span>
        </label>
      )}
      {failed && <Banner tone="bad" title="The copy wasn't made" text={failed} asWritten />}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label="Start editing" variant="primary" busy={busy} disabled={wrong !== null} onClick={() => void start()} />
      </div>
    </Dialog>
  );
}
