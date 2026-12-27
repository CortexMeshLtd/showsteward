/** S-M05: the playlists, one playlist (its order changed by dragging or with the keyboard), and favourites. */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { MUSIC_LIMITS, type MusicPlaylist, type MusicTrack } from "@showsteward/protocol";
import { Button, Chip, EmptyState, Icon, Switch, useConfirm, useToaster, spell, spelt } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { MenuButton } from "../commands/commands-ui.js";
import { useMusicActions } from "./actions.js";
import { useAnswer, usePages } from "./library.js";
import { countWords, fromWords, keyOf, lastsWords, moved, numberWords, playlistHref, sameTrack, trackKey } from "./music-format.js";
import { Crumbs, Gone, ListFault, ListGap, PageHead, PlaylistArt, Waiting } from "./page-parts.js";
import { cutTitle, RowGap, TrackRow, TrackTable, useMusicState, useNowPlaying, type TickedRow, type TrackColumns } from "./shared.js";
import { useMusicTopic } from "./topics.js";
import { NameDialog } from "./track-menu.js";

const UNDO_MS = 10_000;

const keyAt = (track: MusicTrack | undefined): string | null => (track ? trackKey(track) : null);

/** A playlist: in its own order, so its headings do not sort it; its place, with the grip on hover (UX-087, UX-094). */
const IN_PLAYLIST: Partial<TrackColumns> = { ticks: true, num: "number" };
/** Favourites: read a page at a time, in the order they were added. */
const FAVOURITES: Partial<TrackColumns> = { ticks: true };

// ---------- the playlists ----------

export function PlaylistsPage(): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt, createPlaylist, open } = useMusicActions();
  const playlists = useMusicTopic("music.playlists")?.playlists;
  const favourites = useAnswer("favourites:count", async () => (await bridge.request("musicLibrary.favourites", { limit: 1 })).total);
  const [naming, setNaming] = useState(false);

  const importOne = (): void =>
    void attempt("The playlist was not imported", async () => {
      const got = await bridge.music.importPlaylist();
      if (!got) return;
      toaster.show({
        kind: got.added === 0 ? "warning" : "done",
        title: `Imported ${got.name}`,
        text: [
          countWords(got.added, "track"),
          got.notFound > 0
            ? `${countWords(got.notFound, "file")} in it ${got.notFound === 1 ? "is" : "are"} not in your library, so ${got.notFound === 1 ? "it was" : "they were"} left out`
            : null,
        ]
          .filter(Boolean)
          .join(". "),
        action: { label: "Open it", run: () => open(playlistHref(got.id)) },
        lifetimeMs: UNDO_MS,
      });
    });

  return (
    <>
      <PageHead crumb="Playlists" title="Playlists" text="A playlist can mix tracks from your folders and from Plex. Choose one to edit it.">
        <Button label="Import" icon="upload" title="Import an M3U playlist" onClick={importOne} />
        <Button label="New playlist" icon="plus" variant="primary" onClick={() => setNaming(true)} />
      </PageHead>
      {playlists ? (
        <>
          <div className="card list mus-rows">
            <a className="item hover" href="#music/favourites">
              <div className="mus-art a6" style={{ width: "44px" }} aria-hidden="true">
                <Icon name="star" size="sm" />
              </div>
              <span className="grow">
                <span className="t">{spell("Favourites")}</span>
                <span className="s">{favourites.value === null ? "" : `${countWords(favourites.value, "track")} · added from a track's menu`}</span>
              </span>
              <Icon name="right" size="sm" className="dim" />
            </a>
            {playlists.map((p) => (
              <PlaylistRow key={p.id} playlist={p} />
            ))}
          </div>
          <p className="small dim mus-foot">
            Playlists made here are kept by ShowSteward, stored locally on this computer, and we have no access to them. Playlists that already exist on your
            Plex server appear too, and changes to them are saved back to Plex.
          </p>
        </>
      ) : (
        <Waiting />
      )}
      {naming && (
        <NameDialog
          title="New playlist"
          confirmLabel="Create playlist"
          onDone={(name) => {
            setNaming(false);
            if (name) void createPlaylist(name).then((id) => id && open(playlistHref(id)));
          }}
        />
      )}
    </>
  );
}

