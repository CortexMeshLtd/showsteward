/** S-M04: every album, as covers or as a list, and one album, whose tracks can be ticked to act on several at once. */
import type { ReactElement } from "react";
import type { MusicAlbum, MusicTrack } from "@showsteward/protocol";
import { Chip, Icon, Segmented } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useMusicActions } from "./actions.js";
import { NoneHere } from "./artists-page.js";
import { useLabelling } from "./labelling.js";
import { goneAsNull, useAnswer, useKept, usePages } from "./library.js";
import { artistHref, countWords, folderName, keyOf, lastsWords, sameTrack, trackKey } from "./music-format.js";
import {
  AlbumCover,
  AlbumRow,
  COVER_MIN,
  COVER_WORDS,
  CoverGap,
  Crumbs,
  Gone,
  ListFault,
  ListGap,
  PageHead,
  SearchBox,
  SelectionButtons,
  SourceChoice,
  Trouble,
  useRested,
  useTrackSort,
  Waiting,
  type SourceFilter,
} from "./page-parts.js";
import { ARTIST_COLUMN, Artwork, LabelChip, LabelChoice, RowGap, SourceChip, TrackRow, TrackTable, useNowPlaying, type TrackColumns } from "./shared.js";
import { useAboutLabels } from "./setup/about-labels.js";
import { useMusicTopic } from "./topics.js";
import { sortedRows } from "./track-list.js";
import { Windowed } from "./windowed.js";

const SORTS = ["added", "title"] as const;
const VIEWS = ["covers", "list"] as const;

export function AlbumsPage(): ReactElement {
  const bridge = useBridge();
  const [filter, setFilter] = useKept("albums:filter", "");
  const [source, setSource] = useKept<SourceFilter>("albums:source", "all");
  const [sort, setSort] = useKept<(typeof SORTS)[number]>("albums:sort", "added");
  const [view, setView] = useKept<(typeof VIEWS)[number]>("albums:view", "covers");
  const query = useRested(filter).trim();
  const albums = usePages<MusicAlbum>("albums", JSON.stringify([query, source, sort]), async (offset, limit) => {
    const page = await bridge.request("musicLibrary.albums", { source, sort, query, offset, limit });
    return { total: page.total, items: page.albums };
  });
  const total = albums.total;
  const filtered = query !== "" || source !== "all";
  return (
    <>
      <PageHead
        crumb="Albums"
        title="Albums"
        text={`${total === null ? "" : `${countWords(total, "album")}${filtered ? " found" : ""}. `}Choose one to see its tracks.`}
      >
        <SearchBox label="Filter albums" placeholder="Filter albums" value={filter} onChange={setFilter} className="mus-filter" />
        <SourceChoice value={source} onChange={setSource} />
        <Segmented label="Sort" options={[{ label: "Recently added" }, { label: "A to Z" }]} value={SORTS.indexOf(sort)} onChange={(i) => setSort(SORTS[i]!)} />
        {/* UX-088: a list, one row an album, for a big library. */}
        <Segmented
          label="Show as"
          className="mus-view"
          options={[
            { label: <Icon name="grid" size="sm" label="Covers" />, tooltip: "Covers" },
            { label: <Icon name="list" size="sm" label="List" />, tooltip: "List" },
          ]}
          value={VIEWS.indexOf(view)}
          onChange={(i) => setView(VIEWS[i]!)}
        />
      </PageHead>
      <ListGap
        store={albums}
        title="Your albums could not be shown"
        none={<NoneHere what="albums" filtered={filtered} onAll={() => (setFilter(""), setSource("all"))} />}
      />
      {total !== null && total > 0 && (
        <>
          {view === "covers" ? (
            <Windowed
              count={total}
              label="Albums"
              itemKey={(i) => albums.at(i)?.id ?? null}
              row={{ cover: COVER_MIN, words: COVER_WORDS }}
              onSpan={(from, to) => albums.want(from, to)}
            >
              {(i, tab) => {
                const album = albums.at(i);
                return album ? <AlbumCover album={album} tab={tab} /> : <CoverGap />;
              }}
            </Windowed>
          ) : (
            <div className="card mus-rows mus-album-list">
              <Windowed count={total} label="Albums" itemKey={(i) => albums.at(i)?.id ?? null} row="track" onSpan={(from, to) => albums.want(from, to)}>
                {(i, tab) => {
                  const album = albums.at(i);
                  return album ? <AlbumRow album={album} tab={tab} /> : <RowGap />;
                }}
              </Windowed>
            </div>
          )}
          <ListFault store={albums} />
          <p className="small dim mus-foot">An album takes its label from the folder or Plex library it lives in.</p>
        </>
      )}
    </>
  );
}

