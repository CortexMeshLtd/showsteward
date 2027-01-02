/**
 * S-58, Sounds' Settings tab (decision record 66): every sound's shared settings, the small alert, #sounds and the
 * list page, and beside them the starter sounds, a look at the small alert on stream and where videos show.
 *
 * Settings save as they change, through one queue so two quick changes build on each other (lesson 48); the words
 * and numbers when their box is left (useSavedText). The wait and the alert words here are where new sounds start;
 * changing them changes no sound already made. The list page's switch is greyed with "Works once ShowSteward's
 * relay is online" while the relay isn't (`page.available`).
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { SOUND_ALERT_PLACES, SOUND_ALERT_WORDS, SOUND_ANSWER_WORDS, SOUNDS_LIMITS, type SoundsSettings, type SoundsState } from "@showsteward/protocol";
import { Banner, Button, Icon, Segmented, SettingRow, Stage, Switch, useToaster, PageColumns } from "@showsteward/ui";
import { copyText } from "../app-pages/app-pages-data.js";
import { useBridge } from "../bridge.js";
import { ErrorLine, invalidProps } from "../commands/commands-ui.js";
import { createChangeQueue, type ChangeQueue } from "../shell/change-queue.js";
import { useSavedText } from "../shell/saved-text.js";
import { VarText } from "../shell/var-text.js";
import { LookSuggestionNotices } from "../widget-looks/look-suggestion-notice.js";
import { suggestionRoute } from "../widget-looks/suggestion-format.js";
import { countProblem, DUCK_STEPS, duckStep, PAGE_TROUBLE, pageListedLine, PLACE_WORDS, placeIndex, readCount, videosLine } from "./sounds-format.js";
import { SmallAlertNow, SoundAlertLook, useSoundAlertHtml, VideoBox } from "./sounds-preview.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

export const ALERT_WORD_HELP: Readonly<Record<(typeof SOUND_ALERT_WORDS)[number], string>> = {
  user: "Who played it, or redeemed its reward",
  sound: "The sound's name with its #",
  count: "How many times it has been played",
};
const ANSWER_WORD_HELP: Readonly<Record<(typeof SOUND_ANSWER_WORDS)[number], string>> = {
  link: "The page's address, or your sounds' names while the page is off",
  user: "Who asked",
  count: "How many sounds are listed",
};

/** The settings as shown (the Core's, with changes on their way), and how to change them. */
export interface SettingsQueue {
  now: SoundsSettings | null;
  /** Changes them, saying in a toast if it was refused. */
  set: (apply: (s: SoundsSettings) => SoundsSettings) => void;
  /** Changes them; null once saved, else why not. */
  change: (apply: (s: SoundsSettings) => SoundsSettings) => Promise<string | null>;
}

export function useSoundsSettings(state: SoundsState | null): SettingsQueue {
  const bridge = useBridge();
  const toaster = useToaster();
  const [shown, setShown] = useState<SoundsSettings | null>(null);
  const queue = useRef<ChangeQueue<SoundsSettings> | null>(null);
  queue.current ??= createChangeQueue<SoundsSettings>(setShown);
  const server = state?.settings;
  useEffect(() => {
    if (server) queue.current!.follow(server);
  }, [server]);
  const change = async (apply: (s: SoundsSettings) => SoundsSettings): Promise<string | null> => {
    let refused: string | null = null;
    const problem = await queue.current!.change(apply, async (core) => {
      const result = await bridge.request("sounds.saveSettings", { settings: apply(core) });
      if (!result.ok) refused = result.reason;
      return result.state.settings;
    });
    return refused ?? problem;
  };
  return {
    now: shown ?? server ?? null,
    change,
    set: (apply) => void change(apply).then((problem) => problem && toaster.show({ kind: "problem", title: "Not saved", text: problem })),
  };
}

