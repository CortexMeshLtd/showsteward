/**
 * K-04, the music and volume page: what is playing, the transport, the Stream and Listen
 * sliders, the mixer's sounds while the mixer is on (decision 81), the saved playlists and Hold to
 * lower music.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { Icon, Segmented, type IconName } from "@showsteward/ui";
import { mixerHeard, mixerMuteIcon, type DeckBuiltInAction, type RemoteChoices, type RemoteState } from "@showsteward/protocol";
import { formatTrackTime, trackPosition } from "./deck-format.js";
import { DeckSlider, HoldButton } from "./deck-keys.js";

export interface MusicPageProps {
  music: RemoteState["music"];
  /** Null where there is none; its sounds are shown only while it is on. */
  mixer: RemoteState["mixer"];
  stateAt: number;
  pcNow: number;
  playlists: RemoteChoices["playlists"] | null;
  onControl: (control: DeckBuiltInAction, extra?: { target?: string; value?: number; down?: boolean; on?: boolean }) => void;
}

const ART = ["", "a2", "a6", "a3", "a5", "a4"] as const;

export function MusicPage({ music, mixer, stateAt, pcNow, playlists, onControl }: MusicPageProps): ReactElement {
  const playing = !!music.title;
  const position = trackPosition(music, stateAt, pcNow);
  const share = music.durationSec > 0 ? Math.min(100, (position / music.durationSec) * 100) : 0;
  // While held, say what the levels go back to.
  const before = useRef<{ stream: number; listen: number } | null>(null);
  const [heldFrom, setHeldFrom] = useState<{ stream: number; listen: number } | null>(null);
  useEffect(() => {
    if (!music.lowered) setHeldFrom(null);
  }, [music.lowered]);
  /** The mixer's sounds as viewers hear them, or as the streamer does (D-59's Stream and You). */
  const [ears, setEars] = useState(false);

  return (
    <div className="dk-music" data-page-kind="music">
      <div className="row dk-now">
        <div className="art dk-art" aria-hidden="true">
          <Icon name="music" size="lg" />
        </div>
        <div className="grow">
          <h2 className="truncate" data-track-title>
            {music.title ?? "Nothing playing"}
          </h2>
          {music.artist && <div className="muted truncate">{music.artist}</div>}
          {playing &&
            (music.onStream ? (
              <span className="chip good dk-safe">
                <Icon name="check" size="sm" /> Play on stream
              </span>
            ) : (
              <span className="chip dk-safe">
                <Icon name="headphones" size="sm" /> Do not stream
              </span>
            ))}
        </div>
      </div>
      {playing && (
        <div>
          <div className="progress" aria-hidden="true">
            <i style={{ "--v": `${share}%` } as CSSProperties} />
          </div>
          <div className="row between small dim num dk-times">
            <span aria-label="Played">{formatTrackTime(position)}</span>
            <span aria-label="Length">{music.durationSec > 0 ? formatTrackTime(music.durationSec) : ""}</span>
          </div>
        </div>
      )}
      <div className="transport">
        <button type="button" aria-label="Previous track" data-control="music.previous" onClick={() => onControl("music.previous")}>
          <Icon name="prev" size="lg" />
        </button>
        <button
          type="button"
          className="main"
          aria-label={music.playing ? "Pause" : "Play"}
          data-control="music.play-pause"
          onClick={() => onControl("music.play-pause", { on: !music.playing })}
        >
          <Icon name={music.playing ? "pause" : "play"} size="lg" />
        </button>
        <button type="button" aria-label="Next track" data-control="music.next" onClick={() => onControl("music.next")}>
          <Icon name="next" size="lg" />
        </button>
      </div>
      <div className="col dk-levels">
        <DeckSlider
          id="music.stream-volume"
          icon="volume"
          label="Stream"
          value={music.streamVolume}
          onLevel={(value) => onControl("music.stream-volume", { value })}
        />
        <DeckSlider
          id="music.listen-volume"
          icon="headphones"
          label="Listen"
          value={music.listenVolume}
          onLevel={(value) => onControl("music.listen-volume", { value })}
        />
        <div className="small dim">
          {music.lowered
            ? heldFrom
              ? `Lowered while you hold. Both go back to ${heldFrom.stream}% and ${heldFrom.listen}% when you let go.`
              : "Lowered while you hold. Both go back when you let go."
            : "Stream is what viewers hear. Listen is what you hear."}
        </div>
      </div>
      {mixer?.on === true && (
        <div className="col dk-levels" role="group" aria-labelledby="dk-mixer">
          <div className="row between">
            <div className="label dk-label" id="dk-mixer">
              Mixer
            </div>
            <Segmented label="Whose volumes" value={ears ? 1 : 0} onChange={(i) => setEars(i === 1)} options={[{ label: "Stream" }, { label: "You" }]} />
          </div>
          <div className="small dim">{ears ? "What you hear in your headphones. Viewers never hear the difference." : "What viewers hear."}</div>
          {mixer.channels.map((sound) => {
            const { volume, muted } = mixerHeard(sound, ears);
            const level = ears ? "mixer.ears-volume" : "mixer.volume";
            const mute = ears ? "mixer.ears-mute" : "mixer.mute";
            return (
              // Another side's slider is another slider: a level just set on one never shows on the other.
              <div className="row dk-sound" key={`${level}:${sound.id}`} data-sound={sound.id}>
                <DeckSlider
                  id={`${level}:${sound.id}`}
                  icon={sound.icon as IconName}
                  label={sound.name}
                  {...(ears ? { spoken: `${sound.name} in your headphones` } : {})}
                  value={volume}
                  muted={muted}
                  onLevel={(value) => onControl(level, { target: sound.id, value })}
                />
                <button
                  type="button"
                  className={muted ? "dk-mute on" : "dk-mute"}
                  aria-pressed={muted}
                  aria-label={ears ? `Mute ${sound.name} in your headphones` : `Mute ${sound.name}`}
                  data-control={mute}
                  onClick={() => onControl(mute, { target: sound.id, on: !muted })}
                >
                  <Icon name={ears ? (muted ? "volumeoff" : "headphones") : muted ? mixerMuteIcon(sound.icon) : sound.icon === "mic" ? "mic" : "volume"} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {playlists && playlists.length > 0 && (
        <div>
          <div className="label dk-label" id="dk-playlists">
            Playlists
          </div>
          <div className="picks" role="group" aria-labelledby="dk-playlists">
            {playlists.map((p, i) => (
              <button
                key={p.id}
                type="button"
                className={music.playlist === p.id ? "on" : undefined}
                aria-pressed={music.playlist === p.id}
                data-playlist={p.id}
                onClick={() => onControl("music.playlist", { target: p.id })}
              >
                <span className={`art ${ART[i % ART.length]}`} aria-hidden="true" />
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <HoldButton
        lowered={music.lowered}
        onHold={(down) => {
          if (down) {
            before.current = { stream: Math.round(music.streamVolume), listen: Math.round(music.listenVolume) };
            setHeldFrom(before.current);
          }
          onControl("music.lower", { down });
        }}
      />
    </div>
  );
}