function PlaylistRow({ playlist: p }: { playlist: MusicPlaylist }): ReactElement {
  const from = p.provider === "plex" ? "a playlist from your Plex server" : fromWords(p.from);
  return (
    <a className="item hover" href={playlistHref(p.id)}>
      <PlaylistArt playlist={p} size={44} iconSize="sm" />
      <span className="grow">
        <span className="t mus-list-name">
          <span className="truncate" {...cutTitle(p.name)}>
            {p.name}
          </span>
          {p.startsWithStream && <Chip tone="accent">Used when stream starts</Chip>}
        </span>
        <span className="s truncate" {...cutTitle(from)}>
          {[countWords(p.count, "track"), lastsWords(p.durationMs), from].filter(Boolean).join(" · ")}
        </span>
      </span>
      {p.provider === "plex" && <Chip icon="disc">Plex</Chip>}
      {p.unavailable > 0 && <Chip tone="warn" icon="alert">{`${numberWords(p.unavailable)} can't play now`}</Chip>}
      {p.notForStream > 0 ? (
        <Chip tone="bad" icon="ban">{`${numberWords(p.notForStream)} skipped live`}</Chip>
      ) : (
        p.count > 0 && (
          <Chip tone="good" icon="check">
            All play on stream
          </Chip>
        )
      )}
      <Icon name="right" size="sm" className="dim" />
    </a>
  );
}

// ---------- one playlist ----------

interface Entry {
  track: MusicTrack;
}

export function PlaylistPage({ id }: { id: string }): ReactElement {
  const playlists = useMusicTopic("music.playlists")?.playlists;
  const playlist = playlists?.find((p) => p.id === id);
  if (!playlists) return <Waiting />;
  if (!playlist) return <Gone what="This playlist" back="All playlists" href="#music/playlists" />;
  return <Playlist playlist={playlist} />;
}

