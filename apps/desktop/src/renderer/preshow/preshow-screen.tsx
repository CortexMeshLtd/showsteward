/**
 * S-39 Pre-show check (Studio, Your show, Running order), mock-up docs/v2/mockups/studio.html "S-39": what the check
 * looks at, which microphone is the streamer's, with a meter of what OBS hears, and their own reminders. Every
 * change saves at once with all of the settings, and the page follows `preshow.state`. Its "Alerts and overlay" line
 * names each scene's layout source once each layout has its own (decision 61).
 */
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type ReactElement } from "react";
import { PRESHOW_LIMITS, PRESHOW_LISTEN_AGAIN_MS, type PreshowKind, type PreshowReminder, type PreshowState } from "@showsteward/protocol";
import { Button, Icon, PageColumns, PageHeader, Switch, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useLayouts } from "../overlays/overlay-frame.js";
import { createPlaces } from "../shell/put-back.js";
import { useSavedText } from "../shell/saved-text.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { MeterBar } from "./meter-bar.js";
import {
  addReminder,
  alertsLookText,
  canAddReminder,
  REMINDERS_FULL,
  microphoneChoices,
  movedWords,
  moveReminder,
  putReminderBack,
  reminderProblem,
  removeReminder,
  renameReminder,
  type SettingsChange,
} from "./preshow-format.js";
import { useMicrophoneLevel, usePreshow } from "./use-preshow.js";

const LOOKS: readonly { kind: PreshowKind; icon: IconName; title: string; text: string }[] = [
  {
    kind: "obs",
    icon: "obs",
    title: "OBS and your scenes",
    text: "Connected, with every scene your show and the panic button use",
  },
  {
    kind: "microphone",
    icon: "mic",
    title: "Microphone",
    text: "Not muted, and it hears you when you say something. With the mixer on, your game's sound too, whatever scene is on",
  },
  {
    kind: "stream-info",
    icon: "edit",
    title: "Title and category",
    text: "Both filled in, and the title not the same as last time",
  },
  // Its words are alertsLookText's.
  { kind: "alerts", icon: "bell", title: "Alerts and overlay", text: "" },
  { kind: "music", icon: "music", title: "Music", text: "Something to play, allowed on stream, and heard in OBS" },
  { kind: "donations", icon: "dollar", title: "Donations", text: "Each service you use is connected" },
];

type Save = (change: SettingsChange, quiet?: boolean) => Promise<string | null>;

export function PreshowScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const { state, save } = usePreshow();
  const offline = connection !== "connected";
  const perLayout = useLayouts(connection).state?.perLayout === true;
  return (
    <section className="ck-page" aria-labelledby="ck-title">
      <PageHeader
        crumbs={studioCrumbs("running-order", { label: "Pre-show check" })}
        title="Pre-show check"
        headingId="ck-title"
        lead="One press on the dashboard says you are ready, or what isn't. It also runs when you press Start show."
      />
      {state ? (
        <div className="ed page-beside">
          <PageColumns beside>
            <LooksAt state={state} offline={offline} save={save} perLayout={perLayout} />
            <Reminders list={state.settings.reminders} offline={offline} save={save} />
          </PageColumns>
          <MicrophoneCard name={state.mixed ?? state.settings.microphone ?? state.found} mixed={state.mixed !== null} offline={offline} />
        </div>
      ) : (
        <p className="muted">{offline ? "The check's settings show here once ShowSteward's background service is running." : "Loading…"}</p>
      )}
    </section>
  );
}

