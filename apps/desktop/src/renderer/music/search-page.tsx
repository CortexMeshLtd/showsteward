/** S-M07: one search over folders and Plex. What was looked for stays while the streamer is on other pages. */
import { useState, type ReactElement, type ReactNode } from "react";
import type { MethodResult, AppContract } from "@showsteward/protocol";
import { Button, EmptyState, Icon } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useAnswer, useKept } from "./library.js";
import { albumHref, artistHref, countWords, lastsWords, numberWords, playlistHref, providersWords, sameTrack, trackKey } from "./music-format.js";
import { PageHead, PlaylistArt, SearchBox, SourceChoice, Trouble, useRested, useTrackSort, Waiting, type SourceFilter } from "./page-parts.js";
import { Artwork, cutTitle, Matched, SourceChip, TrackRow, TrackTable, useNowPlaying, type TrackColumns } from "./shared.js";
import { sortedRows } from "./track-list.js";

type Found = MethodResult<AppContract, "musicLibrary.search">;

/** The tracks shown before "Show more". */
const FIRST_TRACKS = 8;

/** Tracks found: ticks, Title, Artist, Album, source, label and time, each heading sorting them (UX-087, UX-094). */
const FOUND: Partial<TrackColumns> = { ticks: true };

export function SearchPage(): ReactElement {
  const bridge = useBridge();
  const [text, setText] = useKept("search:text", "");
  const [source, setSource] = useKept<SourceFilter>("search:source", "all");
  const [streamOnly, setStreamOnly] = useKept("search:stream", false);
  const query = useRested(text).trim();
  const answer = useAnswer<(Found & { query: string }) | null>(JSON.stringify([query, source, streamOnly]), async () =>
    query === "" ? null : { ...(await bridge.request("musicLibrary.search", { query, source, streamOnly })), query },
  );
  const found = text.trim() === "" ? null : answer.value;
  const count = found ? found.totals.tracks + found.totals.albums + found.totals.artists + found.totals.playlists : 0;

  return (
    <div className="stack-lg">
      <PageHead crumb="Search" title="Search" text="Searches your folders and your Plex libraries together." />
      <div className="col">
        <SearchBox label="Search your music" placeholder="A track, an artist, an album or a playlist" value={text} onChange={setText} focus />
        <div className="row wrap">
          <span className="label" aria-hidden="true">
            Source
          </span>
          <SourceChoice value={source} onChange={setSource} icons />
          {/* A tick box with the words, so off and on read apart at a glance (UX-144). */}
          <label className="check small mus-label-gap">
            <input type="checkbox" className="box" checked={streamOnly} onChange={(event) => setStreamOnly(event.currentTarget.checked)} />
            Only tracks that play on stream
          </label>
          <span className="spacer" />
          <span className="small muted" role="status">
            {found ? `${countWords(count, "result")} for "${found.query}"` : ""}
          </span>
        </div>
      </div>
      {answer.error && text.trim() !== "" ? (
        <Trouble title="The search did not work" text={answer.error} onAgain={answer.reload} />
      ) : found ? (
        count === 0 ? (
          <NoResults query={found.query} filtered={source !== "all" || streamOnly} onAll={() => (setSource("all"), setStreamOnly(false))} note={found.note} />
        ) : (
          <Results key={found.query} found={found} query={found.query} />
        )
      ) : text.trim() !== "" ? (
        <Waiting text="Searching…" />
      ) : (
        <EmptyState icon="search" title="What are you looking for?" text="Type part of a track, an artist, an album or a playlist." />
      )}
    </div>
  );
}

function NoResults({ query, filtered, onAll, note }: { query: string; filtered: boolean; onAll: () => void; note: string | null }): ReactElement {
  return (
    <EmptyState
      icon="search"
      title={`Nothing found for "${query}"`}
      asWritten
      text={[filtered ? "It may be in music these filters leave out." : "Check the spelling, or try fewer words.", note].filter(Boolean).join(" ")}
      action={filtered ? <Button label="Search all of it" onClick={onAll} /> : undefined}
    />
  );
}

