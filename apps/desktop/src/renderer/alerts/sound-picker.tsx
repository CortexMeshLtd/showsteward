/**
 * The "Sound" row of the alert editor (S-10) and the command editor (S-13): one list with the sound
 * that comes with the animation, ShowSteward's own sounds, the streamer's own sound files, "No
 * sound" and "Choose a file…" (the media library's sounds, through the asset picker), then Listen
 * and the volume. Both editors use this one row, so they look and behave the same.
 *
 * Values are the sound list's (alerts-format `soundChoice`): "animation", "none", "library:<id>",
 * "file:<asset id>". The editor keeps the value and the volume and saves them its own way.
 */
import { useState, type ReactElement } from "react";
import { assetPath, type AlertsCatalogue } from "@showsteward/protocol";
import { Button, Icon, Slider } from "@showsteward/ui";
import { AssetPicker } from "../assets/asset-picker.js";
import { useSoundPlayer } from "../assets/media.js";
import { animationSoundLabel, listenAsset, soundOf, type AnimationOption } from "./alerts-format.js";

/** "Choose a file…": opens the media library's sounds (the asset picker), never a choice itself. */
const CHOOSE_FILE = "choose-file";

export interface SoundPickerProps {
  catalogue: AlertsCatalogue;
  /** The animation it plays with, for "Coin drop (comes with the animation)". */
  option: AnimationOption | undefined;
  /** The sound list's value. */
  value: string;
  /** 0 to 100. */
  volume: number;
  onChoose: (value: string) => void;
  onVolume: (volume: number) => void;
  /** The list's id, for a label elsewhere. */
  id?: string;
  /** What "Listen" is called in the window's sound player; one per editor. */
  listenKey: string;
  className?: string;
  /** Only sounds to choose from: no "comes with the animation" and no "No sound" (a rule's "Play a sound on its own"). */
  soundsOnly?: boolean;
}

export function SoundPicker({
  catalogue,
  option,
  value,
  volume,
  onChoose,
  onVolume,
  id,
  listenKey,
  className,
  soundsOnly = false,
}: SoundPickerProps): ReactElement {
  const player = useSoundPlayer();
  const [choosing, setChoosing] = useState(false);
  const [added, setAdded] = useState<{ asset: string; name: string }[]>([]);

  // The streamer's own sound files: the catalogue's, any chosen since it was read, and the one in use.
  const files = [...catalogue.soundFiles.map((f) => ({ asset: f.asset, name: f.name })), ...added].filter(
    (f, i, all) => all.findIndex((g) => g.asset === f.asset) === i,
  );
  const chosen = soundOf(value);
  const current = chosen?.source === "file" ? chosen.asset : null;
  if (current && !files.some((f) => f.asset === current)) files.push({ asset: current, name: "A sound file that is not in your media library" });
  const listenTo = listenAsset(value, option);
  const listening = player.playing === listenKey;

  return (
    <div className={["row alerts-sound-row", className].filter(Boolean).join(" ")}>
      <select
        className="select alerts-sound"
        id={id}
        aria-label="Sound"
        value={value}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (next === CHOOSE_FILE) {
            event.currentTarget.value = value;
            setChoosing(true);
          } else if (soundOf(next)) onChoose(next);
        }}
      >
        {soundsOnly ? (
          value === "" && (
            <option value="" disabled>
              Choose a sound…
            </option>
          )
        ) : (
          <option value="animation">{animationSoundLabel(option)}</option>
        )}
        {catalogue.sounds.map((s) => (
          <option key={s.id} value={`library:${s.id}`}>
            {s.name}
          </option>
        ))}
        {files.map((f) => (
          <option key={f.asset} value={`file:${f.asset}`}>
            {f.name}
          </option>
        ))}
        {!soundsOnly && <option value="none">No sound</option>}
        <option value={CHOOSE_FILE} disabled={!catalogue.soundFile.available}>
          Choose a file…
        </option>
      </select>
      <Button
        label={listening ? "Stop" : "Listen"}
        title={listenTo ? (listening ? "Stop" : "Listen") : "This choice has no sound to listen to"}
        icon={listening ? "stop" : "play"}
        iconOnly
        variant="ghost"
        pressed={listening}
        disabled={!listenTo}
        onClick={() => listenTo && player.toggle(listenKey, assetPath(listenTo), volume / 100)}
      />
      <Icon name="volume" className="dim" />
      <Slider
        className="slider alerts-volume"
        aria-label="Volume"
        min={0}
        max={100}
        step={5}
        value={volume}
        onChange={(event) => onVolume(Number(event.currentTarget.value))}
      />
      <span className="num small alerts-volume-text" aria-hidden="true">{`${volume}%`}</span>
      {choosing && (
        <AssetPicker
          kind="sound"
          current={current}
          onClose={() => setChoosing(false)}
          onPick={(asset) => {
            setAdded((list) => (list.some((f) => f.asset === asset.id) ? list : [...list, { asset: asset.id, name: asset.name }]));
            onChoose(`file:${asset.id}`);
          }}
        />
      )}
    </div>
  );
}