function LooksAt({
  state: { settings, found, microphones, mixed },
  offline,
  save,
  perLayout,
}: {
  state: PreshowState;
  offline: boolean;
  save: Save;
  perLayout: boolean;
}): ReactElement {
  return (
    <section className="sec" aria-labelledby="ck-looks">
      <h2 id="ck-looks">What it looks at</h2>
      <div className="panel">
        {LOOKS.map(({ kind, icon, title, text }) => (
          <div key={kind} className="ck-kind" data-kind={kind}>
            <Icon name={icon} />
            <div>
              <b>{title}</b>
              <span className="s" data-testid={kind === "alerts" ? "preshow-alerts-text" : undefined}>
                {kind === "alerts" ? alertsLookText(perLayout) : text}
              </span>
            </div>
            {kind === "microphone" && mixed !== null && <span className="small muted truncate">{mixed}, in the mixer</span>}
            {kind === "microphone" && mixed === null && (
              <select
                className="select"
                aria-label="Your microphone in OBS"
                value={settings.microphone ?? ""}
                disabled={offline}
                onChange={(e) => {
                  const microphone = e.currentTarget.value || null;
                  void save((s) => ({ ...s, microphone }));
                }}
              >
                {microphoneChoices(settings.microphone, found, microphones).map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
            <Switch
              label={title}
              on={settings.looksAt[kind]}
              disabled={offline}
              onChange={(on) => void save((s) => ({ ...s, looksAt: { ...s.looksAt, [kind]: on } }))}
            />
          </div>
        ))}
      </div>
      <p className="small dim">Things you don't use, such as music, are left out by themselves.</p>
    </section>
  );
}

// ---------------------------------------------------------------- the reminders

/** For Undo. Outside the page, as the toast with Undo stays when the page is left. */
const places = createPlaces();

const newReminder = (text: string): PreshowReminder => ({
  id: `rm-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`,
  text,
});

function Reminders({ list, offline, save }: { list: readonly PreshowReminder[]; offline: boolean; save: Save }): ReactElement {
  const toaster = useToaster();
  const rows = useRef<HTMLUListElement>(null);
  const add = useRef<HTMLInputElement>(null);
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<{ id: string; below: boolean } | null>(null);
  const [said, setSaid] = useState("");
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [focusGrip, setFocusGrip] = useState<{ id: string } | null>(null);
  const full = !canAddReminder(list);

  // One moved from the keyboard has focus on its grip, wherever it is now.
  useLayoutEffect(() => {
    if (!focusGrip) return;
    rows.current?.querySelector<HTMLElement>(`[data-reminder="${focusGrip.id}"] .alerts-grip`)?.focus();
  }, [focusGrip]);

  const move = (id: string, to: number): void => {
    if (to < 0 || to >= list.length || list[to]?.id === id) return;
    setSaid(movedWords(to, list.length));
    void save(moveReminder(id, to));
  };
  const gripKeys = (id: string, at: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    move(id, at + (event.key === "ArrowUp" ? -1 : 1));
    setFocusGrip({ id });
  };
  const dropOn = (id: string, at: number) => ({
    onDragOver: (event: DragEvent<HTMLLIElement>) => {
      if (dragged.current === null) return;
      event.preventDefault();
      const from = list.findIndex((r) => r.id === dragged.current);
      const next = dragged.current === id ? null : { id, below: from < at };
      if (next?.id !== over?.id || next?.below !== over?.below) setOver(next);
    },
    onDrop: (event: DragEvent<HTMLLIElement>) => {
      const from = dragged.current;
      if (from === null) return;
      event.preventDefault();
      setOver(null);
      move(from, at);
    },
  });
  const undo = async (reminder: PreshowReminder, order: readonly string[]): Promise<void> => {
    // Asked of the reminders the Core has by then: the list may have filled up since, here or in another window.
    let there = true;
    const problem = await save((settings) => {
      const next = putReminderBack(reminder, order)(settings);
      there = next.reminders.some((r) => r.id === reminder.id);
      return next;
    });
    if (problem !== null || there) return;
    toaster.show({ kind: "problem", title: "Reminder not put back", text: `${REMINDERS_FULL} Remove one, then add "${reminder.text}" again.` });
  };
  const remove = async (reminder: PreshowReminder, at: number): Promise<void> => {
    const next = list[at + 1] ?? list[at - 1];
    if (next) setFocusGrip({ id: next.id });
    else add.current?.focus();
    const order = places.order(list.map((r) => r.id));
    if ((await save(removeReminder(reminder.id))) !== null) return;
    toaster.show({
      kind: "done",
      title: "Reminder removed",
      text: reminder.text,
      lifetimeMs: 10_000,
      action: { label: "Undo", run: () => void undo(reminder, order) },
    });
  };
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const words = text.trim();
    if (words === "" || full || offline) return;
    const why = reminderProblem(words);
    if (why !== null) return setProblem(why);
    setText("");
    setProblem(null);
    const refused = await save(addReminder(newReminder(words)), true);
    if (refused === null) return;
    // What was typed comes back, unless the next one is being typed already.
    setText((now) => now || words);
    setProblem(refused);
  };

  return (
    <section className="sec" aria-labelledby="ck-reminders">
      <h2 id="ck-reminders">Your reminders</h2>
      <p className="small muted">Yours to tick off. They never stop you starting, and they clear themselves after each stream.</p>
      {list.length > 0 && (
        <ul className="panel ck-reminders" aria-labelledby="ck-reminders" ref={rows}>
          {list.map((reminder, i) => (
            <li
              key={reminder.id}
              data-reminder={reminder.id}
              data-over={over?.id === reminder.id ? (over.below ? "below" : "above") : undefined}
              {...dropOn(reminder.id, i)}
            >
              <button
                className="alerts-grip hit"
                type="button"
                draggable={!offline}
                disabled={offline}
                aria-label={`Move ${reminder.text}, ${i + 1} of ${list.length}`}
                title="Drag to move, or use the up and down arrow keys"
                onKeyDown={gripKeys(reminder.id, i)}
                onDragStart={(event) => {
                  dragged.current = reminder.id;
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", reminder.text);
                  const row = event.currentTarget.closest("li");
                  if (row) event.dataTransfer.setDragImage(row, 12, 12);
                }}
                onDragEnd={() => {
                  dragged.current = null;
                  setOver(null);
                }}
              >
                <Icon name="grip" size="sm" />
              </button>
              <ReminderBox reminder={reminder} offline={offline} save={save} />
              <Button
                label={`Remove ${reminder.text}`}
                asWritten
                icon="x"
                iconOnly
                variant="ghost"
                size="sm"
                disabled={offline}
                onClick={() => void remove(reminder, i)}
              />
            </li>
          ))}
        </ul>
      )}
      <span className="sr-only" role="status">
        {said}
      </span>
      <form className="row ck-add" onSubmit={(event) => void submit(event)}>
        <input
          ref={add}
          className="input"
          placeholder="Add a reminder, then Enter"
          aria-label="Add a reminder"
          aria-invalid={problem !== null}
          aria-describedby={problem !== null ? "ck-add-problem" : undefined}
          maxLength={PRESHOW_LIMITS.reminder}
          value={text}
          disabled={offline || full}
          onChange={(e) => {
            setText(e.currentTarget.value);
            setProblem(null);
          }}
        />
        <Button label="Add" type="submit" disabled={offline || full} />
      </form>
      {problem !== null && (
        <p className="small ck-bad" id="ck-add-problem" role="alert">
          {problem}
        </p>
      )}
      {full && <p className="small dim">{REMINDERS_FULL} Remove one to add another.</p>}
    </section>
  );
}

function ReminderBox({ reminder, offline, save }: { reminder: PreshowReminder; offline: boolean; save: Save }): ReactElement {
  const box = useSavedText(
    reminder.text,
    (text) => {
      const why = reminderProblem(text);
      return why === null ? save(renameReminder(reminder.id, text.trim()), true) : Promise.resolve(why);
    },
    "this reminder",
  );
  return (
    <div>
      <input className="input" aria-label="Reminder" maxLength={PRESHOW_LIMITS.reminder} disabled={offline} aria-invalid={box.error !== null} {...box.bind} />
      {box.error !== null && (
        <span className="small ck-bad" role="alert">
          {box.error}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the microphone

/** `mixed`: the mixer has it, so the mixer is what hears it (decision 81). */
function MicrophoneCard({ name, mixed, offline }: { name: string | null; mixed: boolean; offline: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const obs = useTopic("obs.state");
  const here = !offline && obs?.status === "connected";
  const listening = here && name !== null;
  const level = useMicrophoneLevel(listening);
  const [listener] = useState(() => crypto.randomUUID());
  const [waited, setWaited] = useState(false);

  // The Core listens for as long as this asks; a window that has gone asks no more.
  useEffect(() => {
    if (!listening) return;
    const ask = (on: boolean): void => void bridge.request("preshow.listen", { on, listener }).catch(() => undefined);
    ask(true);
    const again = setInterval(() => ask(true), PRESHOW_LISTEN_AGAIN_MS);
    return () => {
      clearInterval(again);
      ask(false);
    };
  }, [bridge, listener, listening]);

  // OBS says nothing of a microphone that isn't in use.
  const silent = listening && level === null;
  useEffect(() => {
    setWaited(false);
    if (!silent) return;
    const timer = setTimeout(() => setWaited(true), 2_000);
    return () => clearTimeout(timer);
  }, [silent, name]);

  const unmute = async (): Promise<void> => {
    try {
      if (mixed) await bridge.request("mixer.update", { id: "mic", change: { muted: false } });
      else await bridge.request("obs.setInputMuted", { inputName: name ?? "", muted: false });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not unmuted", text: failureText(err, "change") });
    }
  };
  let words: ReactElement;
  if (!here) words = <span className="small muted">OBS isn't connected, so there is nothing to hear.</span>;
  else if (name === null) words = <span className="small muted">Choose your microphone first.</span>;
  else if (level?.muted)
    words = (
      <div className="row">
        <span className="small ck-warn grow">{mixed ? `${name} is muted in the mixer` : `${name} is muted in OBS`}</span>
        <Button label="Unmute" size="sm" onClick={() => void unmute()} />
      </div>
    );
  else if (level?.heard) words = <span className="small ck-good">{mixed ? "The mixer hears you" : "OBS hears you"}</span>;
  else if (waited)
    words = (
      <span className="small ck-warn">{mixed ? `The mixer sends nothing for ${name}.` : `OBS sends nothing for ${name}. Is it in the scene you are on?`}</span>
    );
  else words = <span className="small muted">Listening</span>;

  return (
    <aside className="ed-side" aria-labelledby="ck-mic">
      <h2 id="ck-mic" className="panel-title">
        Your microphone
      </h2>
      <div className="card col ck-mic">
        <p className="small muted">Say something to see it move. This is what {mixed ? "the mixer" : "OBS"} hears, before anything is sent to viewers.</p>
        <MeterBar level={level?.level ?? 0} />
        <div role="status">{words}</div>
      </div>
      <p className="small dim">
        {mixed
          ? "The mixer has your microphone, so it is tested in any scene. Change it on the Mixer page."
          : "If OBS has more than one microphone, choose the one you talk into."}
      </p>
    </aside>
  );
}
