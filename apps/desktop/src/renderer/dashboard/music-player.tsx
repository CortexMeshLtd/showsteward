/**
 * The player's working parts, shared by the Music panel (D-15) and compact mode's line (D-03): what is
 * playing, where it is now, the buttons and the volumes.
 */
import { useState, type ReactElement } from "react";
import type { MusicStateView, MusicTrack } from "@showsteward/protocol";
import { Button, Slider, useToaster, type ButtonSize } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { musicFailure } from "../music/failure.js";
import { useLevels, type Levels } from "../music/levels.js";
import { useMusicLive, type Live } from "../music/live.js";
import { usePatchSaver } from "../music/patch-saver.js";
import { keyOf, sameTrack } from "../music/music-format.js";
import { timeWords, useHeldTrack } from "../music/shared.js";
import { positionNow } from "./music-format.js";

export interface MusicPlayer {
  live: Live<MusicStateView>;
  state: MusicStateView | null;
  connected: boolean;
  levels: Levels;
  /** Sends one action, and says so when it failed. */
  act: (title: string, send: () => Promise<unknown>) => Promise<boolean>;
  control: (action: "toggle" | "next" | "previous") => void;
}

export function useMusicPlayer(connection: ConnectionState | null): MusicPlayer {
  const bridge = useBridge();
  const toaster = useToaster();
  const live = useMusicLive("music.state", connection);
  const levels = useLevels(live);
  const act = async (title: string, send: () => Promise<unknown>): Promise<boolean> => {
    try {
      await send();
      return true;
    } catch (err) {
      toaster.show({ kind: "problem", title, text: musicFailure(err) });
      return false;
    }
  };
  const FAILED = { toggle: "The music did not start or stop", next: "The track was not skipped", previous: "The last track was not played" } as const;
  return {
    live,
    state: live.value,
    connected: live.connected,
    levels,
    act,
    control: (action) => void act(FAILED[action], () => bridge.request("music.control", { action })),
  };
}

const isPlaying = (state: MusicStateView): boolean => state.status === "playing" || state.status === "loading";

export function PlayButton({ player, state, round, size }: { player: MusicPlayer; state: MusicStateView; round?: boolean; size?: ButtonSize }): ReactElement {
  const playing = isPlaying(state);
  const words = playing ? "Pause" : "Play";
  return (
    <Button
      label={words}
      title={words}
      icon={playing ? "pause" : "play"}
      iconOnly
      size={size}
      variant={round ? "primary" : "ghost"}
      className={round ? "music-play" : undefined}
      disabled={!player.connected}
      onClick={() => player.control("toggle")}
    />
  );
}

export function SkipButton({ player, to, size }: { player: MusicPlayer; to: "next" | "previous"; size?: ButtonSize }): ReactElement {
  const words = to === "next" ? "Next" : "Previous";
  return (
    <Button
      label={words}
      title={words}
      icon={to === "next" ? "next" : "prev"}
      iconOnly
      size={size}
      variant="ghost"
      className={`music-${to}`}
      disabled={!player.connected}
      onClick={() => player.control(to)}
    />
  );
}

/**
 * The time, the place in the track, and its length. Dragging shows where it will go; the track moves
 * there when the slider is let go, so a drag never plays snatches of the song on stream.
 */
/** `thin`: the small form's bar under the track (UX-041), its times only spoken. */
export function PositionRow({ player, state, thin = false }: { player: MusicPlayer; state: MusicStateView; thin?: boolean }): ReactElement {
  const bridge = useBridge();
  const now = useNow(player.connected && state.status === "playing" ? 500 : null);
  const { track } = state;
  const hand = useHeldTrack(track);
  const [drag, setDrag] = useState<{ to: number; track: MusicTrack } | null>(null);
  const saver = usePatchSaver<{ place: { to: number; track: MusicTrack } }>(
    async ({ place }) => {
      if (place === undefined) return;
      await player.act("The track did not move there", () => bridge.request("music.seek", { positionSec: place.to, track: keyOf(place.track) }));
      await player.live.refresh();
    },
    () => undefined,
  );
  const length = state.durationSec;
  const moved = drag ?? saver.waiting.place;
  const at = moved && sameTrack(moved.track, track) ? moved.to : positionNow(state, Math.max(now, state.at));
  const letGo = (): void => {
    const ours = hand.ours();
    hand.letGo();
    if (drag === null) return;
    setDrag(null);
    if (ours) saver.change({ place: drag });
  };
  return (
    <div className={thin ? "row small num music-position music-position-thin" : "row small num music-position"}>
      {!thin && <span>{timeWords(at)}</span>}
      <Slider
        className="slider accent"
        min={0}
        max={length > 0 ? Math.round(length) : 1}
        step={1}
        value={length > 0 ? Math.floor(at) : 0}
        disabled={!player.connected || length <= 0}
        aria-label="Place in the track"
        aria-valuetext={`${timeWords(at)} of ${timeWords(length)}`}
        onPointerDown={hand.hold}
        onPointerUp={letGo}
        onPointerCancel={letGo}
        onChange={(event) => {
          if (!track || !hand.ours()) return;
          const place = { to: Number(event.currentTarget.value), track };
          if (hand.held()) setDrag(place);
          else saver.change({ place });
        }}
      />
      {!thin && <span>{length > 0 ? timeWords(length) : ""}</span>}
    </div>
  );
}
