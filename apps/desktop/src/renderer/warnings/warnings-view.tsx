/**
 * S-42 Warnings (Studio, Safety; decision records 58 and 99), mock-ups docs/v2/mockups/studio.html "S-42" and
 * layout-review: what the streamer is told about while live, ad breaks included (S-48, a row that opens), how, and the
 * other messages (X-08), folded to one line. #warnings/ad-breaks and #warnings/notifications open the page at those.
 * Every change saves at once with the whole settings (`warnings.saveSettings`), one at a time (shell/change-queue.ts),
 * and the page follows `warnings.state`, so a change made in another window, or by a deck, shows here.
 *
 * The microphone is the one chosen for the pre-show check (S-39). Waiting scenes start as the scenes in OBS whose
 * names say they are for waiting; the first change keeps those as chosen.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { WARNING_LIMITS, type WarningsSettings, type WarningsState } from "@showsteward/protocol";
import { Button, Chip, FoldRow, Icon, PageColumns, PageHeader, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import type { AboutInfo } from "../../bridge/app-pages-api.js";
import { useLoaded } from "../app-pages/app-pages-data.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { MenuButton } from "../commands/commands-ui.js";
import { useOutputDevices } from "../music/setup/output-devices.js";
import { createChangeQueue, type ChangeQueue } from "../shell/change-queue.js";
import { NotificationPrefsSection } from "../shell/notification-prefs.js";
import { AdBreakRows } from "./ad-breaks.js";
import { useWarnings } from "./use-warnings.js";
import { playOnDevice } from "./voice.js";
import { adBreaksWords, micWords, minutesFrom, voiceLook, warningsPartOf, withWaitingScene, type WarningsPart } from "./warnings-format.js";

type Change = (settings: WarningsSettings) => WarningsSettings;

/** Shows a change at once and saves it; null once the Core has it, else why not. */
function useWarningsSaves(state: WarningsState | null): { settings: WarningsSettings | null; change: (change: Change) => Promise<string | null> } {
  const bridge = useBridge();
  const toaster = useToaster();
  const [settings, setSettings] = useState<WarningsSettings | null>(null);
  const queue = useRef<ChangeQueue<WarningsSettings> | null>(null);
  queue.current ??= createChangeQueue<WarningsSettings>((next) => setSettings(next));
  const server = state?.settings;
  useEffect(() => {
    if (server) queue.current!.follow(server);
  }, [server]);
  return {
    settings,
    change: async (change) => {
      const problem = await queue.current!.change(change, async (now) => (await bridge.request("warnings.saveSettings", { settings: change(now) })).settings);
      if (problem !== null) toaster.show({ kind: "problem", title: "Not saved", text: problem });
      return problem;
    },
  };
}

