/**
 * S-64's side panel: the sound chosen in the list. Where it comes from (the microphone's device, the games and music apps picked, one
 * program), how it is cleaned up, and what it does while the streamer talks. A sound the streamer added can be renamed and taken out.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { MIXER_LIMITS, type MixerApp, type MixerChoices, type MixerDevice, type MixerState } from "@showsteward/protocol";
import { Button, Icon, MenuButton, SettingRow, Switch, useToaster, type MenuItem } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { NameDialog } from "../overlays/name-dialog.js";
import { FineTune } from "./mixer-fine.js";
import {
  appFromFile,
  appWords,
  channelIcon,
  DUCK_LEAST,
  DUCK_START,
  duckWords,
  fineOf,
  inputWords,
  isAdded,
  isWindowsSlider,
  nameProblem,
  offer,
  richnessWords,
  VOICES,
  withApp,
  withFine,
  type ChannelView,
} from "./mixer-format.js";
import { HeldSlider } from "./mixer-rows.js";
import { MicSample } from "./mixer-sample.js";
import type { Choices } from "./use-choices.js";
import type { Mixer } from "./use-mixer.js";

export interface SideProps {
  mixer: Mixer;
  state: MixerState;
  channel: ChannelView;
  choices: Choices;
  disabled: boolean;
  onTakeOut: (channel: ChannelView) => void;
}

export function ChannelSide({ mixer, state, channel, choices, disabled, onTakeOut }: SideProps): ReactElement {
  const title = useId();
  const [renaming, setRenaming] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const { kind, name, status } = channel;
  const wrong = status.state === "missing" || status.state === "failed";
  return (
    <section className="mx-side" aria-labelledby={title}>
      <h2 className="mx-side-head">
        <Icon name={channelIcon(channel)} />
        <span id={title}>{name}</span>
        {isAdded(channel) && (
          <MenuButton
            label={`More for ${name}`}
            items={() => [
              { label: "Rename…", icon: "edit", onSelect: () => setRenaming(true) },
              { label: "Take it out", icon: "trash", danger: true, divider: true, onSelect: () => onTakeOut(channel) },
            ]}
            trigger={<Button ref={more} label={`More for ${name}`} asWritten icon="more" iconOnly size="sm" variant="ghost" disabled={disabled} />}
          />
        )}
      </h2>
      {wrong && status.why && (
        <p className="mx-why">
          <Icon name="alert" size="sm" /> {status.why}
        </p>
      )}
      <Source mixer={mixer} state={state} channel={channel} choices={choices} disabled={disabled} />
      {isWindowsSlider(channel) && <p className="small muted mx-note">In your headphones this is Windows' own slider for it.</p>}
      {kind === "mic" ? (
        <Voice mixer={mixer} state={state} channel={channel} disabled={disabled} />
      ) : (
        <Behaviour mixer={mixer} channel={channel} disabled={disabled} />
      )}
      {renaming && (
        <NameDialog
          title={`Rename ${name}`}
          label="Name"
          start={name}
          confirm="Rename"
          maxLength={MIXER_LIMITS.name}
          placeholder="Browser"
          problemOf={nameProblem}
          onSave={(to) => mixer.ask(channel.id, { name: to })}
          onClose={() => setRenaming(false)}
          fallbackFocus={() => more.current}
        />
      )}
    </section>
  );
}

// ---------------------------------------------------------------- where it comes from

type PartProps = Omit<SideProps, "onTakeOut">;

function Source({ mixer, state, channel, choices, disabled }: PartProps): ReactElement {
  const ids = useId();
  const { id, kind, apps, device } = channel;
  const offered = offer(state, choices.value);
  if (kind === "game" || kind === "music") return <Picks mixer={mixer} state={state} channel={channel} choices={choices} disabled={disabled} />;
  if (kind === "alerts") return <p className="small muted mx-note">Made by ShowSteward, so there is nothing to choose.</p>;
  if (kind === "rest") return <p className="small muted mx-note">Everything this PC plays that isn't in the list already.</p>;
  const label = (
    <label className="mx-label" htmlFor={`${ids}-from`}>
      Where it comes from
    </label>
  );
  if (kind === "app") {
    const now = apps[0] ?? null;
    return (
      <div className="mx-from">
        {label}
        <select
          id={`${ids}-from`}
          className="select"
          value={now?.exe ?? ""}
          disabled={disabled}
          onChange={(event) => {
            const app = offered.apps.find((a) => a.exe === event.currentTarget.value);
            if (app) mixer.change(id, { apps: [{ exe: app.exe, name: app.name }] });
          }}
        >
          {now && <option value={now.exe}>{now.name}</option>}
          {offered.apps.map((a) => (
            <option key={a.exe} value={a.exe}>
              {a.name}
            </option>
          ))}
        </select>
        <NotRead choices={choices} what="Open programs" />
      </div>
    );
  }
  return (
    <div className="mx-from">
      {label}
      <DeviceSelect
        id={`${ids}-from`}
        device={device}
        devices={choices.value?.devices ?? null}
        orDefault={kind === "mic" ? DEFAULT_MICROPHONE : null}
        disabled={disabled}
        change={(to) => mixer.change(id, { device: to })}
      />
      <NotRead choices={choices} what="Microphones" />
    </div>
  );
}

/** Why the list is short, with a way to read it again. */
export function NotRead({ choices, what }: { choices: Choices; what: string }): ReactElement | null {
  if (!choices.problem) return null;
  return (
    <p className="small muted mx-note" role="status">
      {what}: {choices.problem}{" "}
      <button type="button" className="music-link" onClick={() => choices.look(true)}>
        Try again
      </button>
    </p>
  );
}

