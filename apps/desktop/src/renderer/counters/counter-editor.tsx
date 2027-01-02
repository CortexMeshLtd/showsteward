/**
 * S-28 the counter editor (Studio › Counters › Deaths), built to the approved mock-up with
 * decision 36's answers: Name; Count (count now with − and +, changes by, lowest it can go, start
 * each stream at, Reset to the lowest value); Change it from chat (the command, its four forms, who
 * can change it and who can ask, the reply with {count}, the wait between changes); Hotkeys and deck
 * buttons; Show on stream (where, line up, number size). The preview on the right shows the card on
 * stream, a close-up and what chat would see.
 *
 * Every field saves by itself: text and numbers when they lose focus or on Enter; switches, choices
 * and the slider at once. The Core checks each change and its words show under the field. A new counter
 * (#counters/new) is made when Save is pressed, with the name, count, step and lowest value typed so
 * far; the page then carries on as that counter's editor.
 *
 * Hotkeys (roadmap 11.2) are set here as on S-20 Hotkeys, and show there too: Add, Take away and
 * Reset, each with its status. Below them, the web deck's buttons for this counter (S-22) and "Add a
 * deck button", which puts one on the phone deck's first page of buttons with room and opens the deck editor.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import {
  COUNTER_ALIGNS,
  COUNTER_POSITIONS,
  COUNTERS_LIMITS,
  type CounterAlign,
  type CounterChat,
  type CounterPosition,
  type CounterUpdate,
  type CounterView,
} from "@showsteward/protocol";
import {
  Badge,
  Button,
  buttonClass,
  EditorFooter,
  Icon,
  PageHeader,
  Segmented,
  SettingRow,
  sliderFill,
  Switch,
  useConfirm,
  useToaster,
  spell,
} from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { ErrorLine, invalidProps } from "../commands/commands-ui.js";
import { VarText } from "../shell/var-text.js";
import { CounterDeckButtons } from "../decks/counter-deck.js";
import { useCounterChange, useCounterWhere, useSwitch, type CountersData } from "./counters-data.js";
import { CounterHotkeys } from "../hotkeys/counter-hotkeys.js";
import { layoutRoute } from "../overlays/layouts-format.js";
import { useDelayedSave } from "../shell/delayed-save.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { useSavedText, type SavedTextField, type SaveText } from "../shell/saved-text.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import {
  chatForms,
  numberText,
  POSITION_LABELS,
  readWhole,
  REPLY_VALUES,
  replyText,
  resetLabel,
  ROLE_CHOICES,
  roleBadges,
  whereText,
  whoCanText,
} from "./counters-format.js";

const SLIDER_SAVE_MS = 250;
const ALIGN_LABELS: Readonly<Record<CounterAlign, string>> = { left: "Left", center: "Centre", right: "Right" };
type SaveState = "idle" | "saving" | "saved" | "failed";

/** A sample viewer for each level, for the preview's "isn't allowed" line. */
const NOT_ALLOWED: Readonly<Record<Exclude<CounterChat["changeBy"], "everyone">, string>> = {
  followers: "doesn't follow",
  subscribers: "isn't a sub",
  vips: "isn't a VIP or a mod",
  moderators: "isn't a mod",
};

export interface CounterEditorProps {
  /** The counter, or null while it is a new one with no name yet. */
  counter: CounterView | null;
  data: CountersData;
  /** A new counter was made: the page becomes its editor. */
  onCreated: (id: string) => void;
}

