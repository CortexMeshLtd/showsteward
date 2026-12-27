/**
 * What the library's pages are put together from (mock-up music.html): the heading with its crumbs,
 * the filter box, the source choice, covers, and the Play, Play next and Add to queue buttons.
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { MusicAlbum, MusicArtist, MusicPlaylist, MusicSelection } from "@showsteward/protocol";
import { Button, Crumbs as SharedCrumbs, EmptyState, Icon, PageHeader, Segmented, type Crumb, type IconName } from "@showsteward/ui";
import { useMusicActions } from "./actions.js";
import { musicFailure } from "./failure.js";
import { useKept } from "./library.js";
import { albumHref, artistHref, countWords, providersWords } from "./music-format.js";
import type { PageStore } from "./page-store.js";
import { Artwork, LabelChip, type TrackSortChoice } from "./shared.js";
import type { TrackSort } from "./track-list.js";
import { AddToPlaylistButton } from "./track-menu.js";

// ---------- headings ----------

/** A page and where it goes, or `name`: what the page shows is called that (an album's title), left as written. */
type MusicCrumb = readonly [label: string, href?: string] | { readonly name: string };

/**
 * The music frame's trail, "Studio › Music › Albums › Evening Light", for the shared crumbs: the frame is
 * reached from the Studio (its sidebar's Music entry, the main window's Music library), so its root is the
 * Studio, as the music sidebar's "‹ Studio" says. Each part before the last goes to its page.
 */
export function musicCrumbs(...parts: readonly MusicCrumb[]): Crumb[] {
  const crumb = (part: MusicCrumb, i: number): Crumb => {
    if ("name" in part) return { label: part.name, asWritten: true };
    const [label, href] = part;
    return href && i < parts.length - 1 ? { label, href } : { label };
  };
  return [{ label: "Studio", href: "#alerts" }, ...parts.map(crumb)];
}

/** The trail above a music page's title (the shared crumbs: a nav named "You are here"). */
export function Crumbs({ parts }: { parts: readonly MusicCrumb[] }): ReactElement {
  return <SharedCrumbs trail={musicCrumbs(...parts)} />;
}

export function PageHead({ crumb, title, text, children }: { crumb?: string; title: string; text: string; children?: ReactNode }): ReactElement {
  return (
    <PageHeader
      className="mus-head"
      crumbs={musicCrumbs(...(crumb ? ([["Music", "#music"], [crumb]] as const) : ([["Music"]] as const)))}
      title={title}
      lead={text}
      actions={children}
    />
  );
}

// ---------- waiting, and answers that did not come ----------

/** Why a page is empty, with a way to ask again. */
export function Trouble({ title, text, onAgain }: { title: string; text: string; onAgain: () => void }): ReactElement {
  return <EmptyState icon="alert" title={title} text={text} asWritten action={<Button label="Try again" icon="refresh" onClick={onAgain} />} />;
}

/** Something that has gone: an album whose folder was taken out, a playlist deleted in another window. */
export function Gone({ what, back, href }: { what: string; back: string; href: string }): ReactElement {
  return (
    <EmptyState
      icon="music"
      title={`${what} isn't here any more`}
      text="It was removed, or its folder or Plex library was."
      action={
        <a className="btn" href={href}>
          {back}
        </a>
      }
    />
  );
}

/** Shows only once the answer has taken a moment, so quick pages do not flicker. */
export function Waiting({ text = "Reading your music…" }: { text?: string }): ReactElement {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className="muted mus-waiting" role="status">
      {slow ? text : ""}
    </p>
  );
}

/** What stands in for a list read a page at a time while it has no rows: waiting, a fault, or `none`. */
export function ListGap<T>({ store, title, none }: { store: PageStore<T>; title: string; none: ReactNode }): ReactElement | null {
  if (store.total === null) {
    return store.error !== null ? <Trouble title={title} text={musicFailure(store.error, title)} onAgain={() => store.refresh()} /> : <Waiting />;
  }
  return store.total === 0 ? <>{none}</> : null;
}

/** A page of a long list that did not come, under the rows that did. */
export function ListFault<T>({ store }: { store: PageStore<T> }): ReactElement | null {
  if (store.total === null || store.error === null) return null;
  return (
    <div className="row small mus-fault" role="status">
      <Icon name="alert" size="sm" />
      <span className="grow">{musicFailure(store.error, "Some of the list could not be shown")}</span>
      <Button label="Try again" size="sm" onClick={() => store.refresh()} />
    </div>
  );
}

// ---------- filters ----------

export function SearchBox({
  label,
  placeholder,
  value,
  onChange,
  className,
  focus,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (text: string) => void;
  className?: string;
  focus?: boolean;
}): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focus) return;
    input.current?.focus();
    input.current?.select();
  }, [focus]);
  return (
    <div className={className ? `search ${className}` : "search"}>
      <Icon name="search" size="sm" />
      <input
        ref={input}
        className="input"
        type="search"
        aria-label={label}
        placeholder={placeholder}
        maxLength={200}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </div>
  );
}