export function WarningsScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const state = useWarnings(connection);
  const obs = useTopic("obs.state");
  const preshow = useTopic("preshow.state");
  const { settings, change } = useWarningsSaves(state);
  const offline = connection !== "connected";
  const [about] = useLoaded<AboutInfo>(() => bridge.appPages.about(), connection, false);
  const adsId = useId();

  // Both start folded; a link to one opens it.
  const asked = warningsPartOf(hash);
  const [open, setOpen] = useState<ReadonlySet<WarningsPart>>(() => new Set(asked ? [asked] : []));
  const fold = (part: WarningsPart) => (on: boolean) =>
    setOpen((now) => {
      const next = new Set(now);
      if (on) next.add(part);
      else next.delete(part);
      return next;
    });
  const drawn = state !== null && settings !== null;
  useEffect(() => {
    if (!asked) return;
    setOpen((now) => new Set([...now, asked]));
    if (!drawn) return;
    const row = document.getElementById(`wn-${asked}`);
    row?.scrollIntoView({ block: "start" });
    row?.focus({ preventScroll: true });
  }, [asked, drawn]);

  const head = <PageHeader title="Warnings" headingId="warnings-title" lead="Told to you, never to your viewers." />;
  if (!state || !settings)
    return (
      <section className="wn-page" aria-labelledby="warnings-title">
        {head}
        <p className="muted">{offline ? "The warnings show here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );

  const scenes = obs?.status === "connected" ? obs.scenes.map((s) => s.name) : null;
  const set = (patch: Partial<WarningsSettings>): void => void change((s) => ({ ...s, ...patch }));
  // UX-130: the microphone both rows listen to, and where it is chosen (S-39).
  const mic = (lead: string): ReactElement => (
    <>
      {lead}
      <span className="wn-mic">
        {preshow ? micWords(preshow.settings.microphone, preshow.found) : "The microphone chosen in the pre-show check."}{" "}
        <a href="#running-order/check">Change</a>
      </span>
    </>
  );

  return (
    <section className="wn-page" aria-labelledby="warnings-title">
      {head}
      <PageColumns>
        <section className="sec wn-sect" aria-labelledby="wn-about">
          <h2 id="wn-about">What to tell you about while you&apos;re live</h2>
          <div className="card setting-list wn-card">
            <SettingRow
              title="Your microphone is silent"
              text={mic("OBS has heard nothing from it")}
              control={
                <>
                  <Minutes
                    label="Minutes of silence"
                    value={settings.micSilent.minutes}
                    limit={WARNING_LIMITS.silentMinutes}
                    disabled={offline}
                    onSave={(minutes) => void change((s) => ({ ...s, micSilent: { ...s.micSilent, minutes } }))}
                  />
                  <Switch
                    label="Your microphone is silent"
                    on={settings.micSilent.on}
                    disabled={offline}
                    onChange={(on) => void change((s) => ({ ...s, micSilent: { ...s.micSilent, on } }))}
                  />
                </>
              }
            />
            <SettingRow
              title="Your microphone is muted in OBS"
              text={mic("And in the scene viewers see")}
              control={<Switch label="Your microphone is muted" on={settings.micMuted.on} disabled={offline} onChange={(on) => set({ micMuted: { on } })} />}
            />
            <SettingRow
              title="A waiting scene is up too long"
              text={<WaitingScenes state={state} settings={settings} scenes={scenes} disabled={offline} change={change} />}
              control={
                <>
                  <Minutes
                    label="Minutes a waiting scene may be up"
                    value={settings.waitingScene.minutes}
                    limit={WARNING_LIMITS.waitingMinutes}
                    disabled={offline}
                    onSave={(minutes) => void change((s) => ({ ...s, waitingScene: { ...s.waitingScene, minutes } }))}
                  />
                  <Switch
                    label="A waiting scene is up too long"
                    on={settings.waitingScene.on}
                    disabled={offline}
                    onChange={(on) => void change((s) => ({ ...s, waitingScene: { ...s.waitingScene, on } }))}
                  />
                </>
              }
            />
            <div className="setting has-more wn-ads-row">
              <FoldRow
                id="wn-ad-breaks"
                title="Ad breaks"
                text={adBreaksWords(settings.ads, scenes)}
                open={open.has("ad-breaks")}
                onOpen={fold("ad-breaks")}
                controls={adsId}
              />
              {open.has("ad-breaks") && (
                <div className="setting-more folded-part" id={adsId} role="group" aria-label="Ad breaks">
                  <AdBreakRows ads={settings.ads} scenes={scenes} offline={offline} change={change} />
                </div>
              )}
            </div>
            <SettingRow
              title="Frames are being dropped"
              text="Viewers see the picture stutter"
              control={<Switch label="Frames are being dropped" on={settings.frames.on} disabled={offline} onChange={(on) => set({ frames: { on } })} />}
            />
            <SettingRow
              title="The stream is cutting out"
              text="OBS lost Twitch and is trying again"
              control={
                <Switch label="The stream is cutting out" on={settings.cuttingOut.on} disabled={offline} onChange={(on) => set({ cuttingOut: { on } })} />
              }
            />
            <SettingRow
              title="Your PC can't keep up, or the disk is filling"
              control={<Switch label="Your PC can't keep up" on={settings.pc.on} disabled={offline} onChange={(on) => set({ pc: { on } })} />}
            />
          </div>
        </section>

        <section className="sec wn-sect" aria-labelledby="wn-how">
          <h2 id="wn-how">How to tell you</h2>
          <div className="card setting-list wn-card">
            <SettingRow
              title="On the dashboard"
              text="The strip under the top bar, and in compact mode. Always on"
              control={
                <Chip tone="good" icon="check">
                  Always
                </Chip>
              }
            />
            <SettingRow
              title="A Windows message with a sound"
              text="Not while Windows' Do not disturb is on, which Windows can turn on by itself in games"
              control={
                <>
                  <ShowMeOne disabled={offline} />
                  <Switch label="A Windows message" on={settings.windows} disabled={offline} onChange={(windows) => set({ windows })} />
                </>
              }
            />
            <VoiceRow state={state} on={settings.voice} offline={offline} onChange={(voice) => set({ voice })} />
            <SettingRow
              title="A deck button that lights up"
              text={`"Warnings" on the web deck, Stream Deck and Loupedeck`}
              control={
                <a className="btn sm" href="#decks">
                  Add it to a deck
                </a>
              }
            />
          </div>
        </section>

        <NotificationPrefsSection
          connection={connection}
          system={about.kind === "ready" ? about.value.system : "Windows"}
          open={open.has("notifications")}
          onOpen={fold("notifications")}
        />
      </PageColumns>
    </section>
  );
}

/** A minutes box: saved when it is left or Enter is pressed; anything that isn't whole minutes within the limits goes back. */
export function Minutes({
  label,
  value,
  limit,
  disabled,
  onSave,
}: {
  label: string;
  value: number;
  limit: { min: number; max: number };
  disabled: boolean;
  onSave: (minutes: number) => void;
}): ReactElement {
  const toaster = useToaster();
  const [text, setText] = useState(String(value));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(String(value));
  }, [value]);
  const done = (): void => {
    editing.current = false;
    const minutes = minutesFrom(text, limit);
    if (minutes === null) {
      setText(String(value));
      toaster.show({ kind: "problem", title: "Not saved", text: `Give a whole number of minutes from ${limit.min} to ${limit.max}.` });
      return;
    }
    setText(String(minutes));
    if (minutes !== value) onSave(minutes);
  };
  return (
    <span className="row wn-minutes">
      <input
        className="input num"
        inputMode="numeric"
        aria-label={label}
        value={text}
        disabled={disabled}
        onChange={(e) => {
          editing.current = true;
          setText(e.currentTarget.value);
        }}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === "Enter") done();
        }}
      />
      <span className="muted small">minutes</span>
    </span>
  );
}

