/**
 * S-64 Mixer (decision 81), at #mixer: the optional mixer for the microphone, games, other apps, alerts and music. Off, it is the set-up
 * (mixer-setup.tsx). On, a row for each sound with the chosen one beside them (mixer-rows.tsx, mixer-side.tsx), which scenes they are heard in
 * (mixer-scenes.tsx) and what OBS gets (mixer-output.tsx). The Alert sounds and Effect sounds volumes are here on or off (alert-volumes.tsx). Stopped by itself, it says that OBS uses the microphone directly.
 *
 * Every change is heard at once and saved. The levels are followed only while their bars are on screen (meters.ts).
 */
import { Fragment, useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { MixerAddParams, MixerDevice, MixerRemoved, MixerState } from "@showsteward/protocol";
import { Banner, Button, EmptyState, Icon, MenuButton, PageHeader, Segmented, Switch, useToaster, type MenuItem } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { DEFAULT_DEVICE } from "../music/setup/output-devices.js";
import { createPlaces, placeBack } from "../shell/put-back.js";
import { AlertVolumesCard, EffectRow } from "./alert-volumes.js";
import { gameWords, hasRest, heardNow, mayAdd, missingWords, offer, onAirWords, stoppedWords, type ChannelView } from "./mixer-format.js";
import { useMeters } from "./mixer-meter.js";
import { MixerOutput } from "./mixer-output.js";
import { ChannelRow } from "./mixer-rows.js";
import { PreviewMix } from "./mixer-sample.js";
import { MixerScenes } from "./mixer-scenes.js";
import { MixerSetup } from "./mixer-setup.js";
import { ChannelSide, DeviceSelect, emptyLine, programItems } from "./mixer-side.js";
import { useChoices, type Choices } from "./use-choices.js";
import { useMixer, type Mixer } from "./use-mixer.js";

export function MixerScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const mixer = useMixer();
  const meters = useMeters();
  const { state } = mixer;
  const choices = useChoices(connection, state);
  /** What the switch was asked for, until it is so. */
  const [asked, setAsked] = useState<boolean | null>(null);
  const offline = connection !== "connected";

  const turn = async (on: boolean): Promise<void> => {
    setAsked(on);
    await mixer.run(on ? "The mixer wasn't switched on" : "The mixer wasn't switched off", () => bridge.request("mixer.switch", { on }));
    setAsked(null);
  };

  return (
    <section className="mx-page" aria-labelledby={`${ids}-title`}>
      <PageHeader
        title="Mixer"
        headingId={`${ids}-title`}
        lead="Your microphone, game, alerts and music in one place, instead of another app."
        actions={
          <>
            <span className="small muted" id={`${ids}-use`}>
              Use the mixer
            </span>
            <Switch
              aria-labelledby={`${ids}-use`}
              on={asked ?? state?.on ?? false}
              disabled={offline || !state?.supported || asked !== null}
              onChange={(on) => void turn(on)}
            />
          </>
        }
      />
      {!state ? (
        <p className="muted" role="status">
          {offline ? "The mixer shows once ShowSteward's background service is connected." : "One moment…"}
        </p>
      ) : !state.supported ? (
        <>
          <div className="panel">
            <EmptyState icon="sliders" title="The mixer can't run on this computer" text={state.why ?? undefined} asWritten />
          </div>
          <AlertVolumesCard disabled={offline} />
        </>
      ) : state.on ? (
        <MixerOn mixer={mixer} state={state} meters={meters} choices={choices} connection={connection} />
      ) : (
        <MixerSetup mixer={mixer} state={state} meters={meters} choices={choices} disabled={offline} busy={asked === true} onSwitchOn={() => void turn(true)} />
      )}
    </section>
  );
}

/** For Undo. Outside the page, as the toast with Undo stays when the page is left. */
const places = createPlaces();

type Tab = "sounds" | "scenes";
const TABS: readonly Tab[] = ["sounds", "scenes"];

