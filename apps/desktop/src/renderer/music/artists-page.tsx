/** S-M03: every artist, and one artist with their albums and tracks. */
import type { ReactElement } from "react";
import type { AppContract, MethodResult, MusicArtist } from "@showsteward/protocol";
import { Button, Crumbs, EmptyState } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { goneAsNull, useAnswer, useKept, usePages } from "./library.js";
import { countWords, lastsWords, numberWords, providersWords, sameTrack, trackKey } from "./music-format.js";
import {
  AlbumCover,
  ArtistCover,
  COVER_MIN,
  COVER_WORDS,
  CoverGap,
  Gone,
  ListFault,
  ListGap,
  musicCrumbs,
  PartHead,
  SelectionButtons,
  SourceChoice,
  Trouble,
  useRested,
  useTrackSort,
  Waiting,
  type SourceFilter,
} from "./page-parts.js";
import { ALBUM_COLUMN, Artwork, SourceChip, TrackRow, TrackTable, useNowPlaying, type TrackColumns } from "./shared.js";
import { sortedRows } from "./track-list.js";
import { Windowed } from "./windowed.js";

/** One artist's tracks: their name would be on every row, so the album takes its place. */
const ARTIST_TRACKS: Partial<TrackColumns> = { ticks: true, b: ALBUM_COLUMN, c: null };

/** `look`: the words in Library's search box. */
export function ArtistsPage({ look }: { look: string }): ReactElement {
  const bridge = useBridge();
  const [source, setSource] = useKept<SourceFilter>("artists:source", "all");
  const [zToA, setZToA] = useKept("artists:z-to-a", false);
  const query = useRested(look).trim();
  const artists = usePages<MusicArtist>("artists", JSON.stringify([query, source]), async (offset, limit) => {
    const page = await bridge.request("musicLibrary.artists", { source, query, offset, limit });
    return { total: page.total, items: page.artists };
  });
  const total = artists.total;
  const filtered = query !== "" || source !== "all";
  // The list comes A to Z; the other way round it is read from its end.
  const at = (i: number): number => (zToA && total !== null ? total - 1 - i : i);
  return (
    <>
      <PartHead
        title="Artists"
        text={`${total === null ? "" : `${countWords(total, "artist")}${filtered ? " found" : ""}. `}An artist with music in both a folder and Plex appears once.`}
      >
        <SourceChoice value={source} onChange={setSource} />
        <Button
          label={zToA ? "Sorted Z to A. Sort A to Z" : "Sorted A to Z. Sort Z to A"}
          title={zToA ? "Sort A to Z" : "Sort Z to A"}
          icon="sort"
          iconOnly
          variant="ghost"
          pressed={zToA}
          onClick={() => setZToA(!zToA)}
        />
      </PartHead>
      <ListGap
        store={artists}
        title="Your artists could not be shown"
        none={<NoneHere what="artists" look={query} source={source} onAll={() => setSource("all")} />}
      />
      {total !== null && total > 0 && (
        <Windowed
          count={total}
          label="Artists"
          itemKey={(i) => artists.at(at(i))?.id ?? null}
          row={{ cover: COVER_MIN, words: COVER_WORDS }}
          onSpan={(from, to) => (zToA ? artists.want(total - to, total - from) : artists.want(from, to))}
        >
          {(i, tab) => {
            const artist = artists.at(at(i));
            return artist ? <ArtistCover artist={artist} tab={tab} /> : <CoverGap round />;
          }}
        </Windowed>
      )}
      <ListFault store={artists} />
    </>
  );
}

/** A list with nothing in it: because of what is in the search box, because of its filter, or because there is no such music. */
export function NoneHere({ what, look, source, onAll }: { what: string; look: string; source: SourceFilter; onAll: () => void }): ReactElement {
  return source !== "all" ? (
    <EmptyState icon="search" title={`No ${what} found`} text="None fit this filter." action={<Button label="Show them all" onClick={onAll} />} />
  ) : look !== "" ? (
    <EmptyState icon="search" title={`No ${what} found for "${look}"`} asWritten text="Check the spelling, or try fewer words." />
  ) : (
    <EmptyState
      icon="music"
      title={`No ${what} yet`}
      text="Add a folder of music or connect Plex, and they show here."
      action={
        <a className="btn" href="#music">
          Go to Music
        </a>
      }
    />
  );
}

export function ArtistPage({ id }: { id: string }): ReactElement {
  const bridge = useBridge();
  const answer = useAnswer(id, async () => bridge.request("musicLibrary.artist", { id }).catch(goneAsNull));
  if (!answer.ready) {
    return answer.error ? <Trouble title="This artist could not be shown" text={answer.error} onAgain={answer.reload} /> : <Waiting />;
  }
  if (answer.value === null) return <Gone what="This artist" back="All artists" href="#music/artists" />;
  return <Artist key={id} page={answer.value} />;
}

type ArtistAnswer = MethodResult<AppContract, "musicLibrary.artist">;

function Artist({ page: { artist, albums, tracks } }: { page: ArtistAnswer }): ReactElement {
  const now = useNowPlaying();
  const sort = useTrackSort("artist");
  const rows = sortedRows(tracks, (track) => track, sort.value);
  const length = tracks.reduce((sum, t) => sum + t.durationMs, 0);
  return (
    <div className="stack-lg">
      <Crumbs trail={musicCrumbs(["Artists", "#music/artists"], { name: artist.name })} />
      <div className="row top mus-detail">
        <Artwork src={artist.artwork} of={artist.name} size={168} round icon="user" iconSize="xl" />
        <div className="grow col mus-detail-words">
          <h1 tabIndex={-1}>{artist.name}</h1>
          <div className="muted">
            {[countWords(artist.albums, "album"), countWords(artist.tracks, "track"), artist.tracks === tracks.length ? lastsWords(length) : null]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <div className="row wrap">
            {artist.providers.map((p) => (
              <SourceChip key={p} provider={p} />
            ))}
            <span className="sr-only">{`Music from ${providersWords(artist.providers)}`}</span>
          </div>
          <SelectionButtons selection={{ kind: "artist", id: artist.id }} words={artist.name} />
        </div>
      </div>
      {albums.length > 0 && (
        <section aria-labelledby="mus-a-albums">
          <h2 id="mus-a-albums" className="mus-part">
            Albums
          </h2>
          <div className="mus-covers">
            {albums.map((album) => (
              <AlbumCover key={album.id} album={album} />
            ))}
          </div>
        </section>
      )}
      <section aria-labelledby="mus-a-tracks">
        <div className="row mus-part">
          <h2 id="mus-a-tracks">Tracks</h2>
          <span className="small muted">{numberWords(artist.tracks)}</span>
        </div>
        <TrackTable
          label={`Tracks by ${artist.name}`}
          count={rows.length}
          itemKey={(i) => trackKey(rows[i]!)}
          trackAt={(i) => rows[i]}
          columns={ARTIST_TRACKS}
          sort={sort}
        >
          {(i, tab, tick) => <TrackRow track={rows[i]!} tick={tick} playing={sameTrack(rows[i], now)} tab={tab} />}
        </TrackTable>
        {artist.tracks > tracks.length && (
          <p className="small dim mus-under">{`Showing the first ${numberWords(tracks.length)} of ${numberWords(artist.tracks)} tracks.`}</p>
        )}
      </section>
    </div>
  );
}