/** The waiting scenes as chips, each with a way to take it off, and "Add a scene" from OBS's scenes. */
function WaitingScenes({
  state,
  settings,
  scenes,
  disabled,
  change,
}: {
  state: WarningsState;
  settings: WarningsSettings;
  scenes: readonly string[] | null;
  disabled: boolean;
  change: (change: Change) => Promise<string | null>;
}): ReactElement {
  const chips = settings.waitingScene.scenes ?? state.found;
  const listId = useId();
  const toggle = (scene: string, add: boolean): void => void change((s) => withWaitingScene(s, state.found, scene, add));
  const left = (scenes ?? []).filter((s) => !chips.includes(s));
  return (
    <span className="row wrap wn-chips" role="group" aria-labelledby={listId}>
      <span id={listId} className="sr-only">
        Waiting scenes
      </span>
      {chips.length === 0 && <span className="small muted">No waiting scenes yet</span>}
      {chips.map((scene) => (
        <span className="chip" key={scene}>
          {scene}
          <button className="cmd-chip-x hit" type="button" aria-label={`Take off ${scene}`} disabled={disabled} onClick={() => toggle(scene, false)}>
            <Icon name="x" size="sm" />
          </button>
        </span>
      ))}
      {chips.length < WARNING_LIMITS.scenes && (
        <MenuButton
          label="Add a scene"
          align="left"
          trigger={
            <button className="btn ghost sm" type="button" disabled={disabled}>
              <Icon name="plus" size="sm" />
              <span>Add a scene</span>
            </button>
          }
          items={() =>
            scenes === null
              ? [{ label: "OBS isn't connected", later: "Connect OBS to choose its scenes" }]
              : left.length === 0
                ? [{ label: "Every scene is in already", later: "There is no other scene in OBS" }]
                : left.map((scene) => ({ label: scene, onSelect: () => toggle(scene, true) }))
          }
        />
      )}
    </span>
  );
}

function ShowMeOne({ disabled }: { disabled: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const show = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await bridge.request("warnings.showOne", {});
      if (!result.ok) toaster.show({ kind: "problem", title: "No message was sent", text: result.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "No message was sent", text: failureText(err, "change") });
    } finally {
      setBusy(false);
    }
  };
  return <Button label="Show me one" size="sm" variant="ghost" busy={busy} disabled={disabled} onClick={() => void show()} />;
}

/**
 * "A voice in your headphones": what stops it being heard, said on the row (WARN4-1, WARN4-10). It plays only on the
 * Listen sound device chosen on Music, Audio routing, and only while a ShowSteward window is open.
 */
function VoiceRow({ state, on, offline, onChange }: { state: WarningsState; on: boolean; offline: boolean; onChange: (on: boolean) => void }): ReactElement {
  const { devices } = useOutputDevices();
  const look = voiceLook(state.voice, on, devices?.map((d) => d.name) ?? null);
  return (
    <SettingRow
      className="wn-voice"
      title="A voice in your headphones"
      text={
        <span className={look.missing ? "wn-missing" : undefined}>
          {look.text}
          {look.link && (
            <>
              {" "}
              <a href={look.link.href}>{look.link.label}</a>
            </>
          )}
        </span>
      }
      control={
        <>
          <HearIt disabled={offline} />
          <Switch label="A voice in your headphones" on={on} disabled={offline || (!on && !look.canTurnOn)} onChange={onChange} />
        </>
      }
    />
  );
}

function HearIt({ disabled }: { disabled: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const hear = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await bridge.request("warnings.hear", {});
      if (!result.ok) toaster.show({ kind: "problem", title: "Nothing was said", text: result.reason });
      else if (result.asset && result.device === null) toaster.show({ kind: "problem", title: "Nothing was said", text: "No Listen sound device is chosen." });
      else if (result.asset && result.device && (await playOnDevice(result.asset, result.device)) === "missing")
        toaster.show({ kind: "problem", title: "Nothing was said", text: `"${result.device}" isn't plugged in, or ShowSteward can't play to it.` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Nothing was said", text: failureText(err, "change") });
    } finally {
      setBusy(false);
    }
  };
  return <Button label="Hear it" icon="volume" size="sm" variant="ghost" busy={busy} disabled={disabled} onClick={() => void hear()} />;
}
