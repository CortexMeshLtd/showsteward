/** S-64 before the mixer is on: the microphone with its level, the game, and what goes quiet in OBS, then "Switch the mixer on". Under it, the volumes that work without it. */
import { useId, useState, type ReactElement } from "react";
import type { MixerApp, MixerState } from "@showsteward/protocol";
import { Button } from "@showsteward/ui";
import { AlertVolumesCard } from "./alert-volumes.js";
import { appWords, inputWords, offer, replacesWords, withApp } from "./mixer-format.js";
import type { Meters } from "./meters.js";
import { Meter } from "./mixer-meter.js";
import { DEFAULT_MICROPHONE, DeviceSelect, NotRead, useBrowse } from "./mixer-side.js";
import type { Choices } from "./use-choices.js";
import type { Mixer } from "./use-mixer.js";

/** A select's values: a program's file and a device's id can't be mixed up. */
const BROWSE = "browse:";
const appValue = (exe: string): string => `app:${exe}`;
const deviceValue = (id: string): string => `device:${id}`;

export function MixerSetup({
  mixer,
  state,
  meters,
  choices,
  disabled,
  busy,
  onSwitchOn,
}: {
  mixer: Mixer;
  state: MixerState;
  meters: Meters;
  choices: Choices;
  disabled: boolean;
  busy: boolean;
  onSwitchOn: () => void;
}): ReactElement {
  const ids = useId();
  const mic = state.channels.find((c) => c.kind === "mic");
  const game = state.channels.find((c) => c.kind === "game");
  const quiet = replacesWords(state.replaces);
  return (
    <div className="mx-setup">
      {mic && (
        <section className="card" aria-labelledby={`${ids}-mic`}>
          <h2 id={`${ids}-mic`}>1. Your microphone</h2>
          <p className="small muted" id={`${ids}-mic-text`}>
            Say something: the bar moves when it is the right one.
          </p>
          <DeviceSelect
            aria-labelledby={`${ids}-mic`}
            aria-describedby={`${ids}-mic-text`}
            device={mic.device}
            devices={choices.value?.devices ?? null}
            orDefault={DEFAULT_MICROPHONE}
            disabled={disabled || busy}
            change={(device) => mixer.change(mic.id, { device })}
          />
          <Meter meters={meters} id={mic.id} />
          <NotRead choices={choices} what="Microphones" />
        </section>
      )}
      {game && (
        <section className="card" aria-labelledby={`${ids}-game`}>
          <h2 id={`${ids}-game`}>2. Your game</h2>
          <p className="small muted" id={`${ids}-game-text`}>
            Start it and choose it here. You choose each game once: ShowSteward remembers it.
          </p>
          <GameSelect mixer={mixer} state={state} choices={choices} disabled={disabled || busy} labelledBy={`${ids}-game`} describedBy={`${ids}-game-text`} />
          <NotRead choices={choices} what="Open programs" />
        </section>
      )}
      <section className="card" aria-labelledby={`${ids}-rest`}>
        <h2 id={`${ids}-rest`}>3. Already in there</h2>
        <p className="small muted">Alerts and music come from ShowSteward. Their own sources in OBS go quiet, so nothing is heard twice.</p>
        {quiet && <p className="small muted">{quiet}</p>}
      </section>
      <div className="mx-go">
        <Button label="Switch the mixer on" variant="primary" busy={busy} disabled={disabled} onClick={onSwitchOn} />
        <span className="small muted">Your OBS sources stay where they are, muted. Switch it off and they are back.</span>
      </div>
      <AlertVolumesCard disabled={disabled} />
    </div>
  );
}

function GameSelect({
  mixer,
  state,
  choices,
  disabled,
  labelledBy,
  describedBy,
}: {
  mixer: Mixer;
  state: MixerState;
  choices: Choices;
  disabled: boolean;
  labelledBy: string;
  describedBy: string;
}): ReactElement | null {
  const browse = useBrowse();
  const [browsing, setBrowsing] = useState(false);
  const game = state.channels.find((c) => c.kind === "game");
  if (!game) return null;
  const { id, apps, device } = game;
  const offered = offer(state, choices.value);
  const picked = apps[0] ?? null;
  // The first time, choosing again changes the answer. Later the games chosen before are kept, and this one goes in front.
  const choose = (app: MixerApp): void =>
    mixer.change(id, state.setUp ? { apps: withApp(mixer.now(id)?.apps ?? apps, app) } : { apps: [{ exe: app.exe, name: app.name }], device: null });
  const value = picked ? appValue(picked.exe) : device ? deviceValue(device.id) : "";
  return (
    <select
      className="select"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      value={value}
      disabled={disabled || browsing}
      onChange={(event) => {
        const to = event.currentTarget.value;
        if (to === BROWSE) {
          setBrowsing(true);
          void browse().then((app) => {
            setBrowsing(false);
            if (app) choose(app);
          });
          return;
        }
        const app = [...apps, ...offered.apps].find((a) => appValue(a.exe) === to);
        const card = offered.devices.find((d) => deviceValue(d.id) === to);
        if (app) choose(app);
        else if (card) mixer.change(id, { device: { id: card.id, name: card.name }, ...(state.setUp ? {} : { apps: [] }) });
        else if (to === "" && !state.setUp) mixer.change(id, { apps: [], device: null });
      }}
    >
      <option value="">Choose your game…</option>
      {apps.map((a) => (
        <option key={a.exe} value={appValue(a.exe)}>
          {appWords(a)}
        </option>
      ))}
      {device && <option value={deviceValue(device.id)}>{inputWords(device)}</option>}
      {offered.apps.map((a) => (
        <option key={a.exe} value={appValue(a.exe)}>
          {appWords(a)}
        </option>
      ))}
      {offered.devices.map((d) => (
        <option key={d.id} value={deviceValue(d.id)}>
          {inputWords(d)}
        </option>
      ))}
      <option value={BROWSE}>Browse for a program…</option>
    </select>
  );
}
