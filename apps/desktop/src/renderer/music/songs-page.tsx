/**
 * S-M01: Library's first part. What was played lately, then every song; what was looked for instead while the search box has
 * words. S-M14 before there is any music. Its last part is the music on Plex alone.
 */
import { useEffect, type ReactElement, type ReactNode } from "react";
import { MUSIC_LIMITS, type MusicTrack } from "@showsteward/protocol";
import { Button, EmptyState, Icon, Tooltip } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useMusicActions } from "./actions.js";
import { useAddFolder } from "./add-folder.js";
import { useKept, useLibrary, usePages, type MusicOverview } from "./library.js";
import { artistLine, countWords, keyOf, numberWords, sameTrack, trackKey } from "./music-format.js";
import { ListFault, ListGap, PartHead, SourceChoice, Trouble, Waiting, type SourceFilter } from "./page-parts.js";
import { SearchResults } from "./search-results.js";
import { Artwork, cutTitle, RowGap, TrackRow, TrackTable, useMusicState, useNowPlaying, type TrackColumns } from "./shared.js";
import { StreamBanner } from "./stream-banner.js";
import { useMusicTopic } from "./topics.js";

export function SongsPage({ look }: { look: string }): ReactElement {
  const { overview, overviewError, reloadOverview } = useLibrary();
  const state = useMusicState({ tick: false });
  const sources = useMusicTopic("music.sources")?.sources;
  // "Played lately" follows the player: a track that ends, or another one chosen.
  const playing = state?.track ? `${state.track.provider}:${state.track.id}` : null;
  useEffect(() => {
    if (playing !== null) void reloadOverview();
  }, [playing, reloadOverview]);

  if (!overview)
    return overviewError ? <Trouble title="Your music could not be shown" text={overviewError} onAgain={() => void reloadOverview()} /> : <Waiting />;
  const any = sources ? sources.some((s) => s.provider === "local" || s.provider === "plex") : overview.folders + overview.plexLibraries > 0;
  if (!any && overview.tracks === 0) return <EmptyLibrary />;
  if (look.trim() !== "") return <SearchResults text={look} />;
  return (
    <div className="stack-lg">
      <StreamBanner state={state} />
      <MissingLine missing={overview.missing} />
      <PlayedLately tracks={overview.recentlyPlayed} />
      <Songs overview={overview} />
    </div>
  );
}

/** One row of covers, as many as fit. Pressing one plays it. */
function PlayedLately({ tracks }: { tracks: readonly MusicTrack[] }): ReactElement | null {
  const { play } = useMusicActions();
  if (tracks.length === 0) return null;
  return (
    <section aria-labelledby="mus-played">
      <h2 id="mus-played" className="sec-title mus-part">
        Played lately
      </h2>
      <div className="mus-covers mus-lately" role="list" aria-labelledby="mus-played">
        {tracks.map((track, i) => (
          <div role="listitem" key={`${trackKey(track)}:${i}`}>
            <Tooltip text={`${track.title} · ${artistLine(track)}`} asWritten>
              <button
                type="button"
                className="mus-cover"
                aria-label={`Play ${track.title}`}
                onClick={() => void play({ kind: "tracks", tracks: [keyOf(track)] }, track.title)}
              >
                <span className="mus-cover-art">
                  <Artwork src={track.artwork} of={track.album || track.title} size="fill" icon="music" iconSize="lg" />
                  <span className="mus-lately-play" aria-hidden="true">
                    <Icon name="play" />
                  </span>
                </span>
                <b className="truncate" {...cutTitle(track.title)}>
                  {track.title}
                </b>
                <span className="truncate" {...cutTitle(track.artist || "Unknown artist")}>
                  {track.artist || "Unknown artist"}
                </span>
              </button>
            </Tooltip>
          </div>
        ))}
      </div>
    </section>
  );
}

const SONGS: Partial<TrackColumns> = { ticks: true };

/** Every track, A to Z. */
function Songs({ overview }: { overview: MusicOverview }): ReactElement {
  const [source, setSource] = useKept<SourceFilter>("songs:source", "all");
  const { excluded, notForStreamTracks: quiet } = overview;
  return (
    <section aria-label="Songs">
      <PartHead
        title="Songs"
        text={
          <>
            {`${numberWords(overview.localTracks)} on this computer`}
            {overview.plexLibraries > 0 && ` · ${numberWords(overview.plexTracks)} on Plex`}
            {quiet > 0 && (
              <>
                {" · "}
                <a href="#music/sources">{`${numberWords(quiet)} not played on stream`}</a>
              </>
            )}
            {excluded > 0 && (
              <>
                {" · "}
                <a href="#music/excluded">{`${numberWords(excluded)} excluded`}</a>
              </>
            )}
          </>
        }
      >
        <SourceChoice value={source} onChange={setSource} />
      </PartHead>
      <SongList
        kept="songs"
        source={source}
        label="Songs"
        none={
          source === "all" ? (
            <EmptyState icon="music" title="No songs yet" text="They show here once your folders or Plex libraries have been read." />
          ) : (
            <EmptyState
              icon="search"
              title="No songs found"
              text="None fit this filter."
              action={<Button label="Show them all" onClick={() => setSource("all")} />}
            />
          )
        }
      />
    </section>
  );
}

