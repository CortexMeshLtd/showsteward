/**
 * The "..." menu of a track (mock-up #row-menu), and the "Add to playlist" list it and the album
 * page open (mock-up #playlist-menu).
 */
import { useCallback, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { MUSIC_LABEL_WORDS, MUSIC_LIMITS, MUSIC_PROVIDER_WORDS, STARTER_MUSIC_SOURCE, type MusicSelection, type MusicTrack } from "@showsteward/protocol";
import { Button, Dialog, Field, spell } from "@showsteward/ui";
import { MenuButton, type MenuFilter, type MenuItem } from "../commands/commands-ui.js";
import { useMusicTopic } from "./topics.js";
import { useMusicActions } from "./actions.js";
import { albumHref, artistHref, folderHref, folderName, keyOf, numberWords } from "./music-format.js";
import { PLAYLIST_FILTER_OVER, playlistOrder, readRecentPlaylists, usedPlaylist } from "./playlist-menu.js";

export type TrackMenuItem = Pick<MenuItem, "label" | "icon" | "onSelect" | "danger" | "divider">;

// ---------- a name asked for ----------

/** Asks for a playlist's name: "New playlist", "Rename playlist", "Save the queue as a playlist". */
export function NameDialog({
  title,
  text,
  value = "",
  confirmLabel,
  onDone,
}: {
  title: string;
  text?: string;
  value?: string;
  confirmLabel: string;
  /** The name, or null when it was cancelled. */
  onDone: (name: string | null) => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(value);
  const [error, setError] = useState<string>();
  const chosen = useRef<string | null>(null);
  return (
    <Dialog ref={dialog} labelledBy={`name-${id}`} onClose={() => onDone(chosen.current)}>
      <form
        className="col"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = name.trim();
          if (!trimmed) {
            setError("Give it a name.");
            return;
          }
          chosen.current = trimmed;
          dialog.current?.close();
        }}
      >
        <h2 id={`name-${id}`}>{title}</h2>
        {text && <p>{text}</p>}
        <Field label="Name" error={error}>
          <input
            className="input"
            value={name}
            maxLength={MUSIC_LIMITS.playlistName}
            autoComplete="off"
            ref={focusAll}
            onChange={(event) => {
              setName(event.currentTarget.value);
              setError(undefined);
            }}
          />
        </Field>
        <div className="row end">
          <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close()} />
          <Button label={confirmLabel} variant="primary" type="submit" />
        </div>
      </form>
    </Dialog>
  );
}

/** The dialog puts focus on it when it opens; the name there is selected, ready to be typed over. */
const focusAll = (el: HTMLInputElement | null): void => {
  if (!el) return;
  el.setAttribute("autofocus", "");
  el.addEventListener("focus", () => el.select(), { once: true });
};

// ---------- "Add to playlist" ----------

/** The playlists added to last, newest first (playlist-menu.ts). Only this window's own storage: nothing leaves the computer. */
const RECENT_KEY = "showsteward.music.recent-playlists";
const recentPlaylists = (): string[] => {
  try {
    return readRecentPlaylists(localStorage.getItem(RECENT_KEY));
  } catch {
    return [];
  }
};
const noteUsed = (id: string): void => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(usedPlaylist(recentPlaylists(), id)));
  } catch {
    // Not remembered: the list is still all there, by name.
  }
};

/**
 * The Add to playlist list (UX-090, mock-up docs/v2/audit/mockups/music-queue.html): "New playlist…"
 * first, a filter box when there are more than 8, the 3 added to last, then the rest by name. A
 * playlist counts as used once something was added to it. `dialog` goes on the page beside the menu.
 */
export function useAddToPlaylist(): { items: (selection: MusicSelection, query: string) => MenuItem[]; filter: MenuFilter | undefined; dialog: ReactNode } {
  const { addToPlaylist, createPlaylist } = useMusicActions();
  const playlists = useMusicTopic("music.playlists")?.playlists;
  const [naming, setNaming] = useState<MusicSelection | null>(null);
  const count = playlists?.length ?? 0;
  const filter = useMemo<MenuFilter | undefined>(
    () =>
      count > PLAYLIST_FILTER_OVER
        ? { label: "Find a playlist", placeholder: `Find a playlist (${numberWords(count)})`, after: 1, none: "No playlist has that in its name." }
        : undefined,
    [count],
  );
  const items = useCallback(
    (selection: MusicSelection, query: string): MenuItem[] => {
      const { recent, rest } = playlistOrder(playlists ?? [], recentPlaylists(), query);
      const item = (p: (typeof rest)[number], i: number, group: string | undefined): MenuItem => ({
        label: p.name,
        title: p.name,
        hint: p.provider === "plex" ? "Plex" : undefined,
        ...(i === 0 && group ? { group } : {}),
        onSelect: () =>
          void addToPlaylist(p, selection).then((done) => {
            if (done) noteUsed(p.id);
          }),
      });
      const listed = [...recent.map((p, i) => item(p, i, "Recently used")), ...rest.map((p, i) => item(p, i, recent.length > 0 ? "All, by name" : undefined))];
      // Without a filter box between them, a line keeps New playlist apart from the playlists.
      if (!filter && listed[0] && !listed[0].group) listed[0] = { ...listed[0], divider: true };
      return [{ label: "New playlist…", icon: "plus", onSelect: () => setNaming(selection) }, ...listed];
    },
    [playlists, addToPlaylist, filter],
  );
  const dialog = naming && (
    <NameDialog
      title="New playlist"
      confirmLabel="Create playlist"
      onDone={(name) => {
        setNaming(null);
        if (name)
          void createPlaylist(name, naming).then((id) => {
            if (id) noteUsed(id);
          });
      }}
    />
  );
  return { items, filter, dialog };
}