function Results({ found, query }: { found: Found; query: string }): ReactElement {
  const now = useNowPlaying();
  const sort = useTrackSort("search");
  const { totals } = found;
  // A long list of tracks would push the albums, artists and playlists out of sight.
  const [all, setAll] = useState(false);
  const sorted = sortedRows(found.tracks, (track) => track, sort.value);
  const tracks = all || sorted.length <= FIRST_TRACKS + 2 ? sorted : sorted.slice(0, FIRST_TRACKS);
  return (
    <>
      {found.tracks.length > 0 && (
        <section aria-labelledby="mus-f-tracks">
          <h2 id="mus-f-tracks" className="sec-title mus-part">
            {`Tracks · ${numberWords(totals.tracks)}`}
          </h2>
          <TrackTable
            label="Tracks found"
            count={tracks.length}
            itemKey={(i) => (tracks[i] ? trackKey(tracks[i]) : null)}
            trackAt={(i) => tracks[i]}
            columns={FOUND}
            sort={sort}
            drawAll
          >
            {(i, tab, tick) => <TrackRow track={tracks[i]!} tick={tick} query={query} playing={sameTrack(tracks[i], now)} tab={tab} />}
          </TrackTable>
          {tracks.length < found.tracks.length ? (
            <div className="mus-under">
              <Button label={`Show ${numberWords(found.tracks.length - tracks.length)} more`} size="sm" variant="ghost" onClick={() => setAll(true)} />
            </div>
          ) : (
            <More shown={found.tracks.length} of={totals.tracks} what="tracks" />
          )}
        </section>
      )}
      <div className="grid g3 mus-found">
        {found.albums.length > 0 && (
          <Group title="Albums" total={totals.albums} shown={found.albums.length} what="albums">
            {found.albums.map((a) => (
              <a key={a.id} className="item hover" href={albumHref(a.id)}>
                <Artwork src={a.artwork} of={a.title} size={40} />
                <span className="grow">
                  <span className="t truncate" {...cutTitle(a.title)}>
                    <Matched text={a.title} query={query} />
                  </span>
                  <span className="s truncate" {...cutTitle(`${a.artist} · ${countWords(a.count, "track")}`)}>
                    <Matched text={a.artist} query={query} />
                    {` · ${countWords(a.count, "track")}`}
                  </span>
                </span>
                <SourceChip provider={a.provider} />
              </a>
            ))}
          </Group>
        )}
        {found.artists.length > 0 && (
          <Group title="Artists" total={totals.artists} shown={found.artists.length} what="artists">
            {found.artists.map((a) => (
              <a key={a.id} className="item hover" href={artistHref(a.id)}>
                <Artwork src={a.artwork} of={a.name} size={40} round />
                <span className="grow">
                  <span className="t truncate" {...cutTitle(a.name)}>
                    <Matched text={a.name} query={query} />
                  </span>
                  <span className="s truncate">{`${countWords(a.albums, "album")} · ${countWords(a.tracks, "track")} · ${providersWords(a.providers)}`}</span>
                </span>
              </a>
            ))}
          </Group>
        )}
        {found.playlists.length > 0 && (
          <Group title="Playlists" total={totals.playlists} shown={found.playlists.length} what="playlists">
            {found.playlists.map((p) => (
              <a key={p.id} className="item hover" href={playlistHref(p.id)}>
                <PlaylistArt playlist={p} size={40} iconSize="sm" />
                <span className="grow">
                  <span className="t truncate" {...cutTitle(p.name)}>
                    <Matched text={p.name} query={query} />
                  </span>
                  <span className="s truncate">{`${countWords(p.count, "track")} · ${lastsWords(p.durationMs)}`}</span>
                </span>
              </a>
            ))}
          </Group>
        )}
      </div>
      {found.note && (
        <p className="small dim">
          <Icon name="info" size="sm" /> {found.note}
        </p>
      )}
    </>
  );
}

function Group({ title, total, shown, what, children }: { title: string; total: number; shown: number; what: string; children: ReactNode }): ReactElement {
  return (
    <section aria-label={title}>
      <h2 className="sec-title mus-part">{`${title} · ${numberWords(total)}`}</h2>
      <div className="card list mus-rows">{children}</div>
      <More shown={shown} of={total} what={what} />
    </section>
  );
}

const More = ({ shown, of, what }: { shown: number; of: number; what: string }): ReactElement | null =>
  of > shown ? (
    <p className="small dim mus-under">{`Showing the first ${numberWords(shown)} of ${numberWords(of)} ${what}. Add a word to narrow it down.`}</p>
  ) : null;
