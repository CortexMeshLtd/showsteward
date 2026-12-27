/** Choose your music folders (mock-ups W-12). */
import { useEffect, useState, type ReactElement } from "react";
import type { MusicSource } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, Progress, useBusy } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useChooseFolder } from "../music/add-folder.js";
import { useMusicLive } from "../music/live.js";
import { folderName, numberWords } from "../music/music-format.js";
import { RemoveFolderButton, useRemoveFolder } from "../music/remove-folder.js";
import { NotYet } from "../music/setup/setup-ui.js";
import { cantPlay, folderLine } from "./media-format.js";
import { leaveMusicPage } from "./leave-music.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

export function MusicFoldersStep(props: SetupStepProps): ReactElement {
  const { connection, back } = props;
  const live = useMusicLive("music.sources", connection);
  const { value, connected } = live;
  const folders = value?.sources.filter((s) => s.provider === "local") ?? [];
  const reading = folders.some((f) => f.status.state === "scanning");
  const artists = useArtists(folders);
  const unplayable = cantPlay(folders);
  const chooseFolder = useChooseFolder();
  const [choosing, run] = useBusy();
  const [removeFolder, removeDialog] = useRemoveFolder();
  const leave = (): void => leaveMusicPage(props, folders.length > 0);
  return (
    <SetupFrame
      step="music"
      heading="Choose your music folders"
      lead="ShowSteward reads the files where they are. Nothing is moved, copied or uploaded."
      onBack={back}
      onSkip={leave}
      primary={<Button label="Continue" variant="primary" disabled={!connected || !value} onClick={leave} />}
    >
      {value ? (
        <div className="panel">
          <div className="list" role="list" aria-label="Music folders">
            {folders.map((folder) => (
              <FolderRow key={folder.id} folder={folder} disabled={!connected} onRemove={() => void removeFolder(folder)} />
            ))}
            <div className="item" role="listitem">
              <Button label="Add a folder" icon="plus" disabled={!connected} busy={choosing} onClick={() => void run(() => chooseFolder())} />
              <span className="small muted">Folders inside these are included.</span>
            </div>
          </div>
        </div>
      ) : (
        <NotYet what="Your music folders" live={live} />
      )}
      {folders.length > 0 && (
        <div className="grid g3">
          <Tile title={reading ? "Tracks found so far" : "Tracks found"} value={folders.reduce((n, f) => n + f.tracks, 0)} />
          <Tile title="Artists" value={artists} />
          <Tile title="Can't be played yet" value={unplayable?.count ?? 0} small={unplayable?.small} />
        </div>
      )}
      {unplayable && <Banner tone="info" title={unplayable.title} text={unplayable.text} asWritten />}
      <p className="small dim">
        {reading && "You can carry on while this finishes. "}
        {folders.length > 0 && "ShowSteward watches these folders and picks up new files by itself."}
      </p>
      {removeDialog}
    </SetupFrame>
  );
}

function FolderRow({ folder, disabled, onRemove }: { folder: MusicSource; disabled: boolean; onRemove: () => void }): ReactElement {
  const { status } = folder;
  const name = folderName(folder.name);
  return (
    <div className="item" role="listitem" data-folder={name}>
      <Icon name="folder" />
      <div className="grow">
        {/* A long path loses its beginning, not the folder's own name. */}
        <div className="t truncate setup-path" title={folder.name}>
          <bdi dir="ltr">{folder.name}</bdi>
        </div>
        <div className="s">{folderLine(folder)}</div>
        {status.state === "scanning" && status.total !== null && (
          <Progress value={status.total === 0 ? 1 : status.done / status.total} label={`Reading ${name}`} />
        )}
      </div>
      <span role="status">
        {status.state === "scanning" ? (
          <>
            <span className="spin" />
            <span className="sr-only">{`Reading ${name}`}</span>
          </>
        ) : status.state === "ready" ? (
          <Chip tone="good" icon="check">
            Ready
          </Chip>
        ) : (
          <Chip tone="warn">Can't be reached</Chip>
        )}
      </span>
      <RemoveFolderButton source={folder} disabled={disabled} onRemove={onRemove} />
    </div>
  );
}

function Tile({ title, value, small }: { title: string; value: number | null; small?: string }): ReactElement {
  return (
    <div className="tile">
      <span>{title}</span>
      <b>{value === null ? "…" : numberWords(value)}</b>
      {small && <small>{small}</small>}
    </div>
  );
}

/** How many artists the folders' tracks are by, counted again whenever the folders change. Null before the first answer. */
function useArtists(folders: readonly MusicSource[]): number | null {
  const bridge = useBridge();
  const [artists, setArtists] = useState<number | null>(null);
  const changed = folders.map((f) => `${f.id}:${f.tracks}:${f.status.state}`).join("\n");
  useEffect(() => {
    let live = true;
    bridge.request("musicLibrary.artists", { source: "local", query: "", offset: 0, limit: 1 }).then(
      (answer) => {
        if (live) setArtists(answer.total);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, changed]);
  return artists;
}