function Playlist({ playlist }: { playlist: MusicPlaylist }): ReactElement {
  const { id, name } = playlist;
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt, play, queue, setMode, open, createPlaylist } = useMusicActions();
  const state = useMusicState({ tick: false });
  const now = useNowPlaying();
  const [confirm, confirmDialog] = useConfirm();
  const [renaming, setRenaming] = useState(false);

  const tracks = usePages<Entry>(`playlist:${id}`, id, async (offset, limit) => {
    const page = await bridge.request("music.getPlaylist", { id, offset, limit });
    return { total: page.playlist.count, items: page.tracks };
  });
  // Changed elsewhere (a track added from another page, the deck, another window): its tracks are read again.
  const known = useRef(playlist);
  useEffect(() => {
    if (known.current === playlist) return;
    known.current = playlist;
    tracks.refresh();
  }, [playlist, tracks]);

  const move = (from: number, to: number): void => {
    const track = tracks.at(from)?.track;
    if (!track) return;
    void attempt("The order did not change", () =>
      tracks.change(
        (rows) => moved(rows, from, to),
        () => bridge.request("music.playlistMove", { id, from, to, track: keyOf(track) }),
      ),
    );
  };

  /** Takes rows out (one from its menu, or all those ticked), with one Undo that puts each back in its place. */
  const remove = async (rows: readonly TickedRow[]): Promise<void> => {
    const gone = [...rows].sort((a, b) => a.index - b.index);
    if (gone.length === 0) return;
    const places = new Set(gone.map((row) => row.index));
    const what = gone.length === 1 ? gone[0]!.track.title : countWords(gone.length, "track");
    const done = await attempt(`${what} ${gone.length === 1 ? "was" : "were"} not removed`, () =>
      tracks.change(
        (list) => list.filter((_, i) => !places.has(i)),
        () => bridge.request("music.playlistRemove", { id, items: gone.map((row) => ({ index: row.index, track: keyOf(row.track) })) }),
      ),
    );
    if (!done) return;
    toaster.show({
      kind: "done",
      title: `${what} removed from ${name}`,
      lifetimeMs: UNDO_MS,
      action: {
        label: "Undo",
        run: () =>
          void attempt(`${what} ${gone.length === 1 ? "was" : "were"} not put back`, async () => {
            try {
              // In order from the top, so each goes back where it was.
              for (const { index, track } of gone) {
                const { added } = await bridge.request("music.playlistAdd", { id, selection: { kind: "tracks", tracks: [keyOf(track)] } });
                if (added === 0) throw Object.assign(new Error("It is in the playlist already, or the playlist is full."), { code: "bad_request" });
                const { count } = (await bridge.request("music.getPlaylist", { id, limit: 1 })).playlist;
                if (index < count - 1) await bridge.request("music.playlistMove", { id, from: count - 1, to: index, track: keyOf(track) });
              }
            } finally {
              tracks.refresh();
            }
          }),
      },
    });
  };

  const rename = (next: string): void => void attempt("The name was not changed", () => bridge.request("music.playlistRename", { id, name: next }));

  const duplicate = (): void => void createPlaylist(`${name.slice(0, MUSIC_LIMITS.playlistName - 7)} (copy)`, { kind: "playlist", id });

  const exportIt = async (): Promise<void> => {
    if (playlist.count > 0 && !playlist.from.some((f) => f.provider === "local")) {
      toaster.show({
        kind: "warning",
        title: "Nothing to export",
        text: "An M3U file lists music files on this computer, and all of this playlist is on Plex.",
      });
      return;
    }
    await attempt("The playlist was not exported", async () => {
      const got = await bridge.music.exportPlaylist(id);
      if (!got) return;
      toaster.show({
        kind: got.left > 0 ? "warning" : "done",
        title: `Saved as ${got.name}`,
        text:
          got.left > 0
            ? `${countWords(got.written, "track")}. ${countWords(got.left, "track has", "tracks have")} no file on this computer now, so ${got.left === 1 ? "it was" : "they were"} left out.`
            : countWords(got.written, "track"),
      });
    });
  };

  const startWith = (on: boolean): void =>
    void attempt("This was not changed", () =>
      bridge.request("music.setSettings", on ? { startWithStream: true, startPlaylist: id } : { startWithStream: false }),
    );

  const del = async (): Promise<void> => {
    if (playlist.provider === "plex") {
      const sure = await confirm({
        title: `Delete ${name} from Plex?`,
        body: "It is a playlist on your Plex server, so it goes from there too. The music stays. This can't be undone.",
        confirmLabel: "Delete playlist",
        cancelLabel: "Keep it",
        icon: "trash",
      });
      if (!sure) return;
      if (await attempt("The playlist was not deleted", () => bridge.request("music.playlistDelete", { id }))) {
        open("#music/playlists");
        toaster.show({ kind: "done", title: `${name} deleted` });
      }
      return;
    }
    if (!(await attempt("The playlist was not deleted", () => bridge.request("music.playlistDelete", { id })))) return;
    open("#music/playlists");
    toaster.show({
      kind: "done",
      title: `${name} deleted`,
      lifetimeMs: UNDO_MS,
      action: {
        label: "Undo",
        run: () =>
          void attempt(`${name} was not put back`, async () => {
            await bridge.request("music.playlistRestore", { id });
            toaster.show({ kind: "done", title: `${name} is back` });
          }),
      },
    });
  };

  const total = tracks.total;
  return (
    <div className="col mus-detail-page">
      {/* One compact head, so the tracks get the height (UX-087): a small cover, the crumbs, name and
          totals beside it, then the buttons and "Use when stream starts" on the same line where there is room. */}
      <div className="row mus-detail mus-pl-head">
        <PlaylistArt playlist={playlist} size={64} />
        <div className="grow col mus-detail-words">
          <Crumbs parts={[["Music", "#music"], ["Playlists", "#music/playlists"], { name }]} />
          <div className="row">
            <h1>{name}</h1>
            <Button label="Rename" title="Rename" icon="edit" iconOnly variant="ghost" size="sm" onClick={() => setRenaming(true)} />
          </div>
          <div className="muted">
            {[
              countWords(playlist.count, "track"),
              `total length ${lastsWords(playlist.durationMs)}`,
              playlist.provider === "plex" ? "a playlist from your Plex server" : fromWords(playlist.from, true),
              playlist.unavailable > 0 ? `${numberWords(playlist.unavailable)} can't play now` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <div className="row wrap mus-buttons">
          <Button
            label="Play"
            icon="play"
            variant="primary"
            aria-disabled={playlist.count === 0 ? "true" : undefined}
            onClick={() => playlist.count > 0 && void play({ kind: "playlist", id }, name)}
          />
          <Button
            label="Shuffle"
            title="Play in a random order"
            icon="shuffle"
            pressed={state?.shuffle ?? false}
            onClick={() => void setMode({ shuffle: !state?.shuffle })}
          />
          <Button
            label="Add to queue"
            aria-disabled={playlist.count === 0 ? "true" : undefined}
            onClick={() => playlist.count > 0 && void queue({ kind: "playlist", id }, name)}
          />
          <MenuButton
            trigger={<Button label={`More for ${name}`} title="More" asWritten icon="more" iconOnly variant="ghost" />}
            label={name}
            align="left"
            items={() => [
              { label: "Rename", icon: "edit", onSelect: () => setRenaming(true) },
              { label: "Duplicate", icon: "copy", onSelect: duplicate },
              { label: "Export as M3U", icon: "download", onSelect: () => void exportIt() },
              { label: "Delete playlist", icon: "trash", danger: true, divider: true, onSelect: () => void del() },
            ]}
          />
        </div>
        <label className="card row mus-start">
          <span className="grow">
            <b>Use when stream starts</b>
            <span className="small muted">This playlist begins by itself when you go live.</span>
          </span>
          <Switch on={playlist.startsWithStream} onChange={startWith} />
        </label>
      </div>
      {playlist.notForStream > 0 && (
        <div className="banner warn mus-one-line">
          <Icon name="alert" />
          <p className="grow">
            <b>{spelt`${countWords(playlist.notForStream, "track is", "tracks are")} labelled "Do not stream".`}</b>{" "}
            {playlist.notForStream === 1
              ? "It plays when you're offline and is skipped while you're live."
              : "They play when you're offline and are skipped while you're live."}
          </p>
          <a className="btn sm" href="#music/sources">
            Review labels
          </a>
        </div>
      )}
      <ListGap
        store={tracks}
        title="Its tracks could not be shown"
        none={<EmptyState icon="list" title="Nothing in it yet" text={`Open the "…" menu of any track or album and choose "Add to playlist".`} />}
      />
      {total !== null && total > 0 && (
        <>
          <TrackTable
            label={`Tracks in ${name}`}
            count={total}
            itemKey={(i) => keyAt(tracks.at(i)?.track)}
            trackAt={(i) => tracks.at(i)?.track}
            columns={IN_PLAYLIST}
            onSpan={(from, to) => tracks.want(from, to)}
            onMove={move}
            wantAll={() => tracks.want(0, Math.min(total, MUSIC_LIMITS.selection))}
            barMore={(ticked, untick) => (
              <Button
                label="Remove from playlist"
                icon="x"
                size="sm"
                onClick={() => {
                  untick();
                  void remove(ticked);
                }}
              />
            )}
          >
            {(i, tab, tick) => {
              const track = tracks.at(i)?.track;
              if (!track) return <RowGap />;
              return (
                <TrackRow
                  track={track}
                  tick={tick}
                  number={numberWords(i + 1)}
                  grip
                  playing={sameTrack(track, now)}
                  tab={tab}
                  onPlay={() => void play({ kind: "playlist", id }, name, { startAt: keyOf(track) })}
                  menu={[{ label: "Remove from this playlist", icon: "x", onSelect: () => void remove([{ index: i, track }]) }]}
                />
              );
            }}
          </TrackTable>
          <ListFault store={tracks} />
          <p className="small dim">Drag a row by its grip to change the order, or press Alt with Up or Down on it.</p>
        </>
      )}
      {renaming && (
        <NameDialog
          title="Rename playlist"
          value={name}
          confirmLabel="Rename"
          onDone={(next) => {
            setRenaming(false);
            if (next && next !== name) rename(next);
          }}
        />
      )}
      {confirmDialog}
    </div>
  );
}

// ---------- favourites ----------

export function FavouritesPage(): ReactElement {
  const bridge = useBridge();
  const { play, queue } = useMusicActions();
  const now = useNowPlaying();
  const tracks = usePages<MusicTrack>("favourites", "favourites", async (offset, limit) => {
    const page = await bridge.request("musicLibrary.favourites", { offset, limit });
    return { total: page.total, items: page.tracks };
  });
  const total = tracks.total;
  return (
    <div className="col mus-detail-page">
      <div className="content-head mus-head">
        <div className="grow">
          <Crumbs parts={[["Music", "#music"], ["Playlists", "#music/playlists"], ["Favourites"]]} />
          <h1>{spell("Favourites")}</h1>
          <p>{total === null ? "Tracks you added from their menu." : `${countWords(total, "track")} you added from their menu.`}</p>
        </div>
        {total !== null && total > 0 && (
          <>
            <Button label="Add to queue" onClick={() => void queue({ kind: "favourites" }, spell("Favourites"))} />
            <Button label="Play" icon="play" variant="primary" onClick={() => void play({ kind: "favourites" }, spell("Favourites"))} />
          </>
        )}
      </div>
      <ListGap
        store={tracks}
        title={spell("Your favourites could not be shown")}
        none={<EmptyState icon="star" title="No favourites yet" text={`Open the "…" menu of any track and choose "${spell("Add to favourites")}".`} />}
      />
      {total !== null && total > 0 && (
        <TrackTable
          label={spell("Favourites")}
          count={total}
          itemKey={(i) => keyAt(tracks.at(i))}
          trackAt={(i) => tracks.at(i)}
          columns={FAVOURITES}
          onSpan={(from, to) => tracks.want(from, to)}
          wantAll={() => tracks.want(0, Math.min(total, MUSIC_LIMITS.selection))}
        >
          {(i, tab, tick) => {
            const track = tracks.at(i);
            if (!track) return <RowGap />;
            return (
              <TrackRow
                track={track}
                tick={tick}
                playing={sameTrack(track, now)}
                tab={tab}
                onPlay={() => void play({ kind: "favourites" }, spell("Favourites"), { startAt: keyOf(track) })}
              />
            );
          }}
        </TrackTable>
      )}
      <ListFault store={tracks} />
    </div>
  );
}