export function AlbumPage({ id }: { id: string }): ReactElement {
  const bridge = useBridge();
  const answer = useAnswer(id, async () => bridge.request("musicLibrary.album", { id }).catch(goneAsNull));
  if (!answer.ready) {
    return answer.error ? <Trouble title="This album could not be shown" text={answer.error} onAgain={answer.reload} /> : <Waiting />;
  }
  if (answer.value === null) return <Gone what="This album" back="All albums" href="#music/albums" />;
  return <Album key={id} page={answer.value} />;
}

type AlbumAnswer = { album: MusicAlbum; where: string; format: string | null; tracks: { number: number | null; track: MusicTrack }[] };

function Album({ page: { album, where, format, tracks } }: { page: AlbumAnswer }): ReactElement {
  const { play } = useMusicActions();
  const { relabel, note } = useLabelling();
  const [about, aboutDialog] = useAboutLabels();
  const now = useNowPlaying();
  const sources = useMusicTopic("music.sources")?.sources;
  // An album can be in more than one folder: the label is changed for the one its first track is in.
  const source = sources?.find((s) => s.id === tracks[0]?.track.source);
  const sort = useTrackSort("album");
  const rows = sortedRows(
    tracks,
    (row) => row.track,
    sort.value,
    (row, by) => (by === "number" ? row.number : undefined),
  );
  // Various artists: whose each one is.
  const columns: Partial<TrackColumns> = {
    ticks: true,
    num: "number",
    art: false,
    b: tracks.some(({ track }) => track.artist !== album.artist) ? ARTIST_COLUMN : null,
    c: null,
    source: false,
  };

  return (
    <div className="col mus-detail-page">
      {aboutDialog}
      <Crumbs parts={[["Music", "#music"], ["Albums", "#music/albums"], { name: album.title }]} />
      <div className="row top mus-detail">
        <Artwork src={album.artwork} of={album.title} size={168} icon="disc" iconSize="xl" />
        <div className="grow col mus-detail-words">
          <h1>{album.title}</h1>
          <div className="muted">
            {album.artistId ? <a href={artistHref(album.artistId)}>{album.artist || "Unknown artist"}</a> : album.artist || "Unknown artist"}
            {["", album.year, countWords(album.count, "track"), lastsWords(album.durationMs)].filter((part) => part !== null).join(" · ")}
          </div>
          <div className="row wrap">
            <SourceChip provider={album.provider} {...(album.provider === "local" && where ? { path: where } : { detail: where })} />
            {source ? (
              <LabelChoice
                id="album-label"
                name={folderName(source.name)}
                label={source.label}
                onLabel={(label) => relabel(source, "", label)}
                note={note(source)}
                onAbout={about}
              />
            ) : (
              <LabelChip label={album.label} />
            )}
            {format && <Chip>{format}</Chip>}
          </div>
          <SelectionButtons selection={{ kind: "album", id: album.id }} words={album.title} />
        </div>
      </div>
      <TrackTable
        label={`Tracks on ${album.title}`}
        count={rows.length}
        itemKey={(i) => trackKey(rows[i]!.track)}
        trackAt={(i) => rows[i]?.track}
        columns={columns}
        sort={sort}
      >
        {(i, tab, tick) => {
          const { number, track } = rows[i]!;
          return (
            <TrackRow
              track={track}
              tick={tick}
              number={String(number ?? tracks.indexOf(rows[i]!) + 1)}
              playing={sameTrack(track, now)}
              tab={tab}
              onPlay={() => void play({ kind: "album", id: album.id }, album.title, { startAt: keyOf(track) })}
            />
          );
        }}
      </TrackTable>
    </div>
  );
}
