/**
 * Themes, Animations (S-O85): every folder of animations. The Base folder, which is everybody's, is large; then a folder for each
 * theme, the one on stream first. Searching looks in all of them at once.
 */
import { useState, type ComponentProps, type ReactElement } from "react";
import { BASE_FOLDER, type AnimationEntry } from "@showsteward/protocol";
import { Button, Chip, PageHeader } from "@showsteward/ui";
import { AddAnimation } from "./add-animation.js";
import { AnimationPicture } from "./animation-picture.js";
import { folderRoute } from "./animation-routes.js";
import { SearchBox, Tiles } from "./animation-tiles.js";
import { folderTheme, useAnimations } from "./animations-data.js";
import { countWords, filtered, folderPictures, foldersOf, NO_FILTER, type Folder } from "./animations-format.js";
import { showInFolder } from "./folder-view.js";
import { ThemesTabs } from "./themes-tabs.js";

export function AnimationFoldersPage(): ReactElement {
  const data = useAnimations();
  const { entries, settings, own, problem } = data;
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const folders = entries ? foldersOf(entries, own, settings?.theme ?? "") : [];
  const found = entries && search.trim() ? filtered(entries, { ...NO_FILTER, search }) : null;
  return (
    <div className="af-folders-page">
      <PageHeader
        title="Themes"
        lead="Base animations and each theme's own. Yours to use anywhere, in any theme."
        actions={
          <>
            <SearchBox label="Search every folder" placeholder="Search every folder" value={search} onChange={setSearch} />
            <Button variant="primary" icon="plus" label="Add animation" onClick={() => setAdding(true)} />
          </>
        }
      />
      <ThemesTabs at="animations" />
      {!entries ? (
        <p className="muted" role="status">
          {problem ?? "Getting your animations…"}
        </p>
      ) : found ? (
        <FoundTiles found={found} folders={folders} themeOf={(entry) => folderTheme(entry.folder, data)} />
      ) : (
        <ul className="af-folders">
          {folders.map((folder) => (
            <li key={folder.id} className={folder.id === BASE_FOLDER ? "is-big" : undefined}>
              <FolderCard folder={folder} theme={folderTheme(folder.id, data)} />
            </li>
          ))}
        </ul>
      )}
      {adding && <AddAnimation folder={BASE_FOLDER} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** What a search of every folder found, each with its folder under it. One that is pressed is shown in its folder. */
export function FoundTiles({
  found,
  folders,
  themeOf,
}: {
  found: AnimationEntry[];
  folders: readonly Folder[];
  themeOf: (entry: AnimationEntry) => ReturnType<typeof folderTheme>;
}): ReactElement<ComponentProps<typeof Tiles>> {
  return (
    <Tiles
      entries={found}
      theme={themeOf}
      folderOf={(entry) => folders.find((f) => f.id === entry.folder)?.name ?? "Another folder"}
      onPick={(entry) => showInFolder(entry)}
    />
  );
}

function FolderCard({ folder, theme }: { folder: Folder; theme: ReturnType<typeof folderTheme> }): ReactElement {
  const pictures = folderPictures(folder);
  const many = folder.id === BASE_FOLDER;
  return (
    <a className="af-folder" href={folderRoute(folder.id)}>
      <span className="af-folder-tab" aria-hidden="true" />
      <span className={many ? "af-folder-pic is-six" : "af-folder-pic"}>
        {pictures.map((entry) => (
          <AnimationPicture key={entry.id} entry={entry} theme={theme} small={many} />
        ))}
      </span>
      <b className="truncate" {...(many ? {} : { translate: "no" })}>
        {folder.name}
      </b>
      <small>{countWords(folder.animations.length)}</small>
      {folder.live && <Chip className="af-live">On stream</Chip>}
    </a>
  );
}