export function CounterEditor({ counter, data, onCreated }: CounterEditorProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const change = useCounterChange(bridge, data.put);
  const uid = useId();
  const ids = (name: string): string => `${uid}-${name}`;
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [speaker, setSpeaker] = useState({ name: "you", bot: false });
  const [fromNote, setFromNote] = useState("Replies are sent from your own Twitch account, or your bot account if you set one up.");
  const id = counter?.id ?? null;
  const prefix = data.list?.prefix ?? "!";
  // A new counter's settings until Save makes it.
  const [pending, setPendingState] = useState({ name: "", label: null as string | null, value: 0, step: 1, min: 0 });
  const pendingNow = useRef(pending);
  const setPending = (next: Partial<typeof pending>): void => {
    pendingNow.current = { ...pendingNow.current, ...next };
    setPendingState(pendingNow.current);
  };
  const [nameless, setNameless] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [auth, chat] = await Promise.all([bridge.request("twitch.getAuth", {}), bridge.request("chat.getState", {})]);
        const bot = chat.automaticFrom === "bot" && auth.bot.account;
        const who = bot ? auth.bot.account : auth.broadcaster.account;
        if (who) setSpeaker({ name: who.displayName || who.login, bot: Boolean(bot) });
        if (bot && who) setFromNote(`Replies are sent from your bot account, ${who.displayName || who.login}.`);
      } catch {
        // Not signed in or not running: the preview says "you".
      }
    })();
  }, [bridge]);

  /** Sends a change to the counter's settings; answers with the Core's words if it refuses. */
  const update = async (changes: CounterUpdate["changes"]): Promise<string | null> => {
    if (!id) return null;
    setSaveState("saving");
    try {
      data.put(await bridge.request("counters.update", { id, changes }));
      setSaveState("saved");
      return null;
    } catch (err) {
      setSaveState("failed");
      return failureText(err, "save");
    }
  };

  /** Save, on a new counter. Null when it was made, else why not, which shows under the name. */
  const create = async (): Promise<string | null> => {
    const { label: words, name: typed, ...numbers } = pendingNow.current;
    const refuse = (why: string): string => {
      setSaveState("failed");
      setNameless(why);
      document.getElementById(ids("name"))?.focus();
      return why;
    };
    if (typed.trim() === "") return refuse("Give the counter a name.");
    setSaveState("saving");
    setCreating(true);
    try {
      const made = await bridge.request("counters.create", { name: typed.trim(), ...(words !== null ? { label: words } : {}), ...numbers });
      data.put(made);
      setSaveState("saved");
      onCreated(made.id);
      // The Save button has gone.
      document.getElementById(ids("title"))?.focus({ preventScroll: true });
      return null;
    } catch (err) {
      return refuse(failureText(err, "save"));
    } finally {
      setCreating(false);
    }
  };

  const place = async (request: { show: boolean; position?: CounterPosition; align?: CounterAlign; fontSize?: number }): Promise<void> => {
    if (!id) return;
    setSaveState("saving");
    try {
      data.put(await bridge.request("counters.place", { id, ...request }));
      setSaveState("saved");
    } catch (err) {
      setSaveState("failed");
      toaster.show({ kind: "problem", title: "Not changed on stream", text: failureText(err, "change") });
    }
  };

  const whole = (save: (n: number) => Promise<string | null>, what: string, min: number, max: number): SaveText => {
    return async (text) => {
      const n = readWhole(text);
      if (n === null || n < min || n > max) return `${what} must be a whole number from ${numberText(min)} to ${numberText(max)}.`;
      return save(n);
    };
  };

  const editing = counter?.name ?? "this counter";
  const name = useSavedText(
    counter?.name ?? pending.name,
    (text) => {
      const trimmed = text.trim();
      if (!id) {
        setPending({ name: text });
        setNameless(null);
        return Promise.resolve(null);
      }
      return trimmed ? update({ name: trimmed }) : Promise.resolve("Give the counter a name.");
    },
    editing,
  );
  const nameError = name.error ?? nameless;
  const label = useSavedText(
    counter?.label ?? pending.label ?? "",
    async (text) => {
      if (!id) {
        setPending({ label: text });
        return null;
      }
      return update({ label: text });
    },
    editing,
  );
  const value = useSavedText(
    String(counter?.value ?? pending.value),
    whole(
      async (n) => {
        if (!id) {
          setPending({ value: n });
          return null;
        }
        return (await change({ id, op: "set", value: n })) ? null : "The count did not change.";
      },
      "The count",
      COUNTERS_LIMITS.minValue,
      COUNTERS_LIMITS.maxValue,
    ),
    editing,
  );
  const step = useSavedText(
    String(counter?.step ?? pending.step),
    whole(
      async (n) => {
        if (!id) {
          setPending({ step: n });
          return null;
        }
        return update({ step: n });
      },
      "Changes by",
      1,
      COUNTERS_LIMITS.maxStep,
    ),
    editing,
  );
  const min = useSavedText(
    String(counter?.min ?? pending.min),
    whole(
      async (n) => {
        if (!id) {
          setPending({ min: n });
          return null;
        }
        return update({ min: n });
      },
      "The lowest it can go",
      COUNTERS_LIMITS.minValue,
      COUNTERS_LIMITS.maxValue,
    ),
    editing,
  );
  const startAt = useSavedText(
    counter?.startAt === null || counter?.startAt === undefined ? String(counter?.min ?? 0) : String(counter.startAt),
    whole((n) => update({ startAt: n }), "Start each stream at", COUNTERS_LIMITS.minValue, COUNTERS_LIMITS.maxValue),
    editing,
  );
  const command = useSavedText(
    counter?.chat.command ?? "",
    (text) => {
      const trimmed = text.trim().replace(/^!/, "").toLowerCase();
      if (!trimmed) return Promise.resolve("Type the command viewers use, such as deaths.");
      return update({ chat: { command: trimmed } });
    },
    editing,
  );
  const reply = useSavedText(counter?.chat.reply ?? "", (text) => update({ chat: { reply: text } }), editing);
  const wait = useSavedText(
    String(counter?.chat.waitSeconds ?? 5),
    whole((n) => update({ chat: { waitSeconds: n } }), "The wait", 0, COUNTERS_LIMITS.maxWaitSeconds),
    editing,
  );

  // After the boxes' own guards, which put what is being typed into `pending`.
  useLeaveGuard({
    name: () => pendingNow.current.name.trim() || "this counter",
    dirty: () => id === null && pendingNow.current.name.trim() !== "",
    save: async () => (await create()) ?? true,
  });

  // Number size: the slider shows its own value while it moves, and saves a moment after it stops.
  const [size, setSize] = useState<number | null>(null);
  const sizes = useDelayedSave<"size", number>(
    SLIDER_SAVE_MS,
    (_, n) =>
      void place({ show: true, fontSize: n }).finally(() => {
        // Moved again meanwhile: the newer size waits to be saved.
        if (!sizes.waiting()) setSize(null);
      }),
  );
  const moveSize = (n: number): void => {
    setSize(n);
    sizes.later("size", n);
  };

  const startSwitch = useSwitch(counter?.startAt !== null && counter?.startAt !== undefined, (on) =>
    update({ startAt: on ? (readWhole(startAt.value) ?? counter?.min ?? 0) : null }),
  );
  const chatSwitch = useSwitch(counter?.chat.enabled ?? false, (on) => update({ chat: { enabled: on } }));
  const showSwitch = useSwitch(counter?.onStream !== null && counter?.onStream !== undefined, (on) => place({ show: on }));
  /** A useSwitch as the shared Switch takes it. */
  const switchProps = (s: ReturnType<typeof useSwitch>): { on: boolean; onChange: (on: boolean) => void } => ({
    on: s.checked,
    onChange: (on) => s.onChange({ currentTarget: { checked: on } }),
  });

  const shownName = counter?.name ?? (name.value.trim() || "New counter");
  const onStream = counter?.onStream ?? null;
  const layoutsWhere = useCounterWhere(counter?.id ?? null);
  const fontSize = size ?? onStream?.fontSize ?? 96;
  const stageLabel = counter ? counter.label : (pending.label ?? name.value.trim());
  const count = counter?.value ?? pending.value;
  const chat = counter?.chat ?? null;
  const disabled = id === null;
  const stepWords = numberText(counter?.step ?? 1);
  const hotkeyLabels = {
    "counters.add": `Add ${stepWords}`,
    "counters.subtract": `Take ${stepWords} away`,
    "counters.reset": counter ? resetLabel(counter) : "Reset",
  } as const;

  const reset = async (): Promise<void> => {
    if (!counter) return;
    const yes = await confirm({
      title: `Reset ${counter.name} to ${numberText(counter.min)}?`,
      body: `It's ${numberText(counter.value)} now. Viewers see the new number straight away.`,
      confirmLabel: "Reset",
      cancelLabel: `Keep ${numberText(counter.value)}`,
      tone: "primary",
      icon: "refresh",
    });
    if (yes) await change({ id: counter.id, op: "reset" });
  };

  const remove = async (): Promise<void> => {
    if (!counter) return;
    const parts = [
      "The count",
      ...(counter.chat.enabled ? [`the ${prefix}${counter.chat.command} command`] : []),
      ...(counter.onStream ? ["its place on your overlay"] : []),
    ];
    const removed = parts.length === 1 ? "The count is" : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]} are`;
    const yes = await confirm({
      title: `Delete ${counter.name}?`,
      body: `${removed} removed. To keep the number but hide it, switch off "Show on stream" instead.`,
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      icon: "trash",
    });
    if (!yes) return;
    try {
      await bridge.request("counters.remove", { id: counter.id });
      toaster.show({ kind: "done", title: `Deleted ${counter.name}` });
      location.hash = "#counters";
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not deleted", text: failureText(err, "delete") });
    }
  };

  const statusText =
    saveState === "saving" ? "Saving…" : saveState === "failed" ? "Not saved" : saveState === "saved" ? "Saved a moment ago" : id ? "Saved" : "Not saved yet";

  const numberBox = (
    field: SavedTextField,
    key: string,
    labelText: string,
    help: ReactNode,
    around?: { before?: ReactNode; after?: ReactNode },
    isDisabled = false,
  ): ReactElement => (
    <div className="field">
      <label htmlFor={ids(key)}>{labelText}</label>
      <div className="row ctr-num-row">
        {around?.before}
        <input
          id={ids(key)}
          className="input num ctr-num"
          inputMode="numeric"
          disabled={isDisabled}
          {...field.bind}
          {...invalidProps(ids(`${key}-err`), field.error, ids(`${key}-help`))}
        />
        {around?.after}
      </div>
      <ErrorLine id={ids(`${key}-err`)} text={field.error} />
      <span className="help" id={ids(`${key}-help`)}>
        {help}
      </span>
    </div>
  );

  // ---------- the preview's chat ----------
  const cmd = `${prefix}${chat?.command || "counter"}`;
  const say = (n: number, user: string): string => replyText(chat?.reply ?? "", { count: n, user, label: stageLabel || shownName });
  const chatLines: ReactElement[] = [];
  const line = (key: string, who: ReactNode, text: string, sys = false): void => {
    chatLines.push(
      <div className={sys ? "chat-line sys" : "chat-line"} key={key}>
        <time className="chat-time">21:0{chatLines.length < 2 ? 4 : chatLines.length < 4 ? 5 : 6}</time>
        <div className="chat-body">
          {who}
          {text}
        </div>
      </div>,
    );
  };
  const you = (
    <>
      <Badge kind={speaker.bot ? "plain" : "host"}>{speaker.bot ? "bot" : "you"}</Badge>
      <span className="chat-who cmd-speaker">{speaker.name}</span>
      {": "}
    </>
  );
  if (chat?.enabled) {
    const after = count + (counter?.step ?? 1);
    line(
      "mod",
      <>
        <Badge kind="mod">mod</Badge>
        <span className="chat-who ctr-mod">PixelWarden</span>
        {": "}
      </>,
      `${cmd} +`,
    );
    if (chat.reply.trim()) line("mod-reply", you, say(after, "PixelWarden"));
    if (chat.changeBy !== "everyone") {
      line(
        "viewer",
        <>
          <span className="chat-who ctr-viewer">tin_can_tom</span>
          {": "}
        </>,
        `${cmd} +`,
      );
      line("viewer-no", null, `Nothing happens: tin_can_tom ${NOT_ALLOWED[chat.changeBy]}`, true);
    }
    line(
      "ask",
      <>
        <span className="chat-who ctr-asker">mossy_owl</span>
        {": "}
      </>,
      cmd,
    );
    if (chat.askBy !== "everyone") line("ask-no", null, `Nothing happens: only ${whoCanText(chat.askBy).toLowerCase()} can ask`, true);
    else if (chat.reply.trim()) line("ask-reply", you, say(after, "mossy_owl"));
  }

  const card = (className: string): ReactElement => (
    <div className={className} data-align={onStream?.align ?? "center"}>
      {stageLabel && <span className="lab">{stageLabel}</span>}
      <b>{numberText(count)}</b>
    </div>
  );

  const head = (
    <PageHeader
      crumbs={studioCrumbs("counters", { label: shownName, asWritten: true })}
      title={<>{shownName}</>}
      headingId={ids("title")}
      lead={
        counter ? (
          <>{`Shows on stream as "${[counter.label, numberText(counter.value)].filter(Boolean).join(" ")}". Saved as it changes, stored locally on this computer where we have no access to it, so it is still there after a restart.`}</>
        ) : (
          "Give it a name, then press Save. From then on everything saves as you change it."
        )
      }
    />
  );

  const main = (
    <div className="ctr-ed-main">
      <div className="sect">
        <h2 className="sec-title">Name and label</h2>
        <div className="grid g2 ctr-g2">
          <div className="field">
            <label htmlFor={ids("name")}>Name</label>
            <input
              id={ids("name")}
              className="input"
              maxLength={COUNTERS_LIMITS.name}
              autoFocus={!counter}
              {...name.bind}
              {...invalidProps(ids("name-err"), nameError, ids("name-help"))}
            />
            <ErrorLine id={ids("name-err")} text={nameError} />
            <span className="help" id={ids("name-help")}>
              What you call it in ShowSteward, on the dashboard and in rules.
            </span>
          </div>
          <div className="field">
            <label htmlFor={ids("label")}>Text on stream</label>
            <input
              id={ids("label")}
              className="input"
              maxLength={COUNTERS_LIMITS.label}
              placeholder={counter ? undefined : "The name, unless you type something else"}
              {...label.bind}
              {...invalidProps(ids("label-err"), label.error, ids("label-help"))}
            />
            <ErrorLine id={ids("label-err")} text={label.error} />
            <span className="help" id={ids("label-help")}>
              Shown above the number. Leave it empty to show only the number.
            </span>
          </div>
        </div>
      </div>

      <div className="sect">
        <h2 className="sec-title">Count</h2>
        <div className="grid g3 ctr-g3">
          {numberBox(value, "value", "Count now", "A new counter starts at the number you type here.", {
            before: (
              <Button
                label={`Take ${numberText(counter?.step ?? 1)} away`}
                icon="min"
                iconOnly
                title={`Take ${numberText(counter?.step ?? 1)} away`}
                disabled={disabled || (counter !== null && counter.value <= counter.min)}
                onClick={() => counter && void change({ id: counter.id, op: "subtract" })}
              />
            ),
            after: (
              <Button
                label={`Add ${numberText(counter?.step ?? 1)}`}
                icon="plus"
                iconOnly
                title={`Add ${numberText(counter?.step ?? 1)}`}
                disabled={disabled}
                onClick={() => counter && void change({ id: counter.id, op: "add" })}
              />
            ),
          })}
          {numberBox(step, "step", "Changes by", "For each − or +, and each command without a number. 1 to 1,000.")}
          {numberBox(min, "min", "Lowest it can go", "Taking away stops here, and Reset goes here.")}
        </div>
        <SettingRow
          className="ctr-start"
          title="Start each stream at"
          text="When your stream starts, the count goes to this number."
          control={(names) => <Switch {...names} disabled={disabled} {...switchProps(startSwitch)} />}
          more={
            startSwitch.checked && (
              <div className="field">
                <input
                  className="input num ctr-num"
                  inputMode="numeric"
                  aria-label="The count each stream starts at"
                  disabled={disabled}
                  {...startAt.bind}
                  {...invalidProps(ids("start-err"), startAt.error)}
                />
                <ErrorLine id={ids("start-err")} text={startAt.error} />
              </div>
            )
          }
        />
        <div className="row ctr-count-row">
          <Button label={counter ? resetLabel(counter) : "Reset"} icon="refresh" variant="ghost" size="sm" disabled={disabled} onClick={() => void reset()} />
        </div>
      </div>

      <div className="sect" aria-disabled={disabled ? "true" : undefined}>
        <div className="sec-head ctr-switch-head">
          <h2 className="sec-title">
            <label htmlFor={ids("chat-on")}>Change it from chat</label>
          </h2>
          <Switch id={ids("chat-on")} disabled={disabled} {...switchProps(chatSwitch)} />
        </div>
        <div className="field">
          <label htmlFor={ids("command")}>Command</label>
          <input
            id={ids("command")}
            className="input mono ctr-command"
            disabled={disabled}
            {...command.bind}
            value={command.value ? `${prefix}${command.value.replace(/^!/, "")}` : ""}
            onChange={(event) => command.set(event.currentTarget.value.replace(/^!/, ""))}
            {...invalidProps(ids("command-err"), command.error)}
          />
          <ErrorLine id={ids("command-err")} text={command.error} />
        </div>
        <div className="panel ctr-forms-panel">
          <table className="table forms ctr-forms">
            <caption className="sr-only">What viewers can type</caption>
            <thead>
              <tr>
                <th scope="col">Typed in chat</th>
                <th scope="col">What happens</th>
                <th scope="col">Who can</th>
              </tr>
            </thead>
            <tbody>
              {chatForms(chat?.command ?? "", counter?.step ?? 1, prefix).map((form, i) => (
                <tr key={form.typed}>
                  <td className="mono">{form.typed}</td>
                  <td className="small">{form.what}</td>
                  {i === 0 && <td className="small">{whoCanText(chat?.askBy ?? "everyone")}</td>}
                  {i === 1 && (
                    <td className="small" rowSpan={3}>
                      <WhoCan role={chat?.changeBy ?? "moderators"} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="field">
          <span className="label" id={ids("change-by")}>
            Who can change it
          </span>
          <Segmented
            label="Who can change it"
            className="ctr-who"
            value={ROLE_CHOICES.findIndex((c) => c.value === (chat?.changeBy ?? "moderators"))}
            options={ROLE_CHOICES.map((c) => ({ label: c.label, disabled }))}
            onChange={(i) => {
              const role = ROLE_CHOICES[i]?.value;
              if (role && role !== chat?.changeBy) void update({ chat: { changeBy: role } });
            }}
          />
          <span className="help">Each choice includes the ones to its right. You can always change it. Anyone else who tries is ignored, with no reply.</span>
        </div>
        <div className="field">
          <span className="label">Who can ask for the count</span>
          <Segmented
            label="Who can ask for the count"
            className="ctr-who"
            value={ROLE_CHOICES.findIndex((c) => c.value === (chat?.askBy ?? "everyone"))}
            options={ROLE_CHOICES.map((c) => ({ label: c.label, disabled }))}
            onChange={(i) => {
              const role = ROLE_CHOICES[i]?.value;
              if (role && role !== chat?.askBy) void update({ chat: { askBy: role } });
            }}
          />
        </div>
        <div className="field">
          <label htmlFor={ids("reply")}>Reply</label>
          <VarText
            id={ids("reply")}
            maxLength={COUNTERS_LIMITS.reply}
            disabled={disabled}
            placeholder="Empty: no reply"
            values={REPLY_VALUES}
            chipsClassName="ctr-vars"
            value={reply.value}
            onChange={reply.set}
            onFocus={reply.bind.onFocus}
            onBlur={reply.bind.onBlur}
            // The reply is one chat line: Enter saves it (saved-text reads only the key and preventDefault).
            onKeyDown={(event) => reply.bind.onKeyDown(event as unknown as KeyboardEvent<HTMLInputElement>)}
            between={<ErrorLine id={ids("reply-err")} text={reply.error} />}
            {...invalidProps(ids("reply-err"), reply.error)}
          />
        </div>
        {numberBox(
          wait,
          "wait",
          "Wait between changes",
          "Stops two mods counting the same death twice. Viewers asking for the count get one answer in that time. The dashboard, rules, hotkeys and deck buttons never wait.",
          { after: <span className="muted small">seconds</span> },
          disabled,
        )}
      </div>

      <div className="sect ctr-later-sect">
        <h2 className="sec-title">Hotkeys and deck buttons</h2>
        <CounterHotkeys counterId={id} labels={hotkeyLabels} disabled={disabled} />
        <CounterDeckButtons counterId={id} name={shownName} count={numberText(count)} step={numberText(counter?.step ?? 1)} disabled={disabled} />
        <p className="small dim">
          Hotkeys also appear on the <a href="#hotkeys">Hotkeys</a> page, and work while ShowSteward is in the background.
        </p>
      </div>

      <div className="sect" aria-disabled={disabled ? "true" : undefined}>
        <div className="sec-head ctr-switch-head">
          <h2 className="sec-title">
            <label htmlFor={ids("show")}>Show on stream</label>
          </h2>
          <Switch id={ids("show")} disabled={disabled} {...switchProps(showSwitch)} />
        </div>
        <SettingRow
          className="ctr-where"
          title="Where"
          text={<span data-testid="counter-where">{onStream === null ? whereText(null) : (layoutsWhere ?? whereText(onStream))}</span>}
          control={(names) => (
            <>
              <select
                {...names}
                id={ids("where")}
                className="select ctr-where-select"
                disabled={disabled || onStream === null}
                value={onStream?.position ?? "top-right"}
                onChange={(event) => void place({ show: true, position: event.currentTarget.value as CounterPosition })}
              >
                {onStream?.position === "custom" && <option value="custom">{spell(POSITION_LABELS.custom)}</option>}
                {COUNTER_POSITIONS.map((p) => (
                  <option key={p} value={p}>
                    {spell(POSITION_LABELS[p])}
                  </option>
                ))}
              </select>
              {onStream ? (
                <a className={buttonClass({ size: "sm" })} href={layoutRoute({ counter: id })}>
                  <Icon name="move" size="sm" /> Move it in Overlay layouts
                </a>
              ) : (
                <Button label="Move it in Overlay layouts" icon="move" size="sm" disabled title="Show it on stream first." />
              )}
            </>
          )}
        />
        <div className="grid g2 ctr-g2">
          <div className="field">
            <span className="label">Line up</span>
            <Segmented
              label="Line up"
              className="ctr-align"
              value={COUNTER_ALIGNS.indexOf(onStream?.align ?? "center")}
              options={COUNTER_ALIGNS.map((a) => ({ label: ALIGN_LABELS[a], disabled: disabled || onStream === null }))}
              onChange={(i) => {
                const align = COUNTER_ALIGNS[i];
                if (align && align !== onStream?.align) void place({ show: true, align });
              }}
            />
          </div>
          <div className="field">
            <label htmlFor={ids("size")}>Number size</label>
            <div className="row ctr-size">
              <input
                id={ids("size")}
                className="slider"
                type="range"
                min={COUNTERS_LIMITS.minFontSize}
                max={COUNTERS_LIMITS.maxFontSize}
                step={2}
                value={fontSize}
                style={sliderFill(fontSize, COUNTERS_LIMITS.minFontSize, COUNTERS_LIMITS.maxFontSize)}
                aria-valuetext={`${fontSize} pixels`}
                disabled={disabled || onStream === null}
                onChange={(event) => moveSize(Number(event.currentTarget.value))}
              />
              <span className="num small ctr-size-text" aria-hidden="true">
                {fontSize} px
              </span>
            </div>
          </div>
        </div>
        <p className="small dim">
          It takes the look of your overlay theme. Change the theme under <a href="#overlay-themes">Look › Themes</a>.
        </p>
      </div>
    </div>
  );

  const aside = (
    <aside className="ed-side" aria-label="Preview">
      <h2 className="sec-title">Preview</h2>
      <div className="stage game ctr-stage" aria-label={onStream ? `On stream: ${spell(POSITION_LABELS[onStream.position])}` : "Not on stream"} role="img">
        {onStream && (
          <div className="ctr-stage-at" data-position={onStream.position}>
            {card("ctr-w")}
          </div>
        )}
      </div>
      <div className="card ctr-close-card" aria-hidden="true">
        <span className="small ctr-close-label">Close-up</span>
        {card("ctr-close")}
      </div>
      {chatLines.length > 0 && <div className="card cmd-chat ctr-chat">{chatLines}</div>}
      <p className="small dim">{fromNote}</p>
    </aside>
  );

  return (
    <section className="cmd-editor ctr-editor" aria-labelledby={ids("title")}>
      <div className="cmd-ed-body">
        {head}
        <div className="ed">
          {main}
          {aside}
        </div>
      </div>
      <EditorFooter
        start={<Button label="Delete" icon="trash" variant="danger" size="sm" disabled={disabled} onClick={() => void remove()} />}
        status={statusText}
        tone={saveState === "failed" ? "bad" : saveState === "saved" ? "saved" : "quiet"}
        primary={id === null && <Button label="Save" icon="save" variant="primary" busy={creating} onClick={() => void create()} />}
      />
      {confirmDialog}
    </section>
  );
}

/** "[mods] and you", "[VIPs] [mods] and you", "Everyone". */
function WhoCan({ role }: { role: CounterChat["changeBy"] }): ReactElement {
  if (role === "everyone") return <>Everyone</>;
  const who = roleBadges(role);
  return (
    <>
      {who.badges.map((b) => (
        <Badge key={b} kind={b}>
          {b === "vip" ? "VIPs" : "mods"}
        </Badge>
      ))}
      {who.words ? `${who.words[0]?.toUpperCase() ?? ""}${who.words.slice(1)}` : ""} and you
    </>
  );
}