export function SoundsSettingsTab({
  state,
  queue,
  offline,
  onStarters,
}: {
  state: SoundsState;
  queue: SettingsQueue;
  offline: boolean;
  onStarters: () => void;
}): ReactElement {
  const s = queue.now ?? state.settings;
  const html = useSoundAlertHtml();
  const saveText = (apply: (s: SoundsSettings, text: string) => SoundsSettings) => (text: string) => queue.change((now) => apply(now, text));

  return (
    <div className="sn-two page-beside">
      <PageColumns beside className="sn-settings">
        <div>
          <div className="sec-head">
            <h2>Every sound</h2>
          </div>
          <div className="card setting-list">
            <NumberSetting
              title="Wait for a new sound"
              text="Each sound starts with this; change any one in its editor"
              unit="seconds"
              label="Seconds"
              value={s.waitSeconds}
              min={0}
              max={SOUNDS_LIMITS.waitSeconds}
              what="The wait"
              disabled={offline}
              save={(n) => queue.change((now) => ({ ...now, waitSeconds: n }))}
            />
            <SettingRow
              toggles
              title="Only while I'm live"
              text="Off stream, a #name in chat does nothing. Test always works."
              control={(names) => <Switch {...names} on={s.liveOnly} disabled={offline} onChange={(liveOnly) => queue.set((now) => ({ ...now, liveOnly }))} />}
            />
            <NumberSetting
              title="Most sounds waiting at once"
              text="With this many waiting their turn, more from chat are ignored until one has played. Alerts and rewards are never turned away."
              unit="sounds"
              label="Sounds"
              value={s.queueMost}
              min={1}
              max={SOUNDS_LIMITS.queue}
              what="Most sounds waiting"
              disabled={offline}
              save={(n) => queue.change((now) => ({ ...now, queueMost: n }))}
            />
            <SettingRow
              toggles
              title="Lower the music while a sound plays"
              text="The same dip as alerts"
              control={(names) => (
                <Switch {...names} on={s.duckMusic} disabled={offline} onChange={(duckMusic) => queue.set((now) => ({ ...now, duckMusic }))} />
              )}
              more={<MusicDip on={s.duckMusic} offline={offline} />}
            />
            <SettingRow
              title="Volume"
              text="Each sound has its own, then the Mixer's Alert sounds volume and Mute alert sounds apply to them all"
              control={
                <a className="btn ghost sm" href="#mixer">
                  Open the mixer
                </a>
              }
            />
          </div>

          <div className="sec-head">
            <h2>The small alert</h2>
          </div>
          <div className="card setting-list">
            <WordsSetting
              title="Words for a new sound"
              text="Each sound can have its own"
              label="Words for a new sound"
              value={s.alert.text}
              max={SOUNDS_LIMITS.alertText}
              words={SOUND_ALERT_WORDS.map((w) => ({ token: `{${w}}`, help: ALERT_WORD_HELP[w] }))}
              disabled={offline}
              save={saveText((now, text) => ({ ...now, alert: { ...now.alert, text } }))}
              name="the small alert's words"
            />
            <SettingRow
              toggles
              title="Show it for a new sound"
              control={(names) => (
                <Switch
                  {...names}
                  aria-label="Show the small alert for a new sound"
                  on={s.alert.on}
                  disabled={offline}
                  onChange={(on) => queue.set((now) => ({ ...now, alert: { ...now.alert, on } }))}
                />
              )}
            />
            <SettingRow
              title="Where it shows"
              text="In the Alerts element of the layout on air"
              control={
                <Segmented
                  label="Where it shows"
                  className="sn-places"
                  value={placeIndex(s.alert.place)}
                  options={SOUND_ALERT_PLACES.map((p) => ({ label: PLACE_WORDS[p] }))}
                  onChange={(i) => {
                    const place = SOUND_ALERT_PLACES[i];
                    if (place && place !== s.alert.place) queue.set((now) => ({ ...now, alert: { ...now.alert, place } }));
                  }}
                />
              }
            />
            <SettingRow
              title="How long it stays"
              text="As long as the sound, at least 3 seconds and at most 8"
              control={<span className="small muted">From your overlay theme</span>}
            />
          </div>
          <LookSuggestionNotices type="sound-alert" onLook={(s) => void (location.hash = suggestionRoute(s.id))} />
          <SoundAlertLook html={html} disabled={offline} />
        </div>
        <div>
          <div className="sec-head">
            <h2>#sounds and the list page</h2>
          </div>
          {state.page.problem && (
            <Banner tone="warn" className="sn-banner" title={PAGE_TROUBLE.title} text={state.page.problem} asWritten actions={<TryNow />} />
          )}
          <div className="card setting-list">
            <ListPage state={state} offline={offline} />
            <WordsSetting
              title="#sounds answers"
              text="With the page's link. While the page is off, the names of your sounds go to chat in its place."
              label="#sounds answers"
              value={s.answer.text}
              max={SOUNDS_LIMITS.answer}
              words={SOUND_ANSWER_WORDS.map((w) => ({ token: `{${w}}`, help: ANSWER_WORD_HELP[w] }))}
              disabled={offline}
              save={saveText((now, text) => ({ ...now, answer: { ...now.answer, text } }))}
              name="the words #sounds answers with"
            />
            <NumberSetting
              title="Wait between answers"
              text="For everyone"
              unit="seconds"
              label="Seconds between answers"
              value={s.answer.waitSeconds}
              min={0}
              max={SOUNDS_LIMITS.waitSeconds}
              what="The wait"
              disabled={offline}
              save={(n) => queue.change((now) => ({ ...now, answer: { ...now.answer, waitSeconds: n } }))}
            />
          </div>
          <p className="small dim sn-foot">
            The page lists only sounds that are on, free and played by typing #: their names and whether each is a video. It never shows who played what, and it
            has no play buttons.
          </p>
        </div>
      </PageColumns>

      <div className="col sn-side">
        <h2 className="sn-side-h">The starter sounds</h2>
        <div className="card col sn-side-card">
          <div className="row">
            <Icon name="package" />
            <b className="grow">{`${state.starters.all} come with ShowSteward`}</b>
            <span className="chip">{`${state.starters.added} added`}</span>
          </div>
          <span className="small muted">
            Short sounds their makers gave to everyone (CC0), so they can be played on stream, changed and shared with no credit needed.
          </span>
          <Button label="Add the starter sounds" size="sm" className="sn-self-start" disabled={offline} onClick={onStarters} />
        </div>
        <h2 className="sn-side-h">On stream</h2>
        <Stage className="sn-stage" label="The small alert on stream">
          {s.alert.on && <SmallAlertNow html={html} place={s.alert.place} text={s.alert.text} user="tin_can_tom" sound="#airhorn" />}
          <VideoBox empty="Sounds widget" />
        </Stage>
        <div className="card col sn-side-card">
          <div className="row">
            <Icon name="video" size="sm" />
            <b className="grow">Videos</b>
          </div>
          <span className="small muted">{videosLine(state.layouts)}</span>
          <a className="btn ghost sm sn-self-start" href="#overlay-layout">
            Overlay layouts
          </a>
        </div>
      </div>
    </div>
  );
}

