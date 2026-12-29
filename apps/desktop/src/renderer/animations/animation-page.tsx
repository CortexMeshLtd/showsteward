/**
 * The page of one animation of the streamer's own: its HTML editor (S-O87), its video's page (S-O88), its earlier versions and its
 * export. One that comes with ShowSteward has no page: its folder opens with it picked, where a copy is one press away.
 */
import { useCallback, useEffect, useState, type ReactElement, type ReactNode } from "react";
import { BASE_FOLDER, type AnimationEntry } from "@showsteward/protocol";
import { Button, EmptyState, MenuButton, PageHeader } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { AssetImporter } from "../assets/asset-importer.js";
import { AssetsScreen } from "../assets/assets-view.js";
import { animationsCrumbs, folderCrumbs } from "./animation-crumbs.js";
import { animationPageOf, animationRoute, BASE_ROUTE, type AnimationSub } from "./animation-routes.js";
import { folderTheme, useAnimations } from "./animations-data.js";
import { BaseFolderPage, showInFolder } from "./folder-view.js";
import { AnimationFoldersPage } from "./folders-view.js";
import { HtmlEditorPage, type OpenedHtml } from "./html-editor.js";
import { AnimationVersionsPage } from "./animation-versions.js";
import { goToFolder, useAnimationActions } from "./own-actions.js";
import { PackageExportScreen } from "./package-export.js";
import { PackageImportScreen } from "./package-import.js";
import { VideoPage, type OpenedVideo } from "./video-page.js";

/** Every page of this part of the Studio; null for an address that is another part's. */
export function AnimationPages({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement | null {
  const at = animationPageOf(hash);
  switch (at?.page) {
    case undefined:
      return null;
    case "folders":
      return <AnimationFoldersPage />;
    case "folder":
      return <BaseFolderPage />;
    case "files":
      return <AssetsScreen connection={connection} />;
    case "files-add":
      return <AssetImporter connection={connection} />;
    case "import":
      return <PackageImportScreen given={at.given} connection={connection} />;
    case "animation":
      return <AnimationPage key={at.id} folder={at.folder} id={at.id} sub={at.sub} connection={connection} />;
  }
}

function AnimationPage({
  folder,
  id,
  sub,
  connection,
}: {
  folder: string;
  id: string;
  sub: AnimationSub | null;
  connection: ConnectionState | null;
}): ReactElement {
  const { entries, problem } = useAnimations();
  const entry = entries?.find((e) => e.id === id);
  // Asked for by its id alone, or moved to another folder meanwhile.
  const elsewhere = entry && !entry.builtIn && entry.folder !== folder ? animationRoute(entry, sub) : null;
  useEffect(() => {
    if (elsewhere) location.replace(elsewhere);
  }, [elsewhere]);
  const comesWith = entry?.builtIn ? entry : null;
  useEffect(() => {
    if (comesWith) showInFolder(comesWith, "replace");
  }, [comesWith]);

  if (!entries || elsewhere || comesWith)
    return (
      <p className="muted" role="status">
        {problem ?? "Opening it…"}
      </p>
    );
  if (!entry)
    return (
      <>
        <PageHeader crumbs={animationsCrumbs({ label: "Animation" })} title="Animation" />
        <EmptyState
          icon="film"
          title="This animation isn't here any more"
          text="It may have been deleted, here or in another window."
          action={
            <a className="btn" href={BASE_ROUTE}>
              See the others
            </a>
          }
        />
      </>
    );
  return sub === "export" ? <PackageExportScreen entry={entry} connection={connection} /> : <Opened entry={entry} versions={sub === "versions"} />;
}

function Opened({ entry, versions }: { entry: AnimationEntry; versions: boolean }): ReactElement {
  const bridge = useBridge();
  const data = useAnimations();
  const [opened, setOpened] = useState<{ readonly n: number; readonly is: OpenedHtml | OpenedVideo } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const actions = useAnimationActions({ onGone: goToFolder });
  const { id } = entry;
  const read = useCallback(async (): Promise<void> => {
    try {
      const [now, { draft }] = await Promise.all([bridge.request("animations.open", { id }), bridge.request("animationHistory.get", { id })]);
      if (!now) return setFailed("It isn't in your library any more.");
      const { document, updatedAt } = now;
      setFailed(null);
      setOpened((was) => ({ n: (was?.n ?? 0) + 1, is: document.kind === "video" ? { document, updatedAt } : { document, updatedAt, draft } }));
    } catch (err) {
      setFailed(failureText(err, "change"));
    }
  }, [bridge, id]);
  // Read again on the way back from its versions, which may have put one back.
  useEffect(() => {
    if (!versions) void read();
    else setOpened(null);
  }, [read, versions]);

  const theme = folderTheme(entry.folder, data);
  const folderName = entry.folder === BASE_FOLDER ? undefined : actions.folders.find((f) => f.id === entry.folder)?.name;
  const here = { label: entry.name, asWritten: true };
  const menu: ReactNode = (
    <>
      <MenuButton
        label={`More for ${entry.name}`}
        trigger={<Button size="sm" variant="ghost" icon="more" iconOnly label={`More for ${entry.name}`} asWritten />}
        items={() => actions.menu(entry)}
      />
      {actions.dialogs}
    </>
  );
  if (versions)
    return (
      <AnimationVersionsPage
        entry={entry}
        theme={theme}
        crumbs={folderCrumbs(entry.folder, folderName, { ...here, href: animationRoute(entry) }, { label: "Earlier versions" })}
      />
    );
  const crumbs = folderCrumbs(entry.folder, folderName, here);
  if (!opened)
    return (
      <>
        <PageHeader crumbs={crumbs} title={<span translate="no">{entry.name}</span>} />
        <p className="muted" role="status">
          {failed ?? "Opening it…"}
        </p>
      </>
    );
  const { n, is } = opened;
  return is.document.kind === "video" ? (
    <VideoPage key={n} entry={entry} opened={is as OpenedVideo} theme={theme} crumbs={crumbs} menu={menu} />
  ) : (
    <HtmlEditorPage key={n} entry={entry} opened={is as OpenedHtml} theme={theme} crumbs={crumbs} menu={menu} onNewer={() => void read()} />
  );
}
