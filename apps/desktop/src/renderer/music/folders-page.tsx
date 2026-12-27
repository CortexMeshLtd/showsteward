/** S-M02: the watched folders as a tree, and what is in the one that is open. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { MUSIC_LABEL_WORDS, type AppContract, type MethodResult, type MusicLabel, type MusicSource } from "@showsteward/protocol";
import { Button, EmptyState, Icon, Progress, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { MenuButton, type MenuItem } from "../commands/commands-ui.js";
import { useMusicActions } from "./actions.js";
import { useAddFolder } from "./add-folder.js";
import { useLabelling } from "./labelling.js";
import { goneAsNull, useAnswer, useKept } from "./library.js";
import { countWords, folderHref, folderName, fullPath, numberWords, pathSteps, sameTrack, sourceWords, trackKey } from "./music-format.js";
import { PageHead, Trouble, useTrackSort, Waiting } from "./page-parts.js";
import { RemoveFolderButton, useRemoveFolder } from "./remove-folder.js";
import { ARTIST_COLUMN, cutTitle, LabelChip, LabelChoice, TITLE_COLUMN, TrackRow, TrackTable, useNowPlaying, type TrackColumns } from "./shared.js";
import { useAboutLabels } from "./setup/about-labels.js";
import { PathText } from "../shell/path-text.js";
import { useMusicTopic } from "./topics.js";
import { sortedRows } from "./track-list.js";
import { Windowed } from "./windowed.js";

type FolderAnswer = MethodResult<AppContract, "musicLibrary.folder">;

/** Folders drawn at once inside one folder of the tree; the rest after "Show all". */
const TREE_PART = 200;

export function FoldersPage({ source, path }: { source: string; path: string }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt } = useMusicActions();
  const all = useMusicTopic("music.sources")?.sources;
  const [addFolder, dialog] = useAddFolder();
  const [kept, keep] = useKept("folders:at", { source: "", path: "" });
  const folders = useMemo(() => all?.filter((s) => s.provider === "local") ?? [], [all]);

  // The one in the address, the one that was open last, or the first.
  const wanted = source ? { source, path } : kept;
  const found = folders.find((s) => s.id === wanted.source);
  const open = found ? wanted : { source: folders[0]?.id ?? "", path: "" };
  useEffect(() => {
    if (source) keep({ source, path });
  }, [source, path, keep]);

  // In a narrow window the folder is under the tree: it is brought into view once one is chosen.
  const contents = useRef<HTMLDivElement>(null);
  const before = useRef(nodeId(source ?? "", path));
  useEffect(() => {
    const at = nodeId(source ?? "", path);
    const was = before.current;
    before.current = at;
    const box = contents.current;
    if (was === at || !box?.previousElementSibling) return;
    if (box.getBoundingClientRect().top > box.previousElementSibling.getBoundingClientRect().top + 8) box.scrollIntoView({ block: "start" });
  }, [source, path]);

  const scan = (): void =>
    void attempt("The scan did not start", async () => {
      await bridge.request("musicLibrary.scan", {});
      toaster.show({ kind: "done", title: "Checking all folders for changes" });
    });

  const total = folders.reduce((n, s) => n + s.tracks, 0);
  return (
    <>
      <PageHead
        crumb="Folders"
        title="Folders"
        text="ShowSteward watches these folders and adds new music as it appears. It never changes or moves your files."
      >
        <Button label="Scan now" icon="refresh" disabled={folders.length === 0} onClick={scan} />
        <Button label="Add a folder" icon="plus" variant="primary" onClick={addFolder} />
      </PageHead>
      {!all ? (
        <Waiting />
      ) : folders.length === 0 ? (
        <EmptyState icon="folder" title="No folders yet" text="MP3, FLAC, WAV, Ogg, Opus and M4A files. New files are picked up as you add them." />
      ) : (
        <div className="mus-split">
          <div className="panel">
            <div className="panel-head">
              <h2>Watched folders</h2>
              <span className="spacer" />
              <span className="small muted">{`${countWords(total, "track")} in ${countWords(folders.length, "folder")}`}</span>
            </div>
            <Tree sources={folders} at={open} />
            {folders.some((s) => s.network) && (
              <div className="panel-body small muted mus-panel-foot">
                <Icon name="wifi" size="sm" /> Network folders can't tell ShowSteward when something changes, so they are checked when the app starts and every
                30 minutes. Use "Scan now" if you've just added music.
              </div>
            )}
          </div>
          <div ref={contents}>
            <Contents key={open.source} at={open} />
          </div>
        </div>
      )}
      {dialog}
    </>
  );
}

