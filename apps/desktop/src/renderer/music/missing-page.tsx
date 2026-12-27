/** S-M15: tracks whose files are no longer where they were. Nothing is removed until the streamer says so. */
import { useState, type ReactElement } from "react";
import type { AppContract, MethodResult } from "@showsteward/protocol";
import { Button, Chip, EmptyState, Icon, useBusy, useConfirm, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useMusicActions } from "./actions.js";
import type { MusicFound } from "../../bridge/music-api.js";
import { useAnswer, useLibrary } from "./library.js";
import { countWords, dayWords, numberWords } from "./music-format.js";
import { Crumbs, Trouble, Waiting } from "./page-parts.js";
import { PathText } from "../shell/path-text.js";
import { cutTitle } from "./shared.js";

type Missing = MethodResult<AppContract, "musicLibrary.missing">;
type Group = Missing["groups"][number];

const inGroup = (group: Group): number => group.count ?? group.tracks.length;
/** The line under a missing track's title: its artist, its file, and when it was last seen. */
const missingLine = (track: Group["tracks"][number], folderGone: boolean): string =>
  [track.artist || "Unknown artist", track.file, !folderGone && track.lastSeen !== null ? `last seen ${dayWords(track.lastSeen)}` : null]
    .filter(Boolean)
    .join(" · ");
const inGroups = (groups: readonly Group[]): number => groups.reduce((n, g) => n + inGroup(g), 0);
const number = (missing: Missing): number => missing.count ?? inGroups(missing.groups);

export function MissingPage(): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt } = useMusicActions();
  const { reloadOverview } = useLibrary();
  const [busy, run] = useBusy();
  const answer = useAnswer("missing", () => bridge.request("musicLibrary.missing", {}));
  const missing = answer.value;
  if (!missing) return answer.error ? <Trouble title="The missing files could not be shown" text={answer.error} onAgain={answer.reload} /> : <Waiting />;
  const { groups } = missing;
  const total = number(missing);
  const notHere = total - inGroups(groups);
  const again = (): void => {
    answer.reload();
    void reloadOverview();
  };

  const look = (): Promise<unknown> =>
    attempt("ShowSteward did not look again", async () => {
      await bridge.request("musicLibrary.lookAgain", {});
      const left = number(await bridge.request("musicLibrary.missing", {}));
      again();
      toaster.show(
        left === 0
          ? { kind: "done", title: "Looked again. Every file was found." }
          : { kind: "info", title: `Looked again. ${countWords(left, "track is", "tracks are")} still missing.` },
      );
    });

  return (
    <div className="col mus-missing">
      <Crumbs parts={[["Music", "#music"], ["Missing files"]]} />
      <div className="row top wrap">
        <div className="grow">
          <h1>{total === 0 ? "Every file is where it should be" : `${countWords(total, "track")} can't be found`}</h1>
          <p className="muted">
            {total === 0
              ? "When a file is moved, renamed or deleted, or its drive isn't plugged in, its track waits here."
              : "Their files have been moved, renamed or deleted, or the drive isn't plugged in. They are skipped for now. Playlists keep their place, so everything lines up again once the files are found."}
          </p>
        </div>
        <Button label="Look again" icon="refresh" busy={busy} onClick={() => void run(look)} />
      </div>
      {total === 0 ? (
        <EmptyState
          icon="check"
          title="Nothing is missing"
          action={
            <a className="btn" href="#music">
              Back to Music
            </a>
          }
        />
      ) : (
        groups.map((group) => <MissingGroup key={group.id} group={group} onChange={again} />)
      )}
      {notHere > 0 && <p className="small dim">{`${countWords(notHere, "more track")} in other folders not listed here.`}</p>}
      <p className="small dim">
        If a drive is unplugged or a network folder is switched off, its tracks wait here and come back by themselves when it returns. Plex tracks are handled
        on the <a href="#music/plex">Plex page</a>.
      </p>
    </div>
  );
}