/** The "Add to playlist" button of an album, an artist and the rows that are ticked. */
export function AddToPlaylistButton({ selection, size, name }: { selection: MusicSelection; size?: "sm"; name: string }): ReactElement {
  const { items, filter, dialog } = useAddToPlaylist();
  return (
    <>
      <MenuButton
        className="mus-playlist-menu"
        filter={filter}
        trigger={
          <button type="button" className={size ? "btn sm" : "btn"}>
            <span>Add to playlist</span>
            <DownMark />
          </button>
        }
        label={`Add ${name} to a playlist`}
        heading="Add to playlist"
        items={(query) => items(selection, query)}
        floating
      />
      {dialog}
    </>
  );
}

const DownMark = (): ReactElement => (
  <svg viewBox="0 0 24 24" className="i sm" aria-hidden="true" focusable="false">
    <path d="m5 9 7 7 7-7" />
  </svg>
);

// ---------- a track's own menu ----------

export function TrackMenu({ track, more = [], tab = 0 }: { track: MusicTrack; more?: readonly TrackMenuItem[]; tab?: 0 | -1 }): ReactElement {
  const actions = useMusicActions();
  const { items: playlistItems, filter, dialog } = useAddToPlaylist();
  const sources = useMusicTopic("music.sources")?.sources;
  const source = sources?.find((s) => s.id === track.source);
  const selection: MusicSelection = { kind: "tracks", tracks: [keyOf(track)] };
  const items = (): MenuItem[] => [
    { label: "Play now", icon: "play", onSelect: () => void actions.play(selection, track.title) },
    { label: "Play next", icon: "next", onSelect: () => void actions.queue(selection, track.title, true, track.excluded) },
    { label: "Add to queue", icon: "plus", onSelect: () => void actions.queue(selection, track.title, false, track.excluded) },
    { label: "Add to playlist", icon: "list", submenu: (query) => playlistItems(selection, query), submenuFilter: filter },
    {
      label: track.favourite ? spell("Remove from favourites") : spell("Add to favourites"),
      icon: "star",
      onSelect: () => void actions.favourite([track], !track.favourite),
    },
    {
      label: track.excluded ? "Put back" : "Exclude from playing",
      icon: track.excluded ? "refresh" : "ban",
      onSelect: () => void actions.exclude(track, !track.excluded),
    },
    ...[
      ...(track.albumId ? [{ label: "Go to album", icon: "grid" as const, onSelect: () => actions.open(albumHref(track.albumId!)) }] : []),
      ...(track.artistId ? [{ label: "Go to artist", icon: "user" as const, onSelect: () => actions.open(artistHref(track.artistId!)) }] : []),
      // The starter music is not one of the streamer's folders: its album is where it is.
      ...(track.provider === "local" && track.source && track.source !== STARTER_MUSIC_SOURCE
        ? [{ label: "Show in its folder", icon: "folder" as const, onSelect: () => actions.open(folderHref(track.source!, track.folder ?? "")) }]
        : []),
    ].map<MenuItem>((item, i) => ({ ...item, divider: i === 0 })),
    ...more.map<MenuItem>((item, i) => ({ ...item, divider: item.divider ?? i === 0 })),
  ];
  const from = source ? ` The label comes from ${track.provider === "plex" ? "the Plex library" : "the folder"} "${folderName(source.name)}".` : "";
  return (
    <>
      <MenuButton
        className="mus-playlist-menu"
        trigger={
          <Button label={`More for ${track.title}`} title="More" asWritten icon="more" iconOnly variant="ghost" size="sm" tabIndex={tab} data-col="more" />
        }
        label={track.title}
        heading={track.title}
        footer={`${MUSIC_PROVIDER_WORDS[track.provider]} · ${MUSIC_LABEL_WORDS[track.label]}.${from}`}
        items={items}
        floating
      />
      {dialog}
    </>
  );
}
