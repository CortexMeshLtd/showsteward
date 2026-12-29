/**
 * What is in a folder of animations (S-O86): its tiles, what narrows them, and beside them the one that is picked, which plays,
 * with what is known of it and all that can be done with it. In a narrow window that slides over. The Base folder is a page of
 * its own; a theme's is its Animations tab, where the theme's page is round it.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { BASE_FOLDER, type AnimationEntry, type PlayerTheme } from "@showsteward/protocol";
import { Button, Drawer, EmptyState, Icon, MenuButton, PageHeader, useToaster } from "@showsteward/ui";
import { useAlertClock, useClockCommand } from "../alert-looks/time-line.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useEditTheme } from "../overlays/edit-theme.js";
import { AddAnimation } from "./add-animation.js";
import { animationsCrumbs } from "./animation-crumbs.js";
import { AnimationShown } from "./animation-picture.js";
import { animationRoute, folderRoute } from "./animation-routes.js";
import { Filters, Tiles, useNarrow } from "./animation-tiles.js";
import { folderTheme, useAnimations } from "./animations-data.js";
import { filtered, foldersOf, KIND_WORDS, NO_FILTER, seconds, soundWords, usedByWords, type Folder, type FolderFilter } from "./animations-format.js";
import { useAnimationActions, type AnimationActions } from "./own-actions.js";

/** Narrower than this, the details slide over the tiles. */
const BESIDE_PX = 900;

let toShow: Pick<AnimationEntry, "id" | "folder"> | null = null;
/** Opens the folder one is in, with it picked. */
export function showInFolder(entry: Pick<AnimationEntry, "id" | "folder">, how: "go" | "replace" = "go"): void {
  toShow = entry;
  const to = folderRoute(entry.folder);
  if (how === "replace") location.replace(to);
  else location.hash = to;
}
/** The one its folder was opened for, once. */
function takeShown(folder: string): string | null {
  if (toShow?.folder !== folder) return null;
  const { id } = toShow;
  toShow = null;
  return id;
}

/** The Base folder's page. */
export function BaseFolderPage(): ReactElement {
  return (
    <>
      <PageHeader
        crumbs={animationsCrumbs({ label: "Base animations" })}
        title="Base animations"
        lead="Yours to use anywhere, in any theme. They take on the colours of the theme you're using."
      />
      <AnimationFolderView folder={BASE_FOLDER} />
    </>
  );
}

/**
 * `folder`: "base", or a theme's id. The dialogs are the view's own, not the details': those are drawn afresh when the window
 * is made narrow or wide, and a dialog would close with them, and what was typed in it.
 */
export function AnimationFolderView({ folder }: { folder: string }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const data = useAnimations();
  const { entries, settings, own, problem } = data;
  const [filter, setFilter] = useState<FolderFilter>(NO_FILTER);
  const [picked, setPicked] = useState<string | null>(() => takeShown(folder));
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(box, BESIDE_PX);
  const theme = folderTheme(folder, { settings, own });
  const here = entries && foldersOf(entries, own, settings?.theme ?? "").find((f) => f.id === folder);

  const all = here?.animations ?? [];
  const shown = filtered(all, filter);
  // Beside the tiles there is always one; over them only one that was asked for.
  const entry = all.find((a) => a.id === picked) ?? (narrow ? undefined : shown[0]);
  const tileOf = (id: string): HTMLElement | null => box.current?.querySelector<HTMLElement>(`[data-animation="${id}"]`) ?? null;
  const actions = useAnimationActions({ fallbackFocus: ({ id }) => tileOf(id) });
  const [editTheme, themeDialog] = useEditTheme();
  /** The one whose details are on show, for an answer that comes after another was picked. */
  const about = useRef<string | null>(null);
  useEffect(() => {
    about.current = entry?.id ?? null;
    return () => void (about.current = null);
  }, [entry?.id]);

  /** One that a theme has for an alert is HTML of the theme's: it opens there, in a copy when the theme isn't the streamer's own. */
  const editInTheme = async (one: AnimationEntry, { id, name }: Folder): Promise<void> => {
    // The first of the tiles is only shown beside them: in a narrow window it would go before the answer came.
    setPicked(one.id);
    try {
      const { alerts } = await bridge.request("themeAlerts.list", { theme: id });
      const plays = alerts.filter((a) => a.own === one.id);
      const first = plays.find((a) => a.variation === null) ?? plays[0];
      if (about.current !== one.id) return;
      if (first) editTheme({ id, name }, { kind: "alert", alert: first.alert, variation: first.variation }, "html");
      // Nothing in the theme plays it now, such as an amount whose variation was taken out: a copy can be changed all the same.
      else await actions.copyToEdit(one, id);
    } catch (err) {
      toaster.show({ kind: "problem", title: "It didn't open", text: failureText(err, "change") });
    }
  };

  const details = entry && here && (
    <Details key={entry.id} entry={entry} folder={here} theme={theme} titled={!narrow} actions={actions} onEditInTheme={() => void editInTheme(entry, here)} />
  );
  return (
    <div ref={box} className="af-folder-view">
      {folder !== BASE_FOLDER && here && (
        <p className="muted af-lead">
          These belong to <span translate="no">{here.name}</span> and go with it when you export it.
        </p>
      )}
      {!entries ? (
        <p className="muted" role="status">
          {problem ?? "Getting your animations…"}
        </p>
      ) : !here ? (
        <EmptyState icon="folder" title="This folder isn't here any more" text="Its theme may have been deleted." />
      ) : (
        <>
          <Filters filter={filter} onChange={setFilter} groups={folder === BASE_FOLDER}>
            <Button size="sm" variant="primary" icon="plus" label="Add" onClick={() => setAdding(true)} />
          </Filters>
          <div className={narrow ? "af-lib" : "af-lib is-wide"}>
            <Tiles entries={shown} theme={() => theme} chosen={entry?.id ?? null} onPick={(one) => setPicked(one.id)} />
            {details && !narrow && (
              <section className="af-details" aria-label={entry.name}>
                {details}
              </section>
            )}
          </div>
          {/* Over the window's right, so it is in sight however far down the page the tile is. */}
          {details &&
            narrow &&
            createPortal(
              <Drawer title={entry.name} onClose={() => setPicked(null)} fallbackFocus={() => tileOf(entry.id)}>
                {details}
              </Drawer>,
              document.querySelector(".window-body") ?? document.body,
            )}
        </>
      )}
      {adding && <AddAnimation folder={folder} onClose={() => setAdding(false)} />}
      {actions.dialogs}
      {themeDialog}
    </div>
  );
}