// ---------- the tree ----------

const nodeId = (source: string, path: string): string => `${source}\n${path}`;

function Tree({ sources, at }: { sources: readonly MusicSource[]; at: { source: string; path: string } }): ReactElement {
  const [opened, setOpened] = useKept<ReadonlySet<string>>("folders:open", new Set());
  const now = useMinutes();
  const [about, aboutDialog] = useAboutLabels();
  const [removeFolder, removeDialog] = useRemoveFolder();
  const remove = async (source: MusicSource): Promise<void> => {
    if ((await removeFolder(source)) && at.source === source.id) location.hash = "#music/folders";
  };
  // The folder shown on the right is always in sight: the ones it is in are open.
  const current = nodeId(at.source, at.path);
  const [shown, setShown] = useState("");
  useEffect(() => {
    if (shown === current) return;
    setShown(current);
    const next = new Set(opened);
    next.add(nodeId(at.source, ""));
    for (const step of pathSteps(at.path).slice(0, -1)) next.add(nodeId(at.source, step));
    setOpened(next);
  }, [shown, current, at.source, at.path, opened, setOpened]);

  const toggle = (id: string, on?: boolean): void => {
    const next = new Set(opened);
    if (on ?? !next.has(id)) next.add(id);
    else next.delete(id);
    setOpened(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const row = event.target as HTMLElement;
    // Keys pressed in a row's label menu are the menu's.
    if (row.getAttribute("role") !== "treeitem" || event.altKey || event.ctrlKey || event.metaKey) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=treeitem]")];
    const i = rows.indexOf(row);
    const level = Number(row.getAttribute("aria-level"));
    const isOpen = row.getAttribute("aria-expanded") === "true";
    let to: HTMLElement | undefined;
    switch (event.key) {
      case "ArrowDown":
        to = rows[i + 1];
        break;
      case "ArrowUp":
        to = rows[i - 1];
        break;
      case "Home":
        to = rows[0];
        break;
      case "End":
        to = rows.at(-1);
        break;
      case "ArrowRight":
        if (!isOpen) toggle(row.dataset.node!, true);
        else if (Number(rows[i + 1]?.getAttribute("aria-level")) > level) to = rows[i + 1];
        break;
      case "ArrowLeft":
        if (isOpen) toggle(row.dataset.node!, false);
        else to = rows.slice(0, i).findLast((r) => Number(r.getAttribute("aria-level")) < level);
        break;
      case "Enter":
      case " ":
        row.click();
        break;
      default:
        return;
    }
    event.preventDefault();
    to?.focus();
  };

  return (
    <>
      <div className="list mus-tree" role="tree" aria-label="Watched folders" onKeyDown={onKeyDown}>
        {sources.map((s) => (
          <SourceNode key={s.id} source={s} at={at} opened={opened} toggle={toggle} about={about} now={now} onRemove={() => void remove(s)} />
        ))}
      </div>
      {aboutDialog}
      {removeDialog}
    </>
  );
}

