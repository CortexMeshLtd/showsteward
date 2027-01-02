/**
 * The Music icon and its panel (D-63, decision 95): the song and the place in it, the buttons, how loud it is on stream
 * and for the streamer, Send music to stream, then what is up next, the playlists or a search, and Open library, which
 * leaves the panel open (decision 108). Its
 * parts are the Music panel's (music-player.tsx) and the library's own (music/), so they say and do the same here.
 */
import { useId, useState, type ReactElement, type ReactNode } from "react";
import { Button, Icon, RailItem, RailPanel, Segmented, spell, Switch, useRailPanel } from "@showsteward/ui";
import type { MusicSelection, MusicTrack } from "@showsteward/protocol";
import type { ConnectionState } from "../../../bridge/api.js";
import { useBridge, useTopic } from "../../bridge.js";
import { useMusicActions } from "../../music/actions.js";
import { LevelSlider, LEVELS, type Levels, type Output } from "../../music/levels.js";
import { LibraryProvider, useAnswer } from "../../music/library.js";
import { useMusicLive } from "../../music/live.js";
import { countWords, keyOf } from "../../music/music-format.js";
import { PlaylistArt, SearchBox, useRested } from "../../music/page-parts.js";
import { Artwork, lengthWords } from "../../music/shared.js";
import { useMusicTopic } from "../../music/topics.js";
import { useSetupLink } from "../../setup/setup-links.js";
import { ModeButtons, MusicNotes, PositionRow, titles, useMusicPlayer } from "../music-player.js";
import { musicByPanic } from "../panic-format.js";
import { musicLook, notReaching } from "./icons-format.js";
import { MusicIcon } from "./music-icon.js";
import type { ToolProps } from "./tool.js";

const TABS = ["next", "playlists", "search"] as const;
type Tab = (typeof TABS)[number];

/** Rows a list shows: the Studio has the rest. */
const SHOWN = 50;

export function MusicTool({ data: { connection }, music: { state, routing } }: ToolProps): ReactElement {
  const panel = useRailPanel("music");
  const bridge = useBridge();
  const setUp = useSetupLink();
  // Where it was left, for as long as the window is open.
  const [tab, setTab] = useState<Tab>("next");
  const look = musicLook(state, routing, connection === "connected");
  const some = state?.hasMusic === true || state?.track != null;
  return (
    <>
      <RailItem label={look.label} asWritten icon="music" panel={panel}>
        <MusicIcon state={state} look={look} />
      </RailItem>
      <RailPanel
        panel={panel}
        title="Music"
        icon="music"
        width={364}
        height={some ? 560 : undefined}
        className="rail-music-panel"
        footer={some && <Button label="Open library" icon="disc" size="sm" className="grow" onClick={() => void bridge.windows.open("studio", "#music")} />}
      >
        {some ? (
          <MusicBody connection={connection} problem={notReaching(state, routing)} tab={tab} onTab={setTab} />
        ) : (
          <div className="rail-pad col">
            <b>{state ? "No music yet" : "One moment…"}</b>
            {state && (
              <>
                <p className="small muted">Choose a folder or connect Plex.</p>
                <Button
                  label="Add music"
                  size="sm"
                  onClick={() => {
                    panel.close("done");
                    setUp("music", "#music/sources");
                  }}
                />
              </>
            )}
          </div>
        )}
      </RailPanel>
    </>
  );
}

function MusicBody({
  connection,
  problem,
  tab,
  onTab,
}: {
  connection: ConnectionState | null;
  problem: string | null;
  tab: Tab;
  onTab: (tab: Tab) => void;
}): ReactElement {
  const bridge = useBridge();
  const player = useMusicPlayer(connection);
  const { state } = player;
  const panic = musicByPanic(useTopic("panic.state"));
  const send = useId();
  if (!state)
    return (
      <p className="small muted rail-note" role="status">
        {player.live.problem ?? "One moment…"}
      </p>
    );
  const { title, under } = titles(state);
  const sendToStream = (on: boolean): void =>
    void player.act("That was not changed", async () => {
      await bridge.request("music.setMode", { sendToStream: on });
      await player.live.refresh();
    });
  return (
    <>
      <div className="rail-pad rail-player">
        <div className="row rail-now">
          <Artwork
            src={state.track?.artwork}
            of={state.track?.album ?? state.track?.title ?? ""}
            tone={state.track ? undefined : "none"}
            size={58}
            icon="music"
          />
          <span className="grow">
            <b className="truncate" title={title} data-track-title="">
              {title}
            </b>
            <span className="small muted truncate">{state.track ? state.track.artist : under}</span>
          </span>
        </div>
        <PositionRow player={player} state={state} />
        <ModeButtons player={player} state={state} />
        <VolumeRow levels={player.levels} output="stream" word="Stream" off={!state.sendToStream} />
        <VolumeRow levels={player.levels} output="listen" word="You" />
        <div className="row rail-send">
          <label className="grow" htmlFor={send}>
            Send music to stream
          </label>
          <Switch id={send} on={state.sendToStream} disabled={!player.connected} onChange={sendToStream} />
        </div>
        <MusicNotes state={state}>
          {panic && (
            <span className="small muted">
              <Icon name="volumeoff" size="sm" /> {panic}
            </span>
          )}
          {problem && (
            <span className="small music-problem">
              <Icon name="alert" size="sm" /> {problem}
            </span>
          )}
        </MusicNotes>
        <Segmented
          label="Show"
          className="rail-seg"
          value={TABS.indexOf(tab)}
          options={[{ label: "Up next" }, { label: "Playlists" }, { label: "Search" }]}
          onChange={(i) => onTab(TABS[i]!)}
        />
      </div>
      <LibraryProvider connection={connection}>
        {tab === "next" ? (
          <UpNext connection={connection} />
        ) : tab === "playlists" ? (
          <Playlists connected={player.connected} />
        ) : (
          <Search connected={player.connected} />
        )}
      </LibraryProvider>
    </>
  );
}

