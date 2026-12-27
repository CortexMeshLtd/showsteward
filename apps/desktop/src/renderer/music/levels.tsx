/**
 * The two volumes, Stream (what viewers hear) and Listen (what the streamer hears), as sliders on the
 * dashboard, the compact strip and Audio routing. One value is sent at a time and the newest wins, so
 * a drag never ends on an older level.
 */
import type { ReactElement } from "react";
import type { MusicStateView } from "@showsteward/protocol";
import { Icon, Slider, useToaster, type SettingNames } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { musicFailure } from "./failure.js";
import type { Live } from "./live.js";
import { usePatchSaver } from "./patch-saver.js";

export type Output = "stream" | "listen";
type Percents = Record<Output, number>;

export const LEVELS: Readonly<Record<Output, { icon: "tv" | "headphones"; word: string; title: string }>> = {
  stream: { icon: "tv", word: "Stream", title: "How loud the music is on stream" },
  listen: { icon: "headphones", word: "Listen", title: "How loud the music is for you" },
};

export interface Levels {
  percent: Percents;
  disabled: boolean;
  change: (output: Output, percent: number) => void;
}

export function useLevels(live: Live<MusicStateView>): Levels {
  const bridge = useBridge();
  const toaster = useToaster();
  const { value } = live;
  const saver = usePatchSaver<Percents>(
    async (patch) => {
      for (const output of ["stream", "listen"] as const) {
        const percent = patch[output];
        if (percent !== undefined) await bridge.request("music.setVolume", { output, fraction: percent / 100 });
      }
      await live.refresh();
    },
    (err) => toaster.show({ kind: "problem", title: "ShowSteward could not change the volume", text: musicFailure(err) }),
  );
  return {
    percent: {
      stream: saver.waiting.stream ?? Math.round((value?.streamVolume ?? 0) * 100),
      listen: saver.waiting.listen ?? Math.round((value?.listenVolume ?? 0) * 100),
    },
    disabled: !value || !live.connected,
    change: (output, percent) => saver.change({ [output]: percent }),
  };
}

/** The slider with its number. `names`: the setting row that names and describes it; otherwise it names itself. */
export function LevelSlider({
  levels,
  output,
  names,
  number = true,
}: {
  levels: Levels;
  output: Output;
  names?: SettingNames;
  number?: boolean;
}): ReactElement {
  const percent = levels.percent[output];
  return (
    <>
      <Slider
        {...names}
        min={0}
        max={100}
        step={1}
        value={percent}
        disabled={levels.disabled}
        aria-label={names ? undefined : `${LEVELS[output].word} volume`}
        aria-valuetext={`${percent}%`}
        onChange={(event) => levels.change(output, Number(event.currentTarget.value))}
      />
      {number && (
        <span className="num music-percent" aria-hidden="true">
          {percent}
        </span>
      )}
    </>
  );
}

/** One row of the player: icon, name, slider, number. `small` leaves the words out (D-02, D-03). */
export function LevelRow({ levels, output, small }: { levels: Levels; output: Output; small?: boolean }): ReactElement {
  const look = LEVELS[output];
  return (
    <div className="row small music-level" title={look.title} data-output={output}>
      <Icon name={look.icon} size="sm" />
      <span className={small ? "sr-only" : "music-level-word"}>{look.word}</span>
      <LevelSlider levels={levels} output={output} number={!small} />
    </div>
  );
}
