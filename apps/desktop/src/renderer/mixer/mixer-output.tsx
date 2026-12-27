/** S-64's "What OBS gets": the music in a source of its own, kept out of VODs (decision 80, shared with S-M13), and the sources there are. */
import { useId, useState, type ReactElement } from "react";
import { MIX_SOURCE_NAME, type MixerState } from "@showsteward/protocol";
import { Chip, SettingRow, Switch } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { useVod, VodRows } from "../music/setup/vod-setting.js";
import { MUSIC_NAME } from "../states/music-source-format.js";
import type { Mixer } from "./use-mixer.js";

export function MixerOutput({
  mixer,
  state,
  connection,
  disabled,
}: {
  mixer: Mixer;
  state: MixerState;
  connection: ConnectionState | null;
  disabled: boolean;
}): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const [asked, setAsked] = useState<boolean | null>(null);
  // Music can only be kept out of a VOD while it has a source of its own.
  const vod = useVod(connection, (on) =>
    on && !state.splitMusic ? bridge.request("mixer.setSplit", { on: true }) : Promise.resolve({ ok: true, message: null }),
  );
  const split = async (on: boolean): Promise<void> => {
    setAsked(on);
    await mixer.run("Not changed in OBS", () => bridge.request("mixer.setSplit", { on }));
    setAsked(null);
  };
  return (
    <section className="mx-output" aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`}>What OBS gets</h2>
      <div className="card setting-list">
        <SettingRow
          toggles
          title="Split music channel"
          text="Music gets a source of its own in OBS."
          control={<Switch on={asked ?? state.splitMusic} disabled={disabled || asked !== null} onChange={(on) => void split(on)} />}
        />
        <VodRows vod={vod} text="Viewers hear it live, and Twitch saves the VOD without it." quietWhenGood />
        <div className="mx-goes">
          <span>In OBS:</span>
          <Chip icon="obs">{MIX_SOURCE_NAME}</Chip>
          {state.splitMusic && <Chip icon="obs">{MUSIC_NAME}</Chip>}
          {vod.look?.tone === "good" && (
            <Chip tone="good" icon="check">
              Music isn't in your VODs
            </Chip>
          )}
        </div>
      </div>
    </section>
  );
}