export const DEFAULT_MICROPHONE = "The computer's default microphone";

/** Microphones and capture cards, or headphones and speakers. One that isn't plugged in keeps its place in the list. */
export function DeviceSelect({
  device,
  devices,
  orDefault,
  disabled,
  change,
  ...rest
}: {
  id?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  device: MixerDevice | null;
  /** Null until they are known. */
  devices: readonly MixerDevice[] | null;
  /** The computer's own choice, in words; null when there is no such thing. */
  orDefault: string | null;
  disabled: boolean;
  change: (device: MixerDevice | null) => void;
}): ReactElement {
  // By name when Windows has given it another id: that is how the mixer finds it too.
  const here = devices?.find((d) => d.id === device?.id) ?? devices?.find((d) => d.name === device?.name);
  const away = device && !here ? device : null;
  return (
    <select
      {...rest}
      className="select"
      value={here?.id ?? device?.id ?? ""}
      disabled={disabled}
      onChange={(event) => {
        const to = event.currentTarget.value;
        const found = devices?.find((d) => d.id === to);
        if (to === "") change(null);
        else if (found) change({ id: found.id, name: found.name });
      }}
    >
      {orDefault && <option value="">{orDefault}</option>}
      {devices?.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
      {away && <option value={away.id}>{devices ? `${away.name} (not plugged in)` : away.name}</option>}
    </select>
  );
}

/** A menu's line while there is nothing to list, or not yet. It can't be chosen, and its reason is its own words. */
export const emptyLine = (choices: Choices, none: string): MenuItem => ({
  id: "none",
  label: choices.value !== null ? none : choices.problem ? "Open programs couldn't be read" : "Looking for open programs…",
  later: " ",
});

/** Open programs in a menu; the ones making sound now say so. */
export const programItems = (apps: MixerChoices["apps"], choose: (app: MixerApp) => void): MenuItem[] =>
  apps.map((a) => ({
    id: a.exe,
    label: a.name,
    title: appWords(a),
    hint: a.playing ? "Playing" : undefined,
    onSelect: () => choose({ exe: a.exe, name: a.name }),
  }));

/** Chooses a program's file (one that isn't open, or that Windows doesn't list). Null when nothing was chosen, or it isn't a program. */
export function useBrowse(): () => Promise<MixerApp | null> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async () => {
    try {
      const [file] = await bridge.files.pick("heard-program");
      if (!file) return null;
      const app = appFromFile(file.name);
      if (!app) toaster.show({ kind: "problem", title: `${file.name} isn't a program`, text: "Choose the file that opens it, which ends in .exe." });
      return app;
    } catch (err) {
      toaster.show({ kind: "problem", title: "The file window didn't open", text: failureText(err, "change") });
      return null;
    }
  };
}