/** One volume. "You" is the Listen volume, in the panel's own words. `off`: nothing goes there. */
function VolumeRow({ levels, output, word, off = false }: { levels: Levels; output: Output; word: string; off?: boolean }): ReactElement {
  const id = useId();
  const look = LEVELS[output];
  return (
    <div className="rail-volume" title={look.title} data-output={output}>
      <Icon name={look.icon} size="sm" />
      <span id={id}>
        {word}
        <span className="sr-only"> volume</span>
      </span>
      <LevelSlider levels={off ? { ...levels, disabled: true } : levels} output={output} names={{ "aria-labelledby": id, "aria-describedby": undefined }} />
    </div>
  );
}

// ---------- the three lists ----------

function Row({
  art,
  name,
  under,
  length,
  play,
  off,
  why,
}: {
  art: ReactNode;
  name: string;
  under: string;
  length?: string;
  play: () => void;
  off: boolean;
  why?: string;
}): ReactElement {
  return (
    <li className="rail-row">
      {art}
      <span className="grow">
        <b className="truncate" title={name}>
          {name}
        </b>
        <small className="truncate">{under}</small>
      </span>
      {length && <span className="num muted small">{length}</span>}
      <Button label={`Play ${name}`} title={why ?? `Play ${name}`} asWritten icon="play" iconOnly size="sm" variant="ghost" disabled={off} onClick={play} />
    </li>
  );
}

function TrackRows({ tracks, label, connected }: { tracks: readonly { key: string; track: MusicTrack }[]; label: string; connected: boolean }): ReactElement {
  const { play } = useMusicActions();
  return (
    <ul className="rail-list" aria-label={label}>
      {tracks.slice(0, SHOWN).map(({ key, track }) => (
        <Row
          key={key}
          art={<Artwork src={track.artwork} of={track.album ?? track.title} size={30} />}
          name={track.title}
          under={track.artist || "Unknown artist"}
          length={lengthWords(track.durationMs)}
          play={() => void play({ kind: "tracks", tracks: [keyOf(track)] }, track.title)}
          off={!connected || !track.available}
          why={track.available ? undefined : (track.why ?? "Can't be played now")}
        />
      ))}
    </ul>
  );
}

const Note = ({ children }: { children: ReactNode }): ReactElement => (
  <p className="small muted rail-note" role="status">
    {children}
  </p>
);

function UpNext({ connection }: { connection: ConnectionState | null }): ReactElement {
  const live = useMusicLive("music.queue", connection);
  const items = live.value?.items ?? [];
  if (items.length === 0) return <Note>{live.value ? live.value.afterwards || "Nothing is up next." : (live.problem ?? "One moment…")}</Note>;
  return (
    <>
      <TrackRows tracks={items} label="Up next" connected={live.connected} />
      {items.length > SHOWN && <Note>{`And ${countWords(items.length - SHOWN, "more song")}, in the library.`}</Note>}
    </>
  );
}

function Playlists({ connected }: { connected: boolean }): ReactElement {
  const bridge = useBridge();
  const { play } = useMusicActions();
  const playlists = useMusicTopic("music.playlists")?.playlists;
  const favourites = useAnswer("favourites:count", async () => (await bridge.request("musicLibrary.favourites", { limit: 1 })).total);
  if (!playlists) return <Note>One moment…</Note>;
  const start = (selection: MusicSelection, name: string): void => void play(selection, name);
  const liked = favourites.value ?? 0;
  return (
    <ul className="rail-list" aria-label="Playlists">
      {playlists.map((p) => (
        <Row
          key={p.id}
          art={<PlaylistArt playlist={p} size={30} iconSize="sm" />}
          name={p.name}
          under={countWords(p.count, "song")}
          play={() => start({ kind: "playlist", id: p.id }, p.name)}
          off={!connected || p.count === 0}
        />
      ))}
      <Row
        art={
          <span className="mus-art a6 rail-row-art" aria-hidden="true">
            <Icon name="star" size="sm" />
          </span>
        }
        name={spell("Favourites")}
        under={favourites.value === null ? "" : countWords(liked, "song")}
        play={() => start({ kind: "favourites" }, spell("Favourites"))}
        off={!connected || liked === 0}
      />
    </ul>
  );
}

function Search({ connected }: { connected: boolean }): ReactElement {
  const bridge = useBridge();
  const [typed, setTyped] = useState("");
  const query = useRested(typed.trim());
  const found = useAnswer(`search:${query}`, async () =>
    query === "" ? null : bridge.request("musicLibrary.search", { query, source: "all", streamOnly: false }),
  );
  const tracks = query === "" ? [] : (found.value?.tracks ?? []);
  const total = found.value?.totals.tracks ?? 0;
  return (
    <>
      <div className="rail-pad rail-find">
        <SearchBox label="Search your music" placeholder="Search your music" value={typed} onChange={setTyped} />
      </div>
      {tracks.length > 0 && (
        <TrackRows tracks={tracks.map((track) => ({ key: `${track.provider}:${track.id}`, track }))} label="Songs found" connected={connected} />
      )}
      {query === "" ? (
        <Note>Type part of a song, an artist or an album.</Note>
      ) : found.error ? (
        <Note>{found.error}</Note>
      ) : found.ready && tracks.length === 0 ? (
        <Note>{`Nothing in your music matches "${query}".`}</Note>
      ) : (
        total > SHOWN && <Note>{`And ${countWords(total - SHOWN, "more song")}, in the library.`}</Note>
      )}
    </>
  );
}