function MissingGroup({ group, onChange }: { group: Group; onChange: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt } = useMusicActions();
  const [confirm, dialog] = useConfirm();
  const [all, setAll] = useState(false);
  const [finding, run] = useBusy();
  const { tracks } = group;
  const count = inGroup(group);
  const shown = all ? tracks : tracks.slice(0, 50);

  // Looking through a big folder takes a while: the button says so, and a second press does nothing.
  const find = async (ask: () => Promise<MusicFound | null>): Promise<void> => {
    if (finding) return;
    await run(() => attempt("The files were not found", () => look(ask)));
  };
  const look = async (ask: () => Promise<MusicFound | null>): Promise<void> => {
    const got = await ask();
    if (!got) return;
    onChange();
    toaster.show(
      got.found === 0
        ? { kind: "warning", title: "None of them are there", text: "Choose the folder or file they were moved to." }
        : {
            kind: got.stillMissing === 0 ? "done" : "info",
            title: got.stillMissing === 0 ? `${countWords(got.found, "track")} found. Playlists are back in order.` : `${countWords(got.found, "track")} found`,
            text: got.stillMissing > 0 ? `${countWords(got.stillMissing, "track is", "tracks are")} still missing.` : undefined,
          },
    );
  };

  const remove = async (): Promise<void> => {
    const one = count === 1;
    const sure = await confirm({
      title: one ? "Remove this track from your library?" : "Remove these tracks from your library?",
      body: `${one ? "It is taken out of your library and out of the playlists it was" : "They are taken out of your library and out of the playlists they were"} in. No files are deleted. If you add the music again later, you would need to put it back into those playlists yourself.`,
      confirmLabel: "Remove",
      cancelLabel: one ? "Keep it" : "Keep them",
    });
    if (!sure) return;
    if (await attempt("Nothing was removed", () => bridge.request("musicLibrary.removeMissing", { group: group.id }))) {
      onChange();
      toaster.show({ kind: "done", title: "Removed from your library" });
    }
  };

  return (
    <section className="panel" aria-label={group.folder}>
      <div className="panel-head">
        <Icon name="folder" size="sm" />
        <PathText as="h2" path={group.folder} className="mus-path" />
        <Chip tone="warn">{group.folderGone ? "Folder not found" : `${countWords(count, "file")} not found`}</Chip>
        <span className="spacer" />
        {group.folderGone || count > 1 ? (
          <Button
            label="Find the folder"
            icon="search"
            size="sm"
            variant="primary"
            busy={finding}
            onClick={() => void find(() => bridge.music.findFolder(group.id))}
          />
        ) : (
          <Button label="Find the file" icon="search" size="sm" busy={finding} onClick={() => void find(() => bridge.music.findFile(group.id))} />
        )}
        <Button label="Remove from library" size="sm" variant="ghost" onClick={() => void remove()} />
      </div>
      <ul className="list">
        {shown.map((track) => (
          <li className="item" key={track.id}>
            <Icon name="music" size="sm" className="dim" />
            <div className="grow">
              <div className="t truncate" {...cutTitle(track.title)}>
                {track.title}
              </div>
              <div className="s truncate" {...cutTitle(missingLine(track, group.folderGone))}>
                {missingLine(track, group.folderGone)}
              </div>
            </div>
            {track.playlists > 0 && <Chip>{`In ${countWords(track.playlists, "playlist")}`}</Chip>}
          </li>
        ))}
      </ul>
      {tracks.length > shown.length && (
        <div className="panel-body">
          <Button
            label={count > tracks.length ? `Show ${numberWords(tracks.length)} of ${numberWords(count)}` : `Show all ${numberWords(count)}`}
            size="sm"
            variant="ghost"
            onClick={() => setAll(true)}
          />
        </div>
      )}
      {shown.length === tracks.length && count > tracks.length && (
        <p className="panel-body small dim">{`${countWords(count - tracks.length, "more track")} not listed here.`}</p>
      )}
      {group.suggestion && (
        <div className="panel-body small muted mus-panel-foot">
          <Icon name="info" size="sm" /> A folder with the same {count === 1 ? "file" : "files"} was found at <b>{group.suggestion}</b>.{" "}
          <button type="button" className="music-link" onClick={() => void find(() => bridge.music.useSuggestion(group.id))}>
            Use that one
          </button>
        </div>
      )}
      {dialog}
    </section>
  );
}
