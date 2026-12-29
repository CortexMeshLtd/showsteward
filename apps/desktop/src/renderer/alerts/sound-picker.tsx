/**
 * Choosing a sound: ShowSteward's own, the streamer's own files, "No sound" and "Choose a file…" (the media library's sounds,
 * through the asset picker), with Listen and the volume.
 *
 *   SoundPicker   one row with a list, where an animation is chosen beside it (commands, rewards, rules): the first choice is
 *                 the sound that comes with the animation.
 *   AlertSound    an alert's two rows (S-10): the first choice is the theme's sound, which changes as the theme does.
 *
 * Values are the sound list's (alerts-format `soundChoice`): "animation", "none", "library:<id>",
 * "file:<asset id>". The editor keeps the value and the volume and saves them its own way.
 */
import { useState, type ReactElement } from "react";
import { assetPath, type AlertsCatalogue } from "@showsteward/protocol";
import { Button, Icon, MenuButton, SettingRow, Slider } from "@showsteward/ui";
import { AssetPicker } from "../assets/asset-picker.js";
import { useSoundPlayer } from "../assets/media.js";
import { alertSoundWords, animationSoundLabel, listenAsset, soundOf, type AnimationOption } from "./alerts-format.js";

/** "Choose a file…": opens the media library's sounds (the asset picker), never a choice itself. */
const CHOOSE_FILE = "choose-file";

/** The streamer's own sound files: the catalogue's, any chosen since it was read, and the one in use. */
function useOwnSounds(
  catalogue: AlertsCatalogue,
  value: string,
): { files: { asset: string; name: string }[]; current: string | null; add: (file: { asset: string; name: string }) => void } {
  const [added, setAdded] = useState<{ asset: string; name: string }[]>([]);
  const files = [...catalogue.soundFiles.map((f) => ({ asset: f.asset, name: f.name })), ...added].filter(
    (f, i, all) => all.findIndex((g) => g.asset === f.asset) === i,
  );
  const chosen = soundOf(value);
  const current = chosen?.source === "file" ? chosen.asset : null;
  if (current && !files.some((f) => f.asset === current)) files.push({ asset: current, name: "A sound file that is not in your media library" });
  return { files, current, add: (file) => setAdded((list) => (list.some((f) => f.asset === file.asset) ? list : [...list, file])) };
}

function ListenButton({
  value,
  option,
  volume,
  listenKey,
}: {
  value: string;
  option: AnimationOption | undefined;
  volume: number;
  listenKey: string;
}): ReactElement {
  const player = useSoundPlayer();
  const listenTo = listenAsset(value, option);
  const listening = player.playing === listenKey;
  return (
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
  );
}

function VolumeSlider({ volume, onVolume }: { volume: number; onVolume: (volume: number) => void }): ReactElement {
  return (
    <>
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
    </>
  );
}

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
  const [choosing, setChoosing] = useState(false);
  const { files, current, add } = useOwnSounds(catalogue, value);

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
      <ListenButton value={value} option={option} volume={volume} listenKey={listenKey} />
      <VolumeSlider volume={volume} onVolume={onVolume} />
      {choosing && (
        <AssetPicker
          kind="sound"
          current={current}
          onClose={() => setChoosing(false)}
          onPick={(asset) => {
            add({ asset: asset.id, name: asset.name });
            onChoose(`file:${asset.id}`);
          }}
        />
      )}
    </div>
  );
}

/** An alert's Sound (S-10): whose it is with "Use another…", and how loud. */
export function AlertSound({
  catalogue,
  option,
  value,
  volume,
  onChoose,
  onVolume,
  listenKey,
}: Pick<SoundPickerProps, "catalogue" | "option" | "value" | "volume" | "onChoose" | "onVolume" | "listenKey">): ReactElement {
  const [choosing, setChoosing] = useState(false);
  const { files, current, add } = useOwnSounds(catalogue, value);
  const { title, text } = alertSoundWords(value, option, [
    ...catalogue.sounds.map((s) => ({ value: `library:${s.id}`, name: s.name })),
    ...files.map((f) => ({ value: `file:${f.asset}`, name: f.name })),
  ]);
  const item = (label: string, to: string, divider = false): { label: string; checked: boolean; divider: boolean; onSelect: () => void } => ({
    label,
    checked: value === to,
    divider,
    onSelect: () => onChoose(to),
  });
  return (
    <div className="panel alerts-box">
      <SettingRow
        // The name of one of the streamer's own files is as they wrote it.
        title={<>{title}</>}
        text={text}
        control={
          <span className="row alerts-sound-pick">
            <ListenButton value={value} option={option} volume={volume} listenKey={listenKey} />
            <MenuButton
              label="Sound"
              align="right"
              heading="What it plays"
              trigger={
                <button className="btn sm" type="button">
                  Use another…
                </button>
              }
              items={() => [
                item("The theme's sound", "animation"),
                item("No sound", "none"),
                ...catalogue.sounds.map((s, i) => item(s.name, `library:${s.id}`, i === 0)),
                ...files.map((f, i) => item(f.name, `file:${f.asset}`, i === 0)),
                {
                  label: "Choose a file…",
                  divider: true,
                  ...(catalogue.soundFile.available ? {} : { later: catalogue.soundFile.reason ?? "not now" }),
                  onSelect: () => setChoosing(true),
                },
              ]}
            />
          </span>
        }
      />
      <SettingRow
        title="Volume"
        control={
          <span className="row alerts-sound-loud">
            <VolumeSlider volume={volume} onVolume={onVolume} />
          </span>
        }
      />
      {choosing && (
        <AssetPicker
          kind="sound"
          current={current}
          onClose={() => setChoosing(false)}
          onPick={(asset) => {
            add({ asset: asset.id, name: asset.name });
            onChoose(`file:${asset.id}`);
          }}
        />
      )}
    </div>
  );
}