/** `value` once it has rested for `ms`. The empty text counts at once, so clearing a box does not wait. */
export function useRested(value: string, ms = 180): string {
  const [rested, setRested] = useState(value);
  useEffect(() => {
    if (value.trim() === "") {
      setRested(value);
      return;
    }
    const timer = setTimeout(() => setRested(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return rested;
}

export const SOURCE_FILTERS = ["all", "local", "plex"] as const;
export type SourceFilter = (typeof SOURCE_FILTERS)[number];

export function SourceChoice({
  value,
  onChange,
  icons = false,
}: {
  value: SourceFilter;
  onChange: (source: SourceFilter) => void;
  icons?: boolean;
}): ReactElement {
  const withIcon = (icon: IconName, text: string): ReactNode =>
    icons ? (
      <>
        <Icon name={icon} size="sm" /> {text}
      </>
    ) : (
      text
    );
  return (
    <Segmented
      label="Source"
      options={[{ label: "All sources" }, { label: withIcon("folder", "Local") }, { label: withIcon("disc", "Plex") }]}
      value={SOURCE_FILTERS.indexOf(value)}
      onChange={(i) => onChange(SOURCE_FILTERS[i]!)}
    />
  );
}

// ---------- covers ----------

/**
 * The height of the words under a cover on a wall of covers (Windowed's `words`): the name on up to two lines,
 * then one dim line (UX-088, app.css `.mus-cover`).
 */
export const COVER_WORDS = 60;
/** The narrowest a cover is: about ten to a row at 1920 × 1080, five in portrait (UX-088). */
export const COVER_MIN = 140;

/**
 * An album on a wall of covers (UX-088): its name on up to two lines, then "Artist · Local" dim, each with
 * the whole of it on hover. A label chip on the cover only when the album is not played on stream.
 */
export function AlbumCover({ album, tab = 0 }: { album: MusicAlbum; tab?: 0 | -1 }): ReactElement {
  const line = `${album.artist || "Unknown artist"} · ${providersWords([album.provider])}`;
  return (
    <a className="mus-cover" href={albumHref(album.id)} tabIndex={tab} data-col="cover">
      <span className="mus-cover-art">
        <Artwork src={album.artwork} of={album.title} size="fill" icon="disc" iconSize="lg" />
        {album.label !== "stream" && (
          <span className="mus-cover-chip">
            <LabelChip label={album.label} />
          </span>
        )}
      </span>
      <b className="mus-cover-name" title={album.title}>
        {album.title}
      </b>
      <span className="truncate" title={line}>
        {line}
      </span>
    </a>
  );
}

export function ArtistCover({ artist, tab = 0 }: { artist: MusicArtist; tab?: 0 | -1 }): ReactElement {
  const line = `${countWords(artist.albums, "album")} · ${providersWords(artist.providers, ", ")}`;
  return (
    <a className="mus-cover round" href={artistHref(artist.id)} tabIndex={tab} data-col="cover">
      <span className="mus-cover-art">
        <Artwork src={artist.artwork} of={artist.name} size="fill" round icon="user" iconSize="lg" />
      </span>
      <b className="mus-cover-name" title={artist.name}>
        {artist.name}
      </b>
      <span className="truncate" title={line}>
        {line}
      </span>
    </a>
  );
}

/** A cover's place while its page is read. */
export const CoverGap = ({ round = false }: { round?: boolean }): ReactElement => (
  <div className={round ? "mus-cover round is-waiting" : "mus-cover is-waiting"}>
    <div className="mus-art fill" />
  </div>
);

/** An album as one row of the Albums list view (UX-088): cover, name, artist, tracks and source. */
export function AlbumRow({ album, tab = 0 }: { album: MusicAlbum; tab?: 0 | -1 }): ReactElement {
  const artist = album.artist || "Unknown artist";
  const from = providersWords([album.provider]);
  return (
    <a className="item hover mus-album-row" href={albumHref(album.id)} tabIndex={tab} data-col="cover">
      <Artwork src={album.artwork} of={album.title} size={24} />
      <span className="t truncate" title={album.title}>
        {album.title}
      </span>
      <span className="truncate muted" title={artist}>
        {artist}
      </span>
      <span className="dim small num">{countWords(album.count, "track")}</span>
      <span className="mus-c-src" title={from}>
        <Icon name={album.provider === "plex" ? "disc" : "folder"} size="sm" />
        <span className="sr-only">{from}</span>
      </span>
      <span className="mus-album-label">{album.label !== "stream" && <LabelChip label={album.label} />}</span>
    </a>
  );
}

/** How a track list's column headings sort it, kept while the streamer is on other pages (`key` names the list). */
export function useTrackSort(key: string): TrackSortChoice {
  const [value, set] = useKept<TrackSort | null>(`sort:${key}`, null);
  return { value, set };
}

export const PlaylistArt = ({
  playlist,
  size,
  iconSize,
}: {
  playlist: Pick<MusicPlaylist, "name" | "artwork">;
  size: number;
  iconSize?: "sm" | "xl";
}): ReactElement => <Artwork src={playlist.artwork} of={playlist.name} size={size} icon="list" iconSize={iconSize} />;

// ---------- what an album, an artist or a folder can do ----------

/** Play, Play next, Add to queue, Add to playlist. `words` is for the messages: "Evening Light". */
export function SelectionButtons({ selection, words }: { selection: MusicSelection; words: string }): ReactElement {
  const { play, queue } = useMusicActions();
  return (
    <div className="row wrap mus-buttons">
      <Button label="Play" icon="play" variant="primary" onClick={() => void play(selection, words)} />
      <Button label="Play next" onClick={() => void queue(selection, words, true)} />
      <Button label="Add to queue" onClick={() => void queue(selection, words)} />
      <AddToPlaylistButton selection={selection} name={words} />
    </div>
  );
}
