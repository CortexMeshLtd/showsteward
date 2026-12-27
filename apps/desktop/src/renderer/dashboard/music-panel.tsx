/**
 * The Music panel (D-15): what is playing, the position, the buttons, the Stream and Listen volumes, and
 * the queue behind its own button (D-16, music-queue.tsx). With no music added it shows D-25's "No music
 * yet". While the panic button has the music muted or paused, a chip says so (D-38).
 *
 * It has two sizes (decision record 42), chosen by the panel's own width only (UX-041), never by the window's
 * shape. The wide one has Player and Queue tabs. The small one, under 340 px, has the track, the buttons, a thin
 * position bar and the two volumes, with "Queue 4" in its head opening the same queue as a drop-down, and Shuffle,
 * Repeat and Library in its More menu. So the queue is one click away on a portrait monitor and in a laptop window.
 */
import { useLayoutEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { MUSIC_LABEL_WORDS, MUSIC_PROVIDER_WORDS, type MusicQueue, type MusicStateView } from "@showsteward/protocol";
import { Button, Icon, Popover, Segmented, type MenuItem } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { ExcludeButton } from "../music/exclude-button.js";
import { LevelRow } from "../music/levels.js";
import { useMusicLive, type Live } from "../music/live.js";
import { Artwork, PROVIDER_ICONS } from "../music/shared.js";
import { onlyYou, REPEAT, underTitle } from "./music-format.js";
import { PlayButton, PositionRow, SkipButton, useMusicPlayer, type MusicPlayer } from "./music-player.js";
import { QueueTab } from "./music-queue.js";
import { useSetupLink } from "../setup/setup-links.js";
import { musicByPanic } from "./panic-format.js";
import { PanelHead, type HeadAction } from "./panel-frame.js";

/** Below this the whole player doesn't fit. */
const SMALL_PX = 340;

/** Whether the panel is narrower than the whole player: its own width only (UX-041). */
function useSmall(panel: RefObject<HTMLElement | null>): boolean {
  const [small, setSmall] = useState(false);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const measure = (): void => setSmall(el.clientWidth < SMALL_PX);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [panel]);
  return small;
}

/** Shuffle and Repeat, from the full player's buttons or the small form's More menu. */
function useModes(player: MusicPlayer): (change: { shuffle?: boolean; repeat?: MusicStateView["repeat"] }) => void {
  const bridge = useBridge();
  return (change) =>
    void player.act("That was not changed", async () => {
      await bridge.request("music.setMode", change);
      await player.live.refresh();
    });
}