/** "Try now": sends the list to the relay again. */
function TryNow(): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      label={PAGE_TROUBLE.again}
      size="sm"
      busy={busy}
      onClick={() => {
        setBusy(true);
        bridge
          .request("sounds.sendPage", {})
          .then(
            (r) =>
              toaster.show(
                r.ok ? { kind: "done", title: r.message || "Your list page is up to date" } : { kind: "problem", title: "Still out of date", text: r.reason },
              ),
            () => toaster.show({ kind: "problem", title: "Still out of date", text: NO_ANSWER }),
          )
          .finally(() => setBusy(false));
      }}
    />
  );
}

/** "A page listing your sounds": greyed until the relay is online; on, its address with Copy and Open. */
function ListPage({ state, offline }: { state: SoundsState; offline: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [switching, setSwitching] = useState<boolean | null>(null);
  const page = state.page;
  const on = switching ?? page.on;
  if (!page.available)
    return (
      <SettingRow
        className="sn-unavailable"
        title="A page listing your sounds"
        text="Works once ShowSteward's relay is online."
        control={
          <span className="row sn-page-ctl">
            {page.address && <span className="addr sn-addr">{page.address}</span>}
            <Switch label="A page listing your sounds" on={false} disabled title="Not available yet" onChange={() => undefined} />
          </span>
        }
      />
    );
  const set = async (next: boolean): Promise<void> => {
    setSwitching(next);
    try {
      const result = await bridge.request("sounds.setPage", { on: next });
      if (!result.ok) toaster.show({ kind: "problem", title: next ? "The page was not switched on" : "The page was not switched off", text: result.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not changed", text: whyNot(err, NO_ANSWER) });
    } finally {
      setSwitching(null);
    }
  };
  return (
    <>
      <SettingRow
        toggles
        title="A page listing your sounds"
        text={
          on
            ? pageListedLine(page.listed)
            : "Off. Switched on, #sounds answers with its link instead of the names. The page is on ShowSteward's server, which then holds your channel's name and the listed sounds' names and waits."
        }
        control={(names) => <Switch {...names} on={on} disabled={offline} onChange={(next) => void set(next)} />}
      />
      {on && page.address && (
        <div className="setting sn-page-row">
          <span className="addr grow sn-addr" title={page.address}>
            {page.address}
          </span>
          <Button
            label="Copy"
            icon="copy"
            size="sm"
            onClick={() =>
              void copyText(`https://${page.address}`).then((copied) =>
                toaster.show(copied ? { kind: "done", title: "Link copied" } : { kind: "problem", title: "Not copied" }),
              )
            }
          />
          <a className="btn ghost sm" href={`https://${page.address}`} target="_blank" rel="noopener noreferrer">
            Open <Icon name="external" size="sm" />
          </a>
        </div>
      )}
    </>
  );
}

/** A setting that is a whole number: saved on Enter and when its box is left. */
function NumberSetting({
  title,
  text,
  unit,
  label,
  value,
  min,
  max,
  what,
  disabled,
  save,
}: {
  title: string;
  text: string;
  unit: string;
  label: string;
  value: number;
  min: number;
  max: number;
  what: string;
  disabled: boolean;
  save: (n: number) => Promise<string | null>;
}): ReactElement {
  const ids = useId();
  const box = useSavedText(
    String(value),
    (typed) => {
      const n = readCount(typed, min, max);
      return n === null ? Promise.resolve(countProblem(what, min, max)) : save(n);
    },
    title.toLowerCase(),
  );
  return (
    <SettingRow
      title={title}
      text={
        <>
          {text}
          <ErrorLine id={`${ids}-err`} text={box.error} />
        </>
      }
      control={
        <span className="row sn-num">
          <input className="input num" inputMode="numeric" aria-label={label} disabled={disabled} {...box.bind} {...invalidProps(`${ids}-err`, box.error)} />
          <span className="muted small">{unit}</span>
        </span>
      }
    />
  );
}

/** A setting that is words with Insert chips: saved when its box is left. */
function WordsSetting({
  title,
  text,
  label,
  value,
  max,
  words,
  disabled,
  save,
  name,
}: {
  title: string;
  text: string;
  label: string;
  value: string;
  max: number;
  words: { token: string; help: string }[];
  disabled: boolean;
  save: (text: string) => Promise<string | null>;
  name: string;
}): ReactElement {
  const ids = useId();
  const box = useSavedText(value, save, name);
  return (
    <SettingRow
      className="sn-words-row"
      title={title}
      text={
        <>
          {text}
          <ErrorLine id={`${ids}-err`} text={box.error} />
        </>
      }
      control={
        <div className="sn-words">
          <VarText
            label={label}
            rows={1}
            value={box.value}
            maxLength={max}
            values={words}
            disabled={disabled}
            onChange={(t) => box.set(t.replace(/\n/g, " "))}
            onFocus={box.bind.onFocus}
            onBlur={box.bind.onBlur}
            onKeyDown={(e) => box.bind.onKeyDown(e as unknown as KeyboardEvent<HTMLInputElement>)}
            {...invalidProps(`${ids}-err`, box.error)}
          />
        </div>
      }
    />
  );
}

/**
 * How far "Lower the music" dips it: the music's own dip, the same one alerts use, so it is read from and saved to
 * the music's settings (`music.getSettings`, `music.setSettings({ duckBy })`), never Sounds' own.
 */
function MusicDip({ on, offline }: { on: boolean; offline: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [duckBy, setDuckBy] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    bridge.request("music.getSettings", {}).then(
      (settings) => current && setDuckBy(settings.duckBy),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [bridge]);
  const choose = async (i: number): Promise<void> => {
    const step = DUCK_STEPS[i];
    if (!step) return;
    const was = duckBy;
    setDuckBy(step.duckBy);
    try {
      const saved = await bridge.request("music.setSettings", { duckBy: step.duckBy });
      setDuckBy(saved.duckBy);
    } catch (err) {
      setDuckBy(was);
      toaster.show({ kind: "problem", title: "The music's dip was not changed", text: whyNot(err, NO_ANSWER) });
    }
  };
  const usable = on && !offline && duckBy !== null;
  return (
    <div className="row sn-dip">
      <span className="small muted">How far</span>
      <Segmented
        label="How far the music is lowered"
        value={duckBy === null ? 1 : duckStep(duckBy)}
        options={DUCK_STEPS.map((step) => ({ label: step.label, disabled: !usable }))}
        onChange={(i) => void choose(i)}
      />
    </div>
  );
}
