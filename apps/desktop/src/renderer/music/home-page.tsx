/** S-M01, the music library's first page, and S-M14 before there is any music. */
import { useEffect, useState, type ReactElement } from "react";
import type { MusicPlaylist, MusicStateView } from "@showsteward/protocol";
import { Button, Chip, EmptyState, Icon, Switch, useBusy, useToaster, spell } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { musicFailure } from "./failure.js";
import { missingSourceText, silentScenes } from "./setup/settings-format.js";
import { useMusicActions } from "./actions.js";
import { useAddFolder } from "./add-folder.js";
import { useLibrary, type MusicOverview } from "./library.js";
import { countWords, lastsWords, numberWords, playlistHref, sameTrack } from "./music-format.js";
import { AlbumCover, PageHead, PlaylistArt, Trouble, Waiting } from "./page-parts.js";
import { cutTitle, TrackRow, useMusicState, useNowPlaying } from "./shared.js";
import { useMusicConnected, useMusicTopic } from "./topics.js";

export function HomePage(): ReactElement {
  const { overview, overviewError, reloadOverview } = useLibrary();
  const state = useMusicState({ tick: false });
  const sources = useMusicTopic("music.sources")?.sources;
  // "Recently played" follows the player: a track that ends, or another one chosen.
  const playing = state?.track ? `${state.track.provider}:${state.track.id}` : null;
  useEffect(() => {
    if (playing !== null) void reloadOverview();
  }, [playing, reloadOverview]);

  if (!overview)
    return overviewError ? <Trouble title="Your music could not be shown" text={overviewError} onAgain={() => void reloadOverview()} /> : <Waiting />;
  const any = sources ? sources.some((s) => s.provider === "local" || s.provider === "plex") : overview.folders + overview.plexLibraries > 0;
  return any || overview.tracks > 0 ? <FullHome overview={overview} state={state} /> : <EmptyLibrary />;
}

function FullHome({ overview, state }: { overview: MusicOverview; state: MusicStateView | null }): ReactElement {
  const { play } = useMusicActions();
  const [addFolder, dialog] = useAddFolder();
  const playlists = useMusicTopic("music.playlists")?.playlists ?? [];
  // The one the stream starts with, or the first with anything in it.
  const first = playlists.find((p) => p.startsWithStream) ?? playlists.find((p) => p.count > 0);
  const now = useNowPlaying();
  // The starter music is a source of its own, counted with the streamer's while it is on.
  const starter = useMusicTopic("music.sources")?.starter?.on === true ? 1 : 0;
  return (
    <div className="stack-lg">
      <PageHead title="Music" text="Everything from your folders and your Plex server, in one library.">
        <Button label="Add a folder" icon="plus" onClick={addFolder} />
        {first && (
          <Button
            label={`Play ${first.name}`}
            asWritten
            icon="play"
            variant="primary"
            onClick={() => void play({ kind: "playlist", id: first.id }, first.name)}
          />
        )}
      </PageHead>

      <StreamBanner state={state} />
      <MissingLine missing={overview.missing} />

      <div className="grid mus-tiles">
        <div className="tile">
          <span>Tracks</span>
          <b>{numberWords(overview.tracks)}</b>
          <small>{`${numberWords(overview.localTracks)} local · ${numberWords(overview.plexTracks)} on Plex`}</small>
        </div>
        <div className="tile">
          <span>Sources</span>
          <b>{numberWords(overview.folders + overview.plexLibraries + starter)}</b>
          <small>{`${countWords(overview.folders, "folder")} · ${countWords(overview.plexLibraries, "Plex library", "Plex libraries")}${starter ? " · starter music" : ""}`}</small>
        </div>
        <div className="tile">
          <span>Play on stream</span>
          <b>{numberWords(overview.streamTracks)}</b>
          <small>{`tracks, across ${countWords(overview.streamSources, "source")}`}</small>
        </div>
        <div className="tile">
          <span>Do not stream</span>
          <b>{numberWords(overview.notForStreamTracks)}</b>
          <small>
            tracks · <a href="#music/sources">review labels</a>
          </small>
        </div>
      </div>

      {overview.recentlyPlayed.length > 0 && (
        <section aria-labelledby="mus-played">
          <div className="row mus-part">
            <h2 id="mus-played">Recently played</h2>
            <span className="spacer" />
            <a className="small" href="#music/queue">
              Open the queue
            </a>
          </div>
          <div className="card list mus-rows" role="list" aria-labelledby="mus-played">
            {overview.recentlyPlayed.slice(0, 4).map((track, i) => (
              <div role="listitem" key={`${track.provider}:${track.id}:${i}`}>
                <TrackRow track={track} playing={sameTrack(track, now)} />
              </div>
            ))}
          </div>
        </section>
      )}

      {playlists.length > 0 && (
        <section aria-labelledby="mus-lists">
          <div className="row mus-part">
            <h2 id="mus-lists">Playlists</h2>
            <span className="spacer" />
            <a className="small" href="#music/playlists">
              {playlists.length > 4 ? `See all ${numberWords(playlists.length)}` : "See them all"}
            </a>
          </div>
          <div className="grid mus-tiles cards">
            {playlists.slice(0, 4).map((p) => (
              <PlaylistCard key={p.id} playlist={p} />
            ))}
          </div>
        </section>
      )}

      {overview.recentlyAdded.length > 0 && (
        <section aria-labelledby="mus-added">
          <div className="row mus-part">
            <h2 id="mus-added">Recently added</h2>
            <span className="spacer" />
            <a className="small" href="#music/albums">
              All albums
            </a>
          </div>
          <div className="mus-covers">
            {overview.recentlyAdded.slice(0, 6).map((album) => (
              <AlbumCover key={album.id} album={album} />
            ))}
          </div>
        </section>
      )}
      {dialog}
    </div>
  );
}