function MixerOn({
  mixer,
  state,
  meters,
  choices,
  connection,
}: {
  mixer: Mixer;
  state: MixerState;
  meters: ReturnType<typeof useMeters>;
  choices: Choices;
  connection: ConnectionState | null;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const offline = connection !== "connected";
  const [tab, setTab] = useState<Tab>("sounds");
  const [chosenId, setChosen] = useState("mic");
  const [fixing, setFixing] = useState<"restart" | "repair" | null>(null);
  const list = useRef<HTMLUListElement>(null);
  /** A sound that was just added, or the one next to one taken out: the keyboard goes there once it is drawn. */
  const [goTo, setGoTo] = useState<string | null>(null);
  const there = state.channels.some((c) => c.id === goTo);
  useEffect(() => {
    if (goTo === null || !there) return;
    list.current?.querySelector<HTMLElement>(`[data-channel="${goTo}"] .mx-name`)?.focus();
    setGoTo(null);
  }, [goTo, there]);

  const chosen = state.channels.find((c) => c.id === chosenId) ?? state.channels[0] ?? null;
  const missing = missingWords(state.missingScenes);
  // On Sounds it is said only when it is the scene viewers have now.
  const missingNow = missing !== null && (tab === "scenes" || state.scenes.some((s) => s.uuid === state.onAir && state.missingScenes.includes(s.name)));
  const stopped = state.running === "stopped" ? stoppedWords(state) : null;

  const fix = async (which: "restart" | "repair"): Promise<void> => {
    setFixing(which);
    if (which === "restart") await mixer.run("The mixer didn't start", () => bridge.request("mixer.restart", {}));
    else await mixer.run("OBS wasn't changed", () => bridge.request("mixer.repair", {}));
    setFixing(null);
  };
  const add = async (what: MixerAddParams): Promise<void> => {
    try {
      const { id } = await bridge.request("mixer.add", what);
      setChosen(id);
      setGoTo(id);
    } catch (err) {
      toaster.show({ kind: "problem", title: "The sound wasn't added", text: failureText(err, "change") });
    }
  };
  const putBack = async ({ channel }: MixerRemoved, order: readonly string[]): Promise<void> => {
    try {
      // The sounds there are now, not when it was taken out: others may have gone or come back since.
      const { channels } = await bridge.request("mixer.get", {});
      const at = placeBack(
        channels.map((c) => c.id),
        channel.id,
        order,
      );
      const { id } = await bridge.request("mixer.restore", { channel, at });
      setChosen(id);
    } catch (err) {
      toaster.show({ kind: "problem", title: `${channel.name} was not brought back`, text: failureText(err, "change") });
    }
  };
  const takeOut = async (channel: ChannelView): Promise<void> => {
    const at = state.channels.findIndex((c) => c.id === channel.id);
    const next = state.channels[at + 1] ?? state.channels[at - 1];
    const order = places.order(state.channels.map((c) => c.id));
    try {
      const removed = await bridge.request("mixer.remove", { id: channel.id });
      if (next) {
        setChosen(next.id);
        setGoTo(next.id);
      }
      toaster.show({ kind: "done", title: `${channel.name} taken out`, action: { label: "Undo", run: () => void putBack(removed, order) } });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${channel.name} was not taken out`, text: failureText(err, "change") });
    }
  };

  return (
    <>
      {stopped && (
        <div role="alert">
          <Banner
            tone="warn"
            title={stopped.title}
            text={stopped.text}
            asWritten
            actions={
              <Button label="Start it again" size="sm" variant="primary" busy={fixing === "restart"} disabled={offline} onClick={() => void fix("restart")} />
            }
          />
        </div>
      )}
      {!stopped && state.why && <Banner tone="warn" title="Viewers may not hear the mixer" text={state.why} asWritten />}
      {missing && missingNow && !stopped && (
        <Banner
          tone="warn"
          title={missing.title}
          text={missing.text}
          asWritten
          actions={<Button label={missing.fix} size="sm" variant="primary" busy={fixing === "repair"} disabled={offline} onClick={() => void fix("repair")} />}
        />
      )}
      <div className="mx-bar">
        <Segmented label="Show" value={TABS.indexOf(tab)} options={[{ label: "Sounds" }, { label: "Scenes" }]} onChange={(i) => setTab(TABS[i] ?? "sounds")} />
        <span className="small muted mx-air">
          {state.game && (
            <>
              <b className="mx-game" title='Each game keeps its own stream volumes, mutes, "Lower it while I talk" and scenes. Pick a game on the Dashboard.'>
                {gameWords(state)}
              </b>
              {" · "}
            </>
          )}
          {state.running === "starting" ? "Starting…" : onAirWords(state)}
        </span>
        <PreviewMix mixer={mixer} state={state} disabled={offline || state.running !== "running"} />
      </div>
      {tab === "scenes" ? (
        <MixerScenes mixer={mixer} state={state} disabled={offline} />
      ) : (
        <div className="mx-cols">
          <div className="mx-card">
            <div className="mx-row-head" aria-hidden="true">
              <span>
                <Icon name="tv" size="sm" /> Stream
              </span>
              <span>
                <Icon name="headphones" size="sm" /> Your headphones
              </span>
            </div>
            <ul className="mx-rows" aria-label="Sounds" ref={list}>
              {state.channels.map((c) => (
                <Fragment key={c.id}>
                  <ChannelRow
                    mixer={mixer}
                    meters={meters}
                    channel={c}
                    onAir={state.onAir}
                    chosen={c.id === chosen?.id}
                    disabled={offline}
                    onChoose={() => setChosen(c.id)}
                  />
                  {c.kind === "alerts" && <EffectRow quiet={!heardNow(c, state.onAir)} disabled={offline} />}
                </Fragment>
              ))}
            </ul>
            <div className="mx-add">
              <AddSound state={state} choices={choices} disabled={offline} onAdd={(what) => void add(what)} />
              <ListenOn mixer={mixer} state={state} choices={choices} disabled={offline} />
            </div>
          </div>
          {chosen && (
            <ChannelSide
              key={chosen.id}
              mixer={mixer}
              state={state}
              channel={chosen}
              choices={choices}
              disabled={offline}
              onTakeOut={(channel) => void takeOut(channel)}
            />
          )}
        </div>
      )}
      <MixerOutput mixer={mixer} state={state} connection={connection} disabled={offline} />
    </>
  );
}

/** "Listen on": the headphones or speakers the streamer hears the mixer and ShowSteward's own music on. */
function ListenOn({ mixer, state, choices, disabled }: { mixer: Mixer; state: MixerState; choices: Choices; disabled: boolean }): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const [asked, setAsked] = useState<{ device: MixerDevice | null } | null>(null);
  const device = asked ? asked.device : state.headphones;
  const change = async (to: MixerDevice | null): Promise<void> => {
    setAsked({ device: to });
    await mixer.run("Your headphones weren't changed", () => bridge.request("mixer.setHeadphones", { device: to }));
    setAsked(null);
  };
  return (
    <>
      <div className="mx-listen">
        <span className="small muted" id={`${ids}-listen`}>
          <Icon name="headphones" size="sm" /> Listen on
        </span>
        <DeviceSelect
          aria-labelledby={`${ids}-listen`}
          aria-describedby={state.headphonesMissing ? `${ids}-missing` : undefined}
          device={device}
          devices={choices.value?.outputs ?? null}
          orDefault={DEFAULT_DEVICE}
          disabled={disabled || asked !== null}
          change={(to) => void change(to)}
        />
      </div>
      {state.headphonesMissing && (
        <p className="mx-why mx-missing" id={`${ids}-missing`}>
          <Icon name="alert" size="sm" /> Your headphones aren't plugged in, so you hear it on the default device.
        </p>
      )}
    </>
  );
}

/** "Add a sound": an open program, another microphone or a capture card, or everything on this PC that isn't in the list. */
function AddSound({
  state,
  choices,
  disabled,
  onAdd,
}: {
  state: MixerState;
  choices: Choices;
  disabled: boolean;
  onAdd: (what: MixerAddParams) => void;
}): ReactElement {
  const full = !mayAdd(state);
  const items = (): MenuItem[] => {
    const { apps, devices } = offer(state, choices.value);
    const programs = programItems(apps, (app) => onAdd({ kind: "app", app }));
    return [
      ...(programs.length > 0 ? programs : [emptyLine(choices, "No other programs are open")]).map((item, i) =>
        i === 0 ? { ...item, group: "Open programs" } : item,
      ),
      ...devices.map((d, i): MenuItem => ({
        id: d.id,
        label: d.name,
        ...(i === 0 ? { group: "Microphones and capture cards", divider: true } : {}),
        onSelect: () => onAdd({ kind: "device", device: { id: d.id, name: d.name } }),
      })),
      ...(hasRest(state)
        ? []
        : [{ id: "rest", label: "Everything else on this PC", icon: "cpu" as const, divider: true, onSelect: () => onAdd({ kind: "rest" }) }]),
    ];
  };
  return (
    <MenuButton
      label="Add a sound"
      align="left"
      className="mx-menu"
      items={items}
      trigger={
        <Button
          label="Add a sound"
          icon="plus"
          size="sm"
          disabled={disabled || full}
          title={full ? `${state.channels.length} is the most` : undefined}
          onPointerDown={() => choices.look()}
        />
      }
    />
  );
}
