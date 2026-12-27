/**
 * What S-64's list and D-59's panel share. Every sound has two sides: Stream, with its slider, the level under it and its mute, and Your
 * headphones, with a slider and a button of their own, which viewers never hear.
 */
import { useEffect, useRef, type ReactElement } from "react";
import { Button, Icon, Slider } from "@showsteward/ui";
import { channelIcon, heardNow, muteIcon, rowLine, type ChannelView } from "./mixer-format.js";
import { Meter, useTalking } from "./mixer-meter.js";
import type { ChannelChange } from "./mixer-sender.js";
import type { Meters } from "./meters.js";
import type { Mixer } from "./use-mixer.js";

/**
 * A slider of the mixer. While it is held it keeps what the hand gave it (mixer-sender.ts); the hand letting go is heard wherever it
 * happens, as a slider's own pointerup is missed when the button is let go outside the window.
 */
export function HeldSlider({
  mixer,
  id,
  value,
  held,
  change,
  ears = false,
  ...rest
}: {
  mixer: Mixer;
  /** The sound's. */
  id: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** The part of the sound this slider changes, as it is now. */
  held: () => ChannelChange;
  change: (value: number) => void;
  /** In the headphones' colour. */
  ears?: boolean;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-valuetext"?: string;
}): ReactElement {
  const letGo = useRef<(() => void) | null>(null);
  useEffect(() => () => letGo.current?.(), []);
  const { hold, release } = mixer;
  const take = (): void => {
    letGo.current?.();
    hold(id, held());
    const done = (): void => {
      letGo.current = null;
      for (const type of ["pointerup", "pointercancel", "blur"]) window.removeEventListener(type, done);
      // After the slider's own last change.
      setTimeout(() => release(id), 0);
    };
    for (const type of ["pointerup", "pointercancel", "blur"]) window.addEventListener(type, done);
    letGo.current = done;
  };
  return (
    <Slider
      {...rest}
      className={ears ? "slider mx-ear-slider" : "slider accent"}
      value={value}
      onPointerDown={take}
      onChange={(event) => change(Number(event.currentTarget.value))}
    />
  );
}

export function Fader({ mixer, meters, channel, disabled }: { mixer: Mixer; meters: Meters; channel: ChannelView; disabled: boolean }): ReactElement {
  const { id, name, volume } = channel;
  return (
    <span className="mx-fader">
      <HeldSlider
        mixer={mixer}
        id={id}
        value={volume}
        min={0}
        max={100}
        step={1}
        disabled={disabled}
        aria-label={`${name}, volume`}
        aria-valuetext={`${volume}%`}
        held={() => ({ volume: mixer.now(id)?.volume ?? volume })}
        change={(to) => mixer.change(id, { volume: to })}
      />
      <Meter meters={meters} id={id} />
    </span>
  );
}

/** How loud it is for the streamer. A game's or an app's is Windows' own slider for it, so it moves here when it is moved there. */
export function EarsFader({ mixer, channel, disabled }: { mixer: Mixer; channel: ChannelView; disabled: boolean }): ReactElement {
  const { id, name, ears } = channel;
  const now = (): ChannelView["ears"] => mixer.now(id)?.ears ?? ears;
  return (
    <span className={ears.muted ? "mx-ears mx-silent" : "mx-ears"}>
      <HeldSlider
        mixer={mixer}
        id={id}
        ears
        value={ears.volume}
        min={0}
        max={100}
        step={1}
        disabled={disabled}
        aria-label={`${name}, your headphones`}
        aria-valuetext={ears.muted ? `${ears.volume}%, silent` : `${ears.volume}%`}
        held={() => ({ ears: now() })}
        change={(volume) => mixer.change(id, { ears: { ...now(), volume } })}
      />
    </span>
  );
}

/** Silent for the streamer only; viewers go on hearing it. */
export function EarsButton({ mixer, channel, disabled }: { mixer: Mixer; channel: ChannelView; disabled: boolean }): ReactElement {
  const { id, name, ears } = channel;
  return (
    <Button
      className={ears.muted ? "mx-ear-off" : undefined}
      label={`${ears.muted ? "Hear" : "Silence"} ${name} in your headphones`}
      asWritten
      title={ears.muted ? "Hear it" : "Silent for you only"}
      icon={ears.muted ? "volumeoff" : "headphones"}
      iconOnly
      variant="ghost"
      size="sm"
      disabled={disabled}
      onClick={() => {
        const now = mixer.now(id)?.ears ?? ears;
        mixer.change(id, { ears: { ...now, muted: !now.muted } });
      }}
    />
  );
}

/** `ownIcon`: D-59 shows the sound's own icon until it is muted. */
export function MuteButton({
  mixer,
  channel,
  disabled,
  ownIcon = false,
}: {
  mixer: Mixer;
  channel: ChannelView;
  disabled: boolean;
  ownIcon?: boolean;
}): ReactElement {
  const { id, name, muted } = channel;
  return (
    <Button
      className={muted ? "mx-mute mx-muted" : "mx-mute"}
      label={`${muted ? "Unmute" : "Mute"} ${name}`}
      asWritten
      title={muted ? "Unmute" : "Mute"}
      icon={ownIcon && !muted ? channelIcon(channel) : muteIcon(channel)}
      iconOnly
      variant="ghost"
      size="sm"
      disabled={disabled}
      // From what it is now: a second quick press undoes the first.
      onClick={() => mixer.change(id, { muted: !(mixer.now(id)?.muted ?? muted) })}
    />
  );
}

/** S-64's list: one row for each sound. */
export function ChannelRow({
  mixer,
  meters,
  channel,
  onAir,
  chosen,
  disabled,
  onChoose,
}: {
  mixer: Mixer;
  meters: Meters;
  channel: ChannelView;
  onAir: string | null;
  chosen: boolean;
  disabled: boolean;
  onChoose: () => void;
}): ReactElement {
  const talking = useTalking(meters);
  const line = rowLine(channel, onAir, talking);
  const quiet = channel.muted || !heardNow(channel, onAir);
  return (
    <li
      className={["mx-row", chosen && "mx-chosen", quiet && "mx-quiet"].filter(Boolean).join(" ")}
      data-channel={channel.id}
      onClick={(event) => {
        // The slider and the buttons have work of their own.
        if (!(event.target as Element).closest("input, button")) onChoose();
      }}
    >
      <Icon name={channelIcon(channel)} />
      <button type="button" className="mx-name" aria-pressed={chosen} onClick={onChoose} title={`${channel.name}: ${line.text}`}>
        <b>{channel.name}</b>
        <span className={line.tone === "quiet" ? undefined : `mx-${line.tone}`}>{line.text}</span>
      </button>
      {/* In a narrow window the two sides are one above the other, each with its icon in place of the headings over the list. */}
      <Icon name="tv" size="sm" className="mx-side-icon" />
      <Fader mixer={mixer} meters={meters} channel={channel} disabled={disabled} />
      <span className="mx-value" aria-hidden="true">
        {channel.volume}
      </span>
      <MuteButton mixer={mixer} channel={channel} disabled={disabled} />
      <Icon name="headphones" size="sm" className="mx-side-icon mx-ear-icon" />
      <EarsFader mixer={mixer} channel={channel} disabled={disabled} />
      <span className="mx-value" aria-hidden="true">
        {channel.ears.volume}
      </span>
      <EarsButton mixer={mixer} channel={channel} disabled={disabled} />
    </li>
  );
}