const PlaylistCard = ({ playlist }: { playlist: MusicPlaylist }): ReactElement => (
  <a className="card row mus-list-card" href={playlistHref(playlist.id)}>
    <PlaylistArt playlist={playlist} size={48} />
    <span className="grow">
      <b className="truncate" {...cutTitle(playlist.name)}>
        {playlist.name}
      </b>
      <span className="small muted">{`${countWords(playlist.count, "track")} · ${lastsWords(playlist.durationMs)}`}</span>
      {playlist.startsWithStream && <Chip tone="accent">Starts with stream</Chip>}
    </span>
  </a>
);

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

/** Whether viewers hear the music, and the switch for it. */
function StreamBanner({ state }: { state: MusicStateView | null }): ReactElement | null {
  const { setMode } = useMusicActions();
  const live = useMusicTopic("stream.live")?.live ?? false;
  const routing = useMusicTopic("music.routing");
  const connected = useMusicConnected();
  const [busy, run] = useBusy();
  const bridge = useBridge();
  const toaster = useToaster();
  const [fixing, setFixing] = useState(false);
  if (!state) return null;
  // The same action Audio routing offers (UX-027): put the source back in the scenes it was in, or the ones named.
  const putBack = async (scenes: "before" | string[]): Promise<void> => {
    setFixing(true);
    try {
      const { ok, message } = await bridge.request("music.repairSource", { scenes });
      toaster.show(
        ok
          ? { kind: "done", title: message ?? '"ShowSteward Music" is back in OBS' }
          : { kind: "problem", title: '"ShowSteward Music" was not put back', text: message ?? "Check that OBS is open, then try again." },
      );
    } catch (err) {
      toaster.show({ kind: "problem", title: '"ShowSteward Music" was not put back', text: musicFailure(err) });
    } finally {
      setFixing(false);
    }
  };
  const sounding = state.status === "playing" || state.status === "loading";
  const skips = spell(`Tracks labelled "Do not stream" are skipped while you're live.`);
  const through = `the "ShowSteward Music" source in OBS`;
  let accent = false;
  let warn = false;
  /** Put it back, and which scenes: every scene it was in, or the ones without it. */
  let repair: "before" | string[] | null = null;
  let title: string;
  let text: string;
  const missing = connected && state.sendToStream && routing ? missingSourceText(routing) : null;
  const silent = connected && state.sendToStream && routing ? silentScenes(routing) : null;
  if (!connected) {
    title = "Music on your stream";
    text = "Not known while the background service is away.";
  } else if (!state.sendToStream) {
    title = "Only you hear the music";
    text = `"Send music to stream" is off, so nothing here reaches your stream.`;
  } else if (missing) {
    // UX-027: the source is in none of the scenes, so viewers hear nothing, whatever the player says.
    warn = true;
    repair = "before";
    title = "Music can't reach your stream";
    text = missing;
  } else if (state.onStream) {
    accent = true;
    title = live ? "Playing on stream" : "Playing into OBS";
    text = live ? `You're live, and music is reaching your stream through ${through}. ${skips}` : `Music is reaching ${through}. ${skips}`;
  } else if (routing?.problem) {
    title = "Music can't reach your stream";
    text = routing.problem;
  } else if (sounding && state.track?.label === "listen-only") {
    title = "Only you hear this track";
    text = spell(`It is labelled "Do not stream".`);
  } else {
    title = "Music goes to your stream";
    text = `${live ? "You're live. " : ""}What you play here reaches your stream through ${through}. ${skips}`;
  }
  // In some scenes and not others: said, with the scenes named, whatever else the banner says.
  if (silent && !missing && routing) {
    text = `${text} ${silent}`;
    repair = routing.missingScenes;
  }
  return (
    <div className={warn ? "banner warn mus-stream" : accent ? "banner mus-stream on" : "banner mus-stream"} data-state={warn ? "missing" : undefined}>
      <Icon name={warn ? "alert" : accent || state.sendToStream ? "tv" : "headphones"} />
      <div className="grow">
        <b>{title}</b>
        <p>
          {text}
          {title === "Music can't reach your stream" && !warn && (
            <>
              {" "}
              <a href="#music/routing">Open Audio routing</a>
            </>
          )}
        </p>
      </div>
      {repair && (
        <div className="row mus-stream-actions">
          <Button label="Put it back" size="sm" variant={warn ? "primary" : "default"} busy={fixing} onClick={() => void putBack(repair)} />
          {warn && (
            <a className="btn sm ghost" href="#music/routing">
              Open Audio routing
            </a>
          )}
        </div>
      )}
      <label className="row small muted mus-send" title="Off means only you hear the music">
        Send music to stream
        <Switch
          on={state.sendToStream}
          disabled={!connected}
          aria-disabled={busy ? "true" : undefined}
          onChange={(on) => {
            if (!busy) void run(() => setMode({ sendToStream: on }));
          }}
        />
      </label>
    </div>
  );
}

/** S-M14. */
export function EmptyLibrary(): ReactElement {
  const [addFolder, dialog] = useAddFolder();
  return (
    <div className="col mus-empty">
      {/* The page's one heading, for a screen reader: the drawing has none, and an empty state is not one (UX-099). */}
      <h1 className="sr-only" tabIndex={-1}>
        Music
      </h1>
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