/** The time, for "checked 2 minutes ago". */
function useMinutes(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

interface TreeProps {
  at: { source: string; path: string };
  opened: ReadonlySet<string>;
  toggle: (id: string, on?: boolean) => void;
  /** "What the labels mean" (S-M16). */
  about: () => void;
}

/** What a row of the tree does: a click shows the folder, and the arrow before it opens it here. */
function rowProps({ id, href, level, here, open }: { id: string; href: string; level: number; here: boolean; open: boolean }): Record<string, unknown> {
  return {
    role: "treeitem",
    "aria-level": level,
    "aria-expanded": open,
    "aria-selected": here,
    tabIndex: here ? 0 : -1,
    "data-node": id,
    className: here ? "item hover on" : "item hover",
    style: { "--d": level - 1 },
    onClick: (event: { target: EventTarget }) => {
      if (!(event.target as Element).closest("button, input, .pop")) location.hash = href;
    },
  };
}

const Arrow = ({ open, onToggle }: { open: boolean; onToggle: () => void }): ReactElement => (
  // The keyboard has Left and Right on the row itself.
  <button type="button" className="mus-arrow" tabIndex={-1} aria-hidden="true" onClick={onToggle}>
    <Icon name={open ? "down" : "right"} size="sm" />
  </button>
);

const STATUS_DOT = { ready: "dot good", scanning: "dot info", unreachable: "dot warn" } as const;

function SourceNode({ source, now, onRemove, ...tree }: TreeProps & { source: MusicSource; now: number; onRemove: () => void }): ReactElement {
  const { relabel, note } = useLabelling();
  const id = nodeId(source.id, "");
  const open = tree.opened.has(id);
  const here = tree.at.source === source.id && tree.at.path === "";
  const { status } = source;
  return (
    <>
      <div {...rowProps({ id, href: folderHref(source.id), level: 1, here, open })} aria-label={`${source.name}. ${sourceWords(source, now)}`}>
        <Arrow open={open} onToggle={() => tree.toggle(id)} />
        <Icon name="folder" />
        <div className="grow mus-root-words">
          {/* Its own name, then where it is, cut at the start: one row high whatever the path (UX-026). */}
          <PathText path={source.name} className="t" />
          {status.state !== "ready" && (
            <div className="s">
              <span className={STATUS_DOT[status.state]} /> {sourceWords(source, now)}
            </div>
          )}
          {status.state === "scanning" && status.total !== null && (
            <Progress value={status.total === 0 ? 1 : status.done / status.total} label={`Scanning ${folderName(source.name)}`} />
          )}
          {source.held && <UseFolderButton source={source} />}
        </div>
        {status.state === "ready" && (
          <span className="small muted mus-tree-count" title={sourceWords(source, now)}>
            {countWords(source.tracks, "track")}
          </span>
        )}
        <LabelChoice
          id={`label-${source.id}`}
          name={folderName(source.name)}
          label={source.label}
          onLabel={(label) => relabel(source, "", label)}
          note={note(source)}
          onAbout={tree.about}
        />
        <RemoveFolderButton source={source} onRemove={onRemove} />
      </div>
      {open && <Children source={source.id} path="" level={2} {...tree} />}
    </>
  );
}

/** "Use this folder": a folder on another computer that came with a backup is opened for the first time. */
function UseFolderButton({ source }: { source: MusicSource }): ReactElement {
  const bridge = useBridge();
  const { attempt } = useMusicActions();
  return (
    <Button
      label="Use this folder"
      size="sm"
      variant="primary"
      onClick={() => void attempt("The folder was not opened", () => bridge.request("musicLibrary.useFolder", { id: source.id }))}
    />
  );
}

function Children({ source, path, level, ...tree }: TreeProps & { source: string; path: string; level: number }): ReactElement | null {
  const bridge = useBridge();
  const answer = useAnswer(`folder:${source}:${path}`, () => bridge.request("musicLibrary.folder", { source, path }));
  const [all, setAll] = useState(false);
  const folders = answer.value?.folders;
  const indent = { "--d": level - 1 } as Record<string, number>;
  if (!folders)
    return answer.error ? (
      <div className="item small muted" style={indent}>
        <span className="grow">This folder could not be read.</span>
        <Button label="Try again" size="sm" variant="ghost" onClick={answer.reload} />
      </div>
    ) : null;
  const shown = all ? folders : folders.slice(0, TREE_PART);
  return (
    <>
      {shown.map((f) => {
        const id = nodeId(source, f.path);
        const open = tree.opened.has(id);
        const here = tree.at.source === source && tree.at.path === f.path;
        return <FolderNode key={f.path} {...{ id, open, here, level }} folder={f} source={source} tree={tree} />;
      })}
      {shown.length < folders.length && (
        <div className="item small" style={indent}>
          <Button label={`Show all ${numberWords(folders.length)} folders`} size="sm" variant="ghost" onClick={() => setAll(true)} />
        </div>
      )}
    </>
  );
}

function FolderNode({
  folder,
  source,
  tree,
  id,
  open,
  here,
  level,
}: {
  folder: FolderAnswer["folders"][number];
  source: string;
  tree: TreeProps;
  id: string;
  open: boolean;
  here: boolean;
  level: number;
}): ReactElement {
  return (
    <>
      <div {...rowProps({ id, href: folderHref(source, folder.path), level, here, open })} aria-label={`${folder.name}, ${countWords(folder.tracks, "track")}`}>
        <Arrow open={open} onToggle={() => tree.toggle(id)} />
        <Icon name="folder" size="sm" />
        <div className="grow t truncate" {...cutTitle(folder.name)}>
          {folder.name}
        </div>
        {folder.ownLabel && <LabelChip label={folder.label} />}
        <span className="dim small num">{numberWords(folder.tracks)}</span>
      </div>
      {open && <Children source={source} path={folder.path} level={level + 1} {...tree} />}
    </>
  );
}

// ---------- what is in it ----------

function Contents({ at }: { at: { source: string; path: string } }): ReactElement {
  const bridge = useBridge();
  const answer = useAnswer(`folder:${at.source}:${at.path}`, async () =>
    bridge.request("musicLibrary.folder", { source: at.source, path: at.path }).catch(goneAsNull),
  );
  if (answer.value === null) {
    if (!answer.ready) return answer.error ? <Trouble title="This folder could not be shown" text={answer.error} onAgain={answer.reload} /> : <Waiting />;
    return <EmptyState icon="folder" title="This folder isn't here any more" text="It was moved, renamed or deleted. Choose another one." />;
  }
  return <Folder page={answer.value} waiting={!answer.ready} />;
}

const FOLDER_ROW = 44;

/** A folder's tracks: ticks, the file's name, its title and artist, label and time, sorted by any heading (UX-087, UX-094). */
const IN_FOLDER: Partial<TrackColumns> = { ticks: true, art: false, a: { head: "File", by: "name" }, b: TITLE_COLUMN, c: ARTIST_COLUMN, source: false };

function Folder({ page, waiting }: { page: FolderAnswer; waiting: boolean }): ReactElement {
  const { source, path, folders, tracks, unplayable } = page;
  const { queue } = useMusicActions();
  const now = useNowPlaying();
  const sort = useTrackSort("folder");
  const rows = sortedRows(
    tracks,
    (row) => row.track,
    sort.value,
    (row, by) => (by === "name" ? row.file : undefined),
  );
  const [confirmDialog, menu] = useFolderMenu(page);
  const [showing, setShowing] = useState(false);
  useEffect(() => setShowing(false), [source.id, path]);
  const whole = fullPath(source.name, path);
  const name = folderName(whole);
  const count = path ? folders.reduce((n, f) => n + f.tracks, 0) + tracks.length : source.tracks;
  return (
    <div className="col" aria-busy={waiting ? "true" : undefined}>
      <div className="panel mus-over">
        <div className="panel-head">
          <Icon name="folder" size="sm" />
          <PathText as="h2" path={whole} className="mus-path" />
          <span className="spacer" />
          <Button
            label="Add all to queue"
            variant="ghost"
            size="sm"
            disabled={count === 0}
            onClick={() => void queue({ kind: "folder", source: source.id, path }, name)}
          />
          <MenuButton
            trigger={<Button label={`Options for ${name}`} title="Folder options" asWritten icon="more" iconOnly variant="ghost" size="sm" />}
            label={name}
            items={menu}
            floating
          />
        </div>
        {folders.length + tracks.length === 0 ? (
          <EmptyState
            icon="music"
            title={source.status.state === "scanning" ? "Still looking" : "No music in this folder"}
            text={source.status.state === "unreachable" ? source.status.why : undefined}
            asWritten
          />
        ) : (
          <>
            {folders.length > 0 && (
              <Windowed
                count={folders.length}
                label={`Folders in ${name}`}
                itemKey={(i) => folders[i]!.path}
                row={FOLDER_ROW}
                className={tracks.length > 0 ? "mus-more-below" : undefined}
              >
                {(i, tab) => {
                  const folder = folders[i]!;
                  return (
                    <a className="item hover" href={folderHref(source.id, folder.path)} tabIndex={tab} data-col="more">
                      <Icon name="folder" size="sm" className="dim" />
                      <span className="grow t truncate" {...cutTitle(folder.name)}>
                        {folder.name}
                      </span>
                      {folder.ownLabel && <LabelChip label={folder.label} />}
                      <span className="dim small">{countWords(folder.tracks, "track")}</span>
                      <Icon name="right" size="sm" className="dim" />
                    </a>
                  );
                }}
              </Windowed>
            )}
            {tracks.length > 0 && (
              <TrackTable
                label={`Tracks in ${name}`}
                count={rows.length}
                itemKey={(i) => (rows[i] ? trackKey(rows[i].track) : null)}
                trackAt={(i) => rows[i]?.track}
                columns={IN_FOLDER}
                sort={sort}
                className="mus-in-panel"
              >
                {(i, tab, tick) => {
                  const { file, track } = rows[i]!;
                  return <TrackRow track={track} tick={tick} name={file} playing={sameTrack(track, now)} tab={tab} />;
                }}
              </TrackTable>
            )}
          </>
        )}
      </div>
      {unplayable.length > 0 && (
        <div className="banner info">
          <Icon name="info" />
          <div className="grow">
            <b>{`${countWords(unplayable.length, "file")} here can't be played yet`}</b>
            <p>
              {unplayable.length === 1
                ? `It is in ${unplayable[0]!.format} format, which ShowSteward can't play. Convert it to FLAC or MP3 and it will appear by itself.`
                : `They are in ${formatsWords(unplayable)} format, which ShowSteward can't play. Convert them to FLAC or MP3 and they will appear by themselves.`}
            </p>
            {showing && (
              <ul className="small mus-cant">
                {unplayable.map(({ file, format }) => (
                  <li key={file}>
                    {file} <span className="muted">{format}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Button label={showing ? "Hide them" : "Show them"} size="sm" aria-expanded={showing} onClick={() => setShowing(!showing)} />
        </div>
      )}
      <div className="card small muted">
        A folder's label applies to everything inside it. You can give a folder inside it a different label from its <b>…</b> menu, for example a "Do not
        stream" folder inside one that plays on stream.
      </div>
      {confirmDialog}
    </div>
  );
}

/** "ALAC, WMA or AIFF". */
function formatsWords(files: readonly { format: string }[]): string {
  const all = [...new Set(files.map((f) => f.format))];
  return all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} or ${all.at(-1)}`;
}

function useFolderMenu({ source, path, label }: FolderAnswer): [dialog: ReactNode, items: () => MenuItem[]] {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt } = useMusicActions();
  const { relabel } = useLabelling();
  const [removeFolder, dialog] = useRemoveFolder();
  // Whether it has a label of its own is on its row in the folder above, so the choice back is always offered there.
  const labels = (): MenuItem[] => [
    ...(Object.keys(MUSIC_LABEL_WORDS) as MusicLabel[]).map((value) => ({
      label: MUSIC_LABEL_WORDS[value],
      checked: label === value,
      onSelect: () => relabel(source, path, value),
    })),
    ...(path ? [{ label: "The same as the folder it is in", divider: true, icon: "folder" as const, onSelect: () => relabel(source, path, null) }] : []),
  ];
  const remove = async (): Promise<void> => {
    if (await removeFolder(source)) location.hash = "#music/folders";
  };
  return [
    dialog,
    () => [
      {
        label: "Scan this folder now",
        icon: "refresh",
        onSelect: () =>
          void attempt("The scan did not start", async () => {
            await bridge.request("musicLibrary.scan", { id: source.id });
            toaster.show({ kind: "done", title: `Scanning ${folderName(source.name)}` });
          }),
      },
      { label: "Change its label", icon: "shield", submenu: labels },
      {
        label: navigator.platform.startsWith("Mac") ? "Show in Finder" : "Open in File Explorer",
        icon: "external",
        onSelect: () => void attempt("The folder did not open", () => bridge.music.openFolder(source.id, path)),
      },
      ...(path ? [] : [{ label: "Remove this folder…", icon: "trash" as const, danger: true, divider: true, onSelect: () => void remove() }]),
    ],
  ];
}