export function MusicPanel({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const panel = useRef<HTMLElement>(null);
  const small = useSmall(panel);
  const panic = musicByPanic(useTopic("panic.state"));
  const player = useMusicPlayer(connection);
  const { state } = player;
  const [tab, setTab] = useState<"player" | "queue">("player");
  const queue = useMusicLive("music.queue", connection);
  const some = state?.hasMusic === true || state?.track != null;
  const setUp = useSetupLink();
  const open = (route: string): void => void bridge.windows.open("studio", route);
  const waiting = state?.queueCount ?? 0;
  const mode = useModes(player);

  const library: HeadAction = {
    key: "library",
    priority: 10,
    render: () => <Button label="Library" size="sm" variant="ghost" onClick={() => open("#music")} />,
    menu: () => [{ label: "Library", icon: "music", onSelect: () => open("#music") }],
  };
  const actions: HeadAction[] = !some
    ? []
    : small
      ? [
          {
            key: "queue",
            priority: 30,
            render: () => <QueueDrop player={player} live={queue} waiting={waiting} />,
          },
        ]
      : [
          {
            key: "tabs",
            priority: 20,
            render: () => (
              <Segmented
                label="Show"
                value={tab === "player" ? 0 : 1}
                options={[
                  { label: "Player" },
                  {
                    label: (
                      <>
                        Queue <span className="dim">{waiting}</span>
                      </>
                    ),
                  },
                ]}
                onChange={(i) => setTab(i === 0 ? "player" : "queue")}
              />
            ),
            menu: () => [
              { label: "Player", group: "Show", checked: tab === "player", onSelect: () => setTab("player") },
              { label: `Queue ${waiting}`, checked: tab === "queue", onSelect: () => setTab("queue") },
            ],
          },
          library,
        ];
  // The small form's More menu: what the full player has as buttons.
  const extra: MenuItem[] =
    some && small && state
      ? [
          { label: "Shuffle", toggle: true, checked: state.shuffle, onSelect: () => mode({ shuffle: !state.shuffle }) },
          { label: REPEAT[state.repeat].title, toggle: true, checked: state.repeat !== "off", onSelect: () => mode({ repeat: REPEAT[state.repeat].next }) },
          { label: "Library", icon: "music", onSelect: () => open("#music") },
        ]
      : [];

  return (
    <section className={small ? "panel music-panel music-small" : "panel music-panel"} aria-labelledby="music-panel-title" ref={panel}>
      <PanelHead
        titleId="music-panel-title"
        title="Music"
        chips={
          panic ? (
            <span className="chip" id="music-by-panic">
              <Icon name="volumeoff" size="sm" /> {panic}
            </span>
          ) : undefined
        }
        actions={actions}
        extra={extra}
        measure={`${small}${waiting}${tab}`}
      />
      {!some ? (
        <div className="empty dash-empty">
          <b>No music yet</b>
          <p className="small">Choose a folder or connect Plex.</p>
          <Button label="Add music" size="sm" onClick={() => setUp("music", "#music/sources")} />
        </div>
      ) : small ? (
        <SmallPlayer player={player} state={state} />
      ) : tab === "queue" ? (
        <QueueTab player={player} live={queue} />
      ) : (
        <FullPlayer player={player} state={state} />
      )}
    </section>
  );
}

/** UX-041: the small form's "Queue 4", which opens the queue (D-16) as a drop-down: the same list and the same actions. */
function QueueDrop({ player, live, waiting }: { player: MusicPlayer; live: Live<MusicQueue>; waiting: number }): ReactElement {
  return (
    <Popover
      id="music-queue-button"
      trigger={
        <>
          <span>Queue</span> <span className="dim num">{waiting}</span>
          <Icon name="down" size="sm" />
        </>
      }
      triggerClass="btn ghost sm music-queue-button"
      triggerLabel={`Queue, ${waiting} up next`}
      label="Up next"
      className="music-queue-pop"
    >
      {() => <QueueTab player={player} live={live} />}
    </Popover>
  );
}

const titles = (state: MusicStateView): { title: string; under: string } =>
  state.track
    ? { title: state.track.title, under: underTitle(state.track, state.requestedBy) }
    : { title: "Nothing playing", under: "Press play, or pick something in the library." };

/** What the streamer should know about what is playing: why only they hear it, or why it stopped. */
function Notes({ state }: { state: MusicStateView }): ReactElement {
  const only = onlyYou(state);
  return (
    <div className="music-notes" role="status">
      {only && (
        <span className="small muted" id="music-only-you">
          <Icon name="headphones" size="sm" /> {only}
        </span>
      )}
      {state.problem && (
        <span className="small music-problem">
          <Icon name="alert" size="sm" /> {state.problem}
        </span>
      )}
    </div>
  );
}

function FullPlayer({ player, state }: { player: MusicPlayer; state: MusicStateView }): ReactElement {
  const { title, under } = titles(state);
  const repeat = REPEAT[state.repeat];
  const mode = useModes(player);
  return (
    <div className="panel-body col live-data">
      <div className="row music-now">
        <Artwork
          src={state.track?.artwork}
          of={state.track?.album ?? state.track?.title ?? ""}
          tone={state.track ? undefined : "none"}
          size={56}
          icon="music"
        />
        <div className="grow">
          <div className="music-title truncate" data-track-title="">
            {title}
          </div>
          <div className="muted truncate">{under}</div>
          {state.track && (
            <div className="small muted truncate music-from">
              <Icon name={PROVIDER_ICONS[state.track.provider]} size="sm" /> {MUSIC_PROVIDER_WORDS[state.track.provider]} ·{" "}
              {MUSIC_LABEL_WORDS[state.track.label]}
            </div>
          )}
        </div>
        {state.ducked && (
          <span className="chip info" title="Music lowers itself while an alert plays">
            <Icon name="volume" size="sm" /> Ducking
          </span>
        )}
        <ExcludeButton state={state} connected={player.connected} />
      </div>
      <Notes state={state} />
      <PositionRow player={player} state={state} />
      <div className="row music-buttons">
        <Button
          label="Shuffle"
          title="Shuffle"
          icon="shuffle"
          iconOnly
          variant="ghost"
          pressed={state.shuffle}
          disabled={!player.connected}
          onClick={() => mode({ shuffle: !state.shuffle })}
        />
        <span className="spacer" />
        <SkipButton player={player} to="previous" />
        <PlayButton player={player} state={state} round />
        <SkipButton player={player} to="next" />
        <span className="spacer" />
        <Button
          label={repeat.title}
          title={repeat.title}
          icon="repeat"
          iconOnly
          variant="ghost"
          pressed={state.repeat !== "off"}
          className={state.repeat === "one" ? "music-repeat-one" : undefined}
          disabled={!player.connected}
          onClick={() => mode({ repeat: repeat.next })}
        />
      </div>
      <div className="grid g2 music-levels">
        <LevelRow levels={player.levels} output="stream" />
        <LevelRow levels={player.levels} output="listen" />
      </div>
    </div>
  );
}

function SmallPlayer({ player, state }: { player: MusicPlayer; state: MusicStateView }): ReactElement {
  const { title, under } = titles(state);
  return (
    <div className="panel-body live-data">
      <div className="row music-small-row">
        <Artwork
          src={state.track?.artwork}
          of={state.track?.album ?? state.track?.title ?? ""}
          tone={state.track ? undefined : "none"}
          size={40}
          icon="music"
        />
        <div className="grow music-small-title">
          <b className="truncate" data-track-title="">
            {title}
          </b>
          <div className="muted small truncate">{state.track ? state.track.artist : under}</div>
        </div>
        <div className="row music-small-buttons">
          <SkipButton player={player} to="previous" size="sm" />
          <PlayButton player={player} state={state} size="sm" />
          <SkipButton player={player} to="next" size="sm" />
          <ExcludeButton state={state} connected={player.connected} icon />
        </div>
      </div>
      <PositionRow player={player} state={state} thin />
      <div className="row music-small-levels">
        <LevelRow levels={player.levels} output="stream" small />
        <LevelRow levels={player.levels} output="listen" small />
      </div>
      <Notes state={state} />
    </div>
  );
}