function Details({
  entry,
  folder,
  theme,
  titled,
  actions,
  onEditInTheme,
}: {
  entry: AnimationEntry;
  folder: Folder;
  theme: PlayerTheme | null;
  /** Its name isn't over it already. */
  titled: boolean;
  actions: AnimationActions;
  onEditInTheme: () => void;
}): ReactElement {
  const clock = useAlertClock();
  const { playing } = useClockCommand(clock);
  const base = folder.id === BASE_FOLDER;
  const others = actions.folders.filter((f) => f.id !== BASE_FOLDER);
  return (
    <div className="af-about">
      <AnimationShown entry={entry} theme={theme} clock={clock} />
      {titled && (
        <h2 className="truncate" translate="no">
          {entry.name}
        </h2>
      )}
      <dl>
        <dt>Made with</dt>
        <dd>{KIND_WORDS[entry.kind]}</dd>
        <dt>Length</dt>
        <dd className="num">{seconds(entry.durationMs)}</dd>
        <dt>Sound</dt>
        <dd>{soundWords(entry)}</dd>
        <dt>Used by</dt>
        <dd>{usedByWords(entry) || "Nothing yet"}</dd>
      </dl>
      <Button size="sm" variant="primary" icon={playing ? "pause" : "play"} label={playing ? "Pause" : "Play"} onClick={() => clock.toggle()} />
      {!entry.builtIn ? (
        <a className="btn sm" href={animationRoute(entry)}>
          <Icon name={entry.kind === "video" ? "film" : "command"} size="sm" /> {entry.kind === "video" ? "Edit" : "Edit the HTML"}
        </a>
      ) : base ? (
        <Button size="sm" icon="copy" label="Make a copy to edit" busy={actions.busy} onClick={() => void actions.copyToEdit(entry, BASE_FOLDER)} />
      ) : (
        <Button size="sm" icon="command" label="Edit the HTML" onClick={onEditInTheme} />
      )}
      {base ? (
        <MenuButton
          label="Copy to a theme"
          align="left"
          trigger={<Button size="sm" icon="palette" label="Copy to a theme…" busy={actions.busy} />}
          items={() =>
            others.map((f) => ({ label: f.name, title: f.name, ...(f.live ? { hint: "On stream" } : {}), onSelect: () => void actions.copy(entry, f.id) }))
          }
        />
      ) : (
        <Button size="sm" icon="copy" label="Copy to Base" busy={actions.busy} onClick={() => void actions.copy(entry, BASE_FOLDER)} />
      )}
      {entry.builtIn ? (
        <Button size="sm" variant="ghost" label="Use this animation for…" onClick={() => actions.useFor(entry)} />
      ) : (
        <MenuButton
          label={`More for ${entry.name}`}
          align="left"
          trigger={<Button size="sm" variant="ghost" label="Export, rename or delete…" busy={actions.busy} />}
          items={() => actions.menu(entry)}
        />
      )}
    </div>
  );
}