/** Your games, and the programs whose sound counts as music: picked once, then known by their file. */
function Picks({ mixer, state, channel, choices, disabled }: PartProps): ReactElement {
  const ids = useId();
  const browse = useBrowse();
  const { id, kind, status } = channel;
  const music = kind === "music";
  const offered = offer(state, choices.value);
  const add = useRef<HTMLButtonElement>(null);
  /** The row went with the button that had the focus: "Choose a game" takes it (lesson 168). */
  const [refocus, setRefocus] = useState(0);
  useEffect(() => {
    if (refocus > 0) add.current?.focus();
  }, [refocus]);
  const appsNow = (): MixerApp[] => mixer.now(id)?.apps ?? channel.apps;
  const pick = (app: MixerApp): void => mixer.change(id, { apps: withApp(appsNow(), app) });
  const words = music ? "Choose a music app" : "Choose a game";
  const items = (): MenuItem[] => {
    const apps = programItems(offered.apps, pick);
    const cards: MenuItem[] = music
      ? []
      : offered.devices.map((d, i) => ({
          id: d.id,
          label: inputWords(d),
          title: d.name,
          divider: i === 0,
          onSelect: () => mixer.change(id, { device: { id: d.id, name: d.name } }),
        }));
    return [
      ...(apps.length > 0 ? apps : [emptyLine(choices, "Nothing else is open")]),
      ...cards,
      { id: "browse", label: "Browse for a program…", icon: "folder", divider: true, onSelect: () => void browse().then((app) => app && pick(app)) },
    ];
  };
  const row = (key: string, name: string, dot: boolean, words: string, takeOut?: () => void, followed = false): ReactElement => (
    <li key={key}>
      <span className={dot ? "dot good" : "dot"} aria-hidden="true" />
      <span className="grow truncate" title={name}>
        {name}
      </span>
      <span className="small muted">{words}</span>
      {followed && (
        <a className="btn ghost sm" href="#music/sources" title={`${name} is followed in Music, Sources`}>
          Sources
        </a>
      )}
      {takeOut && (
        <Button
          label={`Take ${name} out`}
          asWritten
          title="Take it out"
          icon="x"
          iconOnly
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => {
            takeOut();
            setRefocus((n) => n + 1);
          }}
        />
      )}
    </li>
  );
  const device = channel.device;
  const plugged = device !== null && (choices.value === null || choices.value.devices.some((d) => d.id === device.id || d.name === device.name));
  const empty = !music && channel.apps.length === 0 && !device;
  return (
    <div className="mx-from">
      <span className="mx-label" id={`${ids}-label`}>
        {music ? "Where it comes from" : "Your games"}
      </span>
      {empty ? (
        <p className="small muted mx-note">None yet. Start your game, then choose it here.</p>
      ) : (
        <ul className="mx-picks" aria-labelledby={`${ids}-label`}>
          {music && row("own", "ShowSteward's own music", true, "Always")}
          {device && row("device", device.name, plugged, plugged ? "Plugged in" : "Not plugged in", () => mixer.change(id, { device: null }))}
          {channel.apps.map((a) => {
            const open = status.open.includes(a.exe);
            return row(a.exe, a.name, open, open ? "Open now" : "Not open", () => mixer.change(id, { apps: appsNow().filter((x) => x.exe !== a.exe) }));
          })}
          {/* Followed on Music's Sources page: here by itself, and taken out there (decision 84). */}
          {(status.followed ?? []).map((a) => {
            const open = status.open.includes(a.exe);
            return row(a.exe, a.name, open, open ? "Open now" : "Not open", undefined, true);
          })}
        </ul>
      )}
      <MenuButton
        label={words}
        align="left"
        className="mx-menu"
        items={items}
        trigger={
          <Button
            ref={add}
            label={words}
            icon="plus"
            size="sm"
            disabled={disabled || channel.apps.length >= MIXER_LIMITS.picks}
            title={channel.apps.length >= MIXER_LIMITS.picks ? `${MIXER_LIMITS.picks} is the most` : undefined}
            onPointerDown={() => choices.look()}
          />
        }
      />
      <NotRead choices={choices} what="Open programs" />
      <p className="small muted mx-note">
        {music
          ? "Viewers hear everything the app plays, and it is kept out of your VODs with the rest of your music."
          : "Whichever of these is open is the one viewers hear. Nothing else is."}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- the microphone

function Voice({ mixer, state, channel, disabled }: { mixer: Mixer; state: MixerState; channel: ChannelView; disabled: boolean }): ReactElement | null {
  const ids = useId();
  const [fine, setFine] = useState(false);
  const fineButton = useRef<HTMLButtonElement>(null);
  const { id, voice } = channel;
  if (!voice) return null;
  const now = (): NonNullable<ChannelView["voice"]> => mixer.now(id)?.voice ?? voice;
  const { richness } = fineOf(voice);
  return (
    <>
      <span className="mx-label" id={`${ids}-sound`}>
        Sound
      </span>
      <div className="mx-voices" role="group" aria-labelledby={`${ids}-sound`}>
        {VOICES.map((v) => (
          <button
            key={v.id}
            type="button"
            className={voice.preset === v.id ? "mx-voice on" : "mx-voice"}
            aria-pressed={voice.preset === v.id}
            disabled={disabled}
            onClick={() => mixer.change(id, { voice: { ...now(), preset: v.id, fine: null } })}
          >
            <b>{v.name}</b>
            <span>{v.text}</span>
          </button>
        ))}
      </div>
      <SettingRow
        toggles
        title="Remove background noise"
        text="Fans, keyboard and hum"
        control={<Switch on={voice.noise} disabled={disabled} onChange={(noise) => mixer.change(id, { voice: { ...now(), noise } })} />}
      />
      <SettingRow
        toggles
        title="Take out breaths"
        text="The ones between your words"
        control={<Switch on={voice.breaths} disabled={disabled} onChange={(breaths) => mixer.change(id, { voice: { ...now(), breaths } })} />}
      />
      <div className="setting mx-stacked">
        <div className="grow">
          <b id={`${ids}-rich`}>Richness</b>
          <span id={`${ids}-rich-text`}>{richnessWords(richness)}</span>
        </div>
        <HeldSlider
          mixer={mixer}
          id={id}
          value={richness}
          min={0}
          max={100}
          step={1}
          disabled={disabled}
          aria-labelledby={`${ids}-rich`}
          aria-describedby={`${ids}-rich-text`}
          aria-valuetext={`${richness}%`}
          held={() => ({ voice: now() })}
          change={(to) => mixer.change(id, { voice: withFine(now(), { richness: to }) })}
        />
      </div>
      <SettingRow
        toggles
        title="Keep my voice level"
        text="Quiet words up, shouting down"
        control={<Switch on={channel.even} disabled={disabled} onChange={(even) => mixer.change(id, { even })} />}
      />
      <MicSample mixer={mixer} state={state} disabled={disabled}>
        <Button ref={fineButton} label="Fine-tune…" size="sm" variant="ghost" disabled={disabled} onClick={() => setFine(true)} />
      </MicSample>
      {fine && <FineTune mixer={mixer} channel={channel} disabled={disabled} onClose={() => setFine(false)} fallbackFocus={() => fineButton.current} />}
    </>
  );
}

// ---------------------------------------------------------------- every other sound

function Behaviour({ mixer, channel, disabled }: { mixer: Mixer; channel: ChannelView; disabled: boolean }): ReactElement {
  const { id, duck, even } = channel;
  // Switched off and on again, it is as low as it was.
  const last = useRef(duck);
  if (duck > 0) last.current = duck;
  return (
    <>
      <SettingRow
        toggles
        className={duck > 0 ? "mx-joined" : undefined}
        title="Lower it while I talk"
        text={duckWords(duck)}
        control={<Switch on={duck > 0} disabled={disabled} onChange={(on) => mixer.change(id, { duck: on ? last.current || DUCK_START : 0 })} />}
      />
      {duck > 0 && (
        <div className="mx-duck">
          <HeldSlider
            mixer={mixer}
            id={id}
            value={duck}
            min={DUCK_LEAST}
            max={100}
            step={1}
            disabled={disabled}
            aria-label="How much lower"
            aria-valuetext={`${duck}%`}
            held={() => ({ duck: mixer.now(id)?.duck ?? duck })}
            change={(to) => mixer.change(id, { duck: to })}
          />
        </div>
      )}
      <SettingRow
        toggles
        title="Keep it level"
        text="Loud and quiet parts closer together"
        control={<Switch on={even} disabled={disabled} onChange={(on) => mixer.change(id, { even: on })} />}
      />
    </>
  );
}
