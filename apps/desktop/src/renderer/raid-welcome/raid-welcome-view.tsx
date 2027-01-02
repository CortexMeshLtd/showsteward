/**
 * S-43 Raid welcome (Studio, Your show; decision record 58): what Welcome them on a raid's line in Activity
 * (D-46) does. Every change saves at once with the whole settings (`raidWelcome.saveSettings`); typed numbers
 * and the hello save when their box is left. The page follows `raidWelcome.state`.
 *
 * Everything about the clip (its switch, "Their clip", "Clips need a source in OBS") shows only once clips are
 * online (RAID_CLIPS_ONLINE in protocol/src/raid-welcome.ts).
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { RAID_HELLO_DETAILS, RAID_HELLO_EMPTY, RAID_WELCOME_LIMITS, type RaidWelcomeSettings, type RaidWelcomeState } from "@showsteward/protocol";
import { Button, Chip, PageColumns, PageHeader, SettingRow, Slider, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { createChangeQueue, type ChangeQueue } from "../shell/change-queue.js";
import { useDelayedSave } from "../shell/delayed-save.js";
import { Popover } from "../shell/popover.js";
import { useSavedText } from "../shell/saved-text.js";
import { readWhole, sourceChip } from "./raid-welcome-format.js";

type Save = (patch: Partial<RaidWelcomeSettings>) => Promise<string | null>;

export function RaidWelcomeScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("raidWelcome.state");
  const [settings, setSettings] = useState<RaidWelcomeSettings | null>(null);
  const queue = useRef<ChangeQueue<RaidWelcomeSettings> | null>(null);
  queue.current ??= createChangeQueue<RaidWelcomeSettings>(setSettings);
  const server = state?.settings;
  useEffect(() => {
    if (server) queue.current!.follow(server);
  }, [server]);

  const offline = connection !== "connected";
  const offered = state?.clips.offered === true;
  // OBS may have changed since: looked at again each time the page opens.
  useEffect(() => {
    if (offered && !offline) void bridge.request("raidWelcome.checkSource", {}).catch(() => undefined);
  }, [bridge, offered, offline]);

  const save: Save = async (patch) => {
    const next = { ...settings!, ...patch };
    if (next.hello && next.helloText.trim() === "") return RAID_HELLO_EMPTY;
    return queue.current!.change(
      (s) => ({ ...s, ...patch }),
      async (s) => (await bridge.request("raidWelcome.saveSettings", { settings: { ...s, ...patch } })).settings,
    );
  };
  const set = (patch: Partial<RaidWelcomeSettings>): void =>
    void save(patch).then((problem) => {
      if (problem !== null) toaster.show({ kind: "problem", title: "Not saved", text: problem });
    });

  const head = (
    <PageHeader
      title="Raid welcome"
      headingId="raid-welcome-title"
      lead="When somebody raids you, their line on the dashboard gets a Welcome them button. Nothing here happens by itself."
    />
  );
  if (!settings || !state)
    return (
      <section className="rw-page" aria-labelledby="raid-welcome-title">
        {head}
        <p className="muted">{offline ? "Raid welcome's settings show here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );

  return (
    <section className="rw-page" aria-labelledby="raid-welcome-title">
      {head}
      <PageColumns>
        <section className="sec" aria-labelledby="rw-does">
          <h2 id="rw-does">What it does</h2>
          <div className="card setting-list">
            <SettingRow
              toggles
              title="Shout them out"
              text="Twitch shows your viewers a Follow button for them"
              control={(names) => <Switch {...names} on={settings.shoutout} disabled={offline} onChange={(shoutout) => set({ shoutout })} />}
            />
            <HelloSetting settings={settings} offline={offline} save={save} set={set} />
            {offered && (
              <SettingRow
                toggles
                title="Play one of their clips"
                text="The most watched from the last 30 days, or of all time if there are none"
                control={(names) => <Switch {...names} on={settings.clip} disabled={offline} onChange={(clip) => set({ clip })} />}
              />
            )}
            <SettingRow
              title="Let everyone chat"
              text="Switches followers-only and subs-only off for a while, then back on"
              control={(names) => (
                <>
                  <NumberBox
                    value={settings.chatMinutes}
                    range={RAID_WELCOME_LIMITS.chatMinutes}
                    unit={settings.chatMinutes === 1 ? "minute" : "minutes"}
                    label="Minutes everyone can chat"
                    offline={offline}
                    save={(chatMinutes) => save({ chatMinutes })}
                  />
                  <Switch {...names} on={settings.chatOpen} disabled={offline} onChange={(chatOpen) => set({ chatOpen })} />
                </>
              )}
            />
          </div>
        </section>

        {offered && <ClipSection state={state} settings={settings} offline={offline} save={save} />}

        <section className="sec" aria-labelledby="rw-when">
          <h2 id="rw-when">When to offer it</h2>
          <div className="card setting-list">
            <SettingRow
              title="Raids of at least"
              control={
                <NumberBox
                  value={settings.minViewers}
                  range={RAID_WELCOME_LIMITS.minViewers}
                  unit={settings.minViewers === 1 ? "viewer" : "viewers"}
                  label="Smallest raid"
                  offline={offline}
                  save={(minViewers) => save({ minViewers })}
                />
              }
            />
            <SettingRow
              title="How long the button stays"
              control={
                <NumberBox
                  value={settings.offerMinutes}
                  range={RAID_WELCOME_LIMITS.offerMinutes}
                  unit={settings.offerMinutes === 1 ? "minute" : "minutes"}
                  label="Minutes the button stays"
                  offline={offline}
                  save={(offerMinutes) => save({ offerMinutes })}
                />
              }
            />
          </div>
        </section>
        <p className="small muted rw-also">
          &quot;Welcome the last raid&quot; is also a <a href="#hotkeys">hotkey</a>, a <a href="#decks">deck button</a> and a{" "}
          <a href="#automation">rule action</a>. Twitch allows one shoutout every 2 minutes and the same channel once an hour; ShowSteward waits its turn and
          says so.
        </p>
      </PageColumns>
    </section>
  );
}

/** "Say hello in chat": the words, "Add a detail" and the switch. */
function HelloSetting({
  settings,
  offline,
  save,
  set,
}: {
  settings: RaidWelcomeSettings;
  offline: boolean;
  save: Save;
  set: (patch: Partial<RaidWelcomeSettings>) => void;
}): ReactElement {
  const id = useId();
  const box = useSavedText(settings.helloText, (helloText) => save({ helloText }), "the hello");
  const input = useRef<HTMLInputElement>(null);
  const add = (token: string): void => {
    const el = input.current;
    const text = box.value;
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    const next = `${text.slice(0, at)}${token}${text.slice(end)}`;
    if (next.length > RAID_WELCOME_LIMITS.hello) return;
    box.set(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };
  return (
    <SettingRow
      className="rw-hello-row"
      title="Say hello in chat"
      control={(names) => <Switch {...names} on={settings.hello} disabled={offline} onChange={(hello) => set({ hello })} />}
      more={
        <>
          <span className="row rw-hello">
            <input
              ref={input}
              className="input"
              aria-label="What to say"
              aria-invalid={box.error ? "true" : undefined}
              aria-describedby={box.error ? `${id}-problem` : undefined}
              maxLength={RAID_WELCOME_LIMITS.hello}
              disabled={offline}
              {...box.bind}
            />
            <Popover
              id={`${id}-detail`}
              trigger="Add a detail"
              triggerClass="btn ghost sm"
              triggerLabel="Add a detail"
              label="Add a detail"
              className="rw-details"
            >
              {(close) =>
                RAID_HELLO_DETAILS.map((d) => (
                  <button
                    key={d.token}
                    type="button"
                    disabled={offline}
                    onClick={() => {
                      close();
                      add(d.token);
                    }}
                  >
                    {d.label}
                    <span className="hint">{d.token}</span>
                  </button>
                ))
              }
            </Popover>
          </span>
          {box.error && (
            <span className="rw-problem" id={`${id}-problem`} role="alert">
              {box.error}
            </span>
          )}
        </>
      }
    />
  );
}

/** A whole number with its unit after it, saved when its box is left. */
function NumberBox({
  value,
  range,
  unit,
  label,
  offline,
  save,
}: {
  value: number;
  range: { min: number; max: number };
  unit: string;
  label: string;
  offline: boolean;
  save: (n: number) => Promise<string | null>;
}): ReactElement {
  const id = useId();
  const box = useSavedText(
    String(value),
    async (text) => {
      const n = readWhole(text, range, unit.endsWith("s") ? unit : `${unit}s`);
      return typeof n === "string" ? n : save(n);
    },
    label.toLowerCase(),
  );
  return (
    <span className="col rw-num">
      <span className="row">
        <input
          className="input num"
          inputMode="numeric"
          maxLength={6}
          aria-label={label}
          aria-invalid={box.error ? "true" : undefined}
          aria-describedby={box.error ? `${id}-problem` : undefined}
          disabled={offline}
          {...box.bind}
        />
        <span className="muted small">{unit}</span>
      </span>
      {box.error && (
        <span className="small rw-problem" id={`${id}-problem`} role="alert">
          {box.error}
        </span>
      )}
    </span>
  );
}

/** "Their clip", and the card that adds its source to OBS. */
function ClipSection({
  state,
  settings,
  offline,
  save,
}: {
  state: RaidWelcomeState;
  settings: RaidWelcomeSettings;
  offline: boolean;
  save: Save;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState<"add" | "try" | null>(null);
  const [volume, setVolume] = useState(settings.clipVolumePercent);
  const moving = useRef(false);
  const later = useDelayedSave<"volume", number>(300, (_key, v) => {
    moving.current = false;
    void save({ clipVolumePercent: v }).then((problem) => {
      if (problem !== null) toaster.show({ kind: "problem", title: "Not saved", text: problem });
    });
  });
  useEffect(() => {
    if (!moving.current) setVolume(settings.clipVolumePercent);
  }, [settings.clipVolumePercent]);

  const { source, problem } = state.clips;
  const chip = sourceChip(source);
  const ask = async (what: "add" | "try", failed: string): Promise<void> => {
    setBusy(what);
    try {
      const done = await bridge.request(what === "add" ? "raidWelcome.addSource" : "raidWelcome.tryClip", {});
      toaster.show(done.ok ? { kind: "done", title: done.done } : { kind: "problem", title: failed, text: done.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: failureText(err, "change") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {source !== "in-obs" && (
        <div className="card col page-lead rw-source" role="group" aria-labelledby="rw-source-title">
          <b id="rw-source-title">Clips need a source in OBS</b>
          <p className="muted small">{problem ?? 'ShowSteward adds "ShowSteward Clip" to every scene, hidden until a clip plays.'}</p>
          <div className="row">
            <Button
              label="Add it to OBS"
              variant="primary"
              busy={busy === "add"}
              disabled={offline || source === "no-obs"}
              title={source === "no-obs" ? "Open OBS first" : undefined}
              onClick={() => void ask("add", "Not added to OBS")}
            />
          </div>
        </div>
      )}
      <section className="sec" aria-labelledby="rw-clip">
        <h2 id="rw-clip">Their clip</h2>
        <div className="card setting-list">
          <SettingRow
            title="Where it plays"
            text="Its own source in OBS, on top of your scene"
            control={
              <>
                <Chip tone={chip.tone ?? undefined} icon={chip.icon}>
                  {chip.text}
                </Chip>
                <Button
                  label="Try it"
                  variant="ghost"
                  size="sm"
                  busy={busy === "try"}
                  disabled={offline || source !== "in-obs"}
                  title={source !== "in-obs" ? "Add its source to OBS first" : "Plays one of your own clips in OBS"}
                  onClick={() => void ask("try", "The clip didn't play")}
                />
              </>
            }
          />
          <SettingRow
            title="Longest clip"
            text="Longer ones are passed over"
            control={
              <NumberBox
                value={settings.clipMaxSeconds}
                range={RAID_WELCOME_LIMITS.clipSeconds}
                unit="seconds"
                label="Longest clip in seconds"
                offline={offline}
                save={(clipMaxSeconds) => save({ clipMaxSeconds })}
              />
            }
          />
          <SettingRow
            title="How loud"
            control={(names) => (
              <>
                <Slider
                  className="slider rw-volume"
                  aria-labelledby={names["aria-labelledby"]}
                  min={RAID_WELCOME_LIMITS.volumePercent.min}
                  max={RAID_WELCOME_LIMITS.volumePercent.max}
                  step={5}
                  value={volume}
                  disabled={offline}
                  onChange={(e) => {
                    const v = Number(e.currentTarget.value);
                    moving.current = true;
                    setVolume(v);
                    later.later("volume", v);
                  }}
                />
                <span className="num small" aria-hidden="true">
                  {volume}
                </span>
              </>
            )}
          />
        </div>
      </section>
    </>
  );
}