/** Library's Plex: the music on the streamer's server, to browse and play. Which libraries, and their labels, are on S-M08. */
export function PlexMusicPage(): ReactElement {
  const { overview, overviewError, reloadOverview } = useLibrary();
  const libraries = useMusicTopic("music.sources")?.sources.filter((s) => s.provider === "plex");
  const plex = useMusicTopic("plex.state");
  if (!overview || !libraries)
    return overviewError ? <Trouble title="Your Plex music could not be shown" text={overviewError} onAgain={() => void reloadOverview()} /> : <Waiting />;
  if (libraries.length === 0) {
    const connected = plex?.account.status === "signed-in" && plex.server !== null;
    return (
      <EmptyState
        icon="disc"
        title={connected ? "No Plex libraries are included yet" : "Plex isn't connected"}
        text={
          connected ? "Choose which of your music libraries ShowSteward plays." : "Connect your Plex server, and the music on it is here to browse and play."
        }
        action={
          <a className="btn primary" href={connected ? "#music/plex" : "#music/connect-plex"}>
            {connected ? "Choose libraries" : "Connect Plex"}
          </a>
        }
      />
    );
  }
  const away =
    plex?.account.status === "needs-sign-in" ? "You were signed out of Plex." : plex?.server?.connection === "offline" ? "Your Plex server is offline." : null;
  return (
    <section aria-label="Plex">
      {away && (
        <div className="banner mus-missing-line" role="status">
          <Icon name="alert" />
          <div className="grow">
            <b>{away}</b> <span>Its tracks are skipped until it's back.</span>
          </div>
          <a className="btn sm" href="#music/plex">
            Show me
          </a>
        </div>
      )}
      <PartHead title="Plex" text={`${countWords(overview.plexTracks, "track")} in ${listWords(libraries.map((l) => l.name))}`} />
      <SongList
        kept="plex"
        source="plex"
        label="Songs on Plex"
        none={<EmptyState icon="music" title="No songs yet" text="They show here once your Plex libraries have been read." />}
      />
    </section>
  );
}

/** "Music", "Music and Late-night lo-fi". */
const listWords = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The tracks of a source, A to Z, read a page at a time and kept under `kept`. `none`: when there are none. */
function SongList({ kept, source, label, none }: { kept: string; source: SourceFilter; label: string; none: ReactNode }): ReactElement {
  const bridge = useBridge();
  const now = useNowPlaying();
  const songs = usePages<MusicTrack>(kept, source, async (offset, limit) => {
    const page = await bridge.request("musicLibrary.songs", { source, offset, limit });
    return { total: page.total, items: page.tracks };
  });
  const { total } = songs;
  return (
    <>
      <ListGap store={songs} title="Your songs could not be shown" none={none} />
      {total !== null && total > 0 && (
        <TrackTable
          label={label}
          count={total}
          itemKey={(i) => {
            const track = songs.at(i);
            return track ? trackKey(track) : null;
          }}
          trackAt={(i) => songs.at(i)}
          columns={SONGS}
          onSpan={(from, to) => songs.want(from, to)}
          wantAll={() => songs.want(0, Math.min(total, MUSIC_LIMITS.selection))}
        >
          {(i, tab, tick) => {
            const track = songs.at(i);
            return track ? <TrackRow track={track} tick={tick} playing={sameTrack(track, now)} tab={tab} /> : <RowGap />;
          }}
        </TrackTable>
      )}
      <ListFault store={songs} />
    </>
  );
}

/** UX-036: tracks whose files can't be found, said where the streamer starts, one line, with the way to them (S-M15). */
function MissingLine({ missing }: { missing: number }): ReactElement | null {
  if (missing <= 0) return null;
  return (
    <div className="banner mus-missing-line">
      <Icon name="alert" />
      <div className="grow">
        <b>{`${countWords(missing, "track")} can't be found.`}</b> <span>They're skipped until their files are back.</span>
      </div>
      <a className="btn sm" href="#music/missing">
        Find them
      </a>
    </div>
  );
}

/** S-M14. */
function EmptyLibrary(): ReactElement {
  const [addFolder, dialog] = useAddFolder();
  return (
    <div className="col mus-empty">
      <EmptyState
        icon="music"
        title="No music yet"
        text="Add a folder of music from this computer, or connect your Plex server. ShowSteward plays it on your stream and in your headphones."
      />
      <div className="grid g2 mus-ways">
        <div className="card col">
          <div className="row">
            <Icon name="folder" size="lg" />
            <h2>A folder on this computer</h2>
          </div>
          <p className="muted small">MP3, FLAC, WAV, Ogg, Opus and M4A files. New files are picked up as you add them.</p>
          <span className="spacer" />
          <Button label="Add a folder" variant="primary" onClick={addFolder} />
        </div>
        <div className="card col">
          <div className="row">
            <Icon name="disc" size="lg" />
            <h2>Your Plex server</h2>
          </div>
          <p className="muted small">Sign in by approving a code in your browser, then choose your music libraries.</p>
          <span className="spacer" />
          <a className="btn" href="#music/connect-plex">
            Connect Plex
          </a>
        </div>
      </div>
      <p className="small dim mus-empty-note">
        Using Epidemic Sound? Use the <a href="#music/web">web player</a>, or download your tracks into a folder and add that folder. Playing music in another
        app, such as Spotify? Add the app under <a href="#music/sources">Sources</a>.
      </p>
      {dialog}
    </div>
  );
}
