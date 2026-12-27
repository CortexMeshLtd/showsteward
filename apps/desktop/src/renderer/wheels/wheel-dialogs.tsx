/**
 * S-44's Change buttons and Paste a list: the command, the channel point reward, what is said in
 * chat, and a list of choices. Each closes with the new value, or null when cancelled.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { WHEEL_LIMITS, type RewardsPage, type Wheel, type WheelChoice, type WheelCommand, type WheelReward, type WheelSay } from "@showsteward/protocol";
import { autofocus, Dialog, type InsertValue } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { VarText } from "../shell/var-text.js";
import { ROLE_CHOICES } from "../counters/counters-format.js";
import { readCommandWord, readPastedList, sayProblem, waitWords, wheelWordsSample } from "./wheels-format.js";

/** "How often": the choices offered, in seconds. One saved elsewhere with another wait is kept as a choice. */
const WAITS = [0, 30, 60, 120, 300, 600, 900, 1_800, 3_600] as const;

function Buttons({ cancel, ok, disabled = false }: { cancel: () => void; ok: string; disabled?: boolean }): ReactElement {
  return (
    <div className="row end">
      <button type="button" className="btn ghost" onClick={cancel}>
        Cancel
      </button>
      <button type="submit" className="btn primary" disabled={disabled}>
        {ok}
      </button>
    </div>
  );
}

export function CommandDialog({ command, onDone }: { command: WheelCommand; onDone: (command: WheelCommand | null) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<WheelCommand | null>(null);
  const [word, setWord] = useState(command.word);
  const [who, setWho] = useState(command.who);
  const [wait, setWait] = useState(command.waitSeconds);
  const read = readCommandWord(word);
  const waits = WAITS.includes(wait as (typeof WAITS)[number]) ? [...WAITS] : [...WAITS, wait].sort((a, b) => a - b);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!read.ok) return;
    result.current = { ...command, on: true, word: read.word, who, waitSeconds: wait };
    dialog.current?.close("confirm");
  };
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} onClose={() => onDone(result.current)}>
      <form className="col own-dialog whl-dialog" onSubmit={submit}>
        <h2 id={`${id}-title`}>A command</h2>
        <div className="field">
          <label htmlFor={`${id}-word`}>What viewers type</label>
          <div className="row whl-word">
            <span className="mono" aria-hidden="true">
              !
            </span>
            <input
              id={`${id}-word`}
              ref={autofocus}
              className="input mono"
              autoComplete="off"
              spellCheck={false}
              maxLength={WHEEL_LIMITS.command + 1}
              value={word}
              aria-invalid={read.ok ? undefined : "true"}
              aria-describedby={`${id}-word-why`}
              onChange={(e) => setWord(e.target.value)}
            />
          </div>
          <span id={`${id}-word-why`} className={read.ok ? "help" : "error"}>
            {read.ok ? "Letters, digits or _ with no spaces." : read.why}
          </span>
        </div>
        <div className="field">
          <label htmlFor={`${id}-who`}>Who can use it</label>
          <select id={`${id}-who`} className="select" value={who} onChange={(e) => setWho(e.target.value as WheelCommand["who"])}>
            {ROLE_CHOICES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.value === "everyone" ? c.label : `${c.label} and you`}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-wait`}>How often</label>
          <select id={`${id}-wait`} className="select" value={wait} onChange={(e) => setWait(Number(e.target.value))}>
            {waits.map((s) => (
              <option key={s} value={s}>
                {waitWords(s).replace(/^./, (c) => c.toUpperCase())}
              </option>
            ))}
          </select>
          <span className="help">You can always spin it, however often.</span>
        </div>
        <Buttons cancel={() => dialog.current?.close("cancel")} ok="Done" disabled={!read.ok} />
      </form>
    </Dialog>
  );
}

type RewardsLoad = { kind: "loading" } | { kind: "ready"; page: RewardsPage } | { kind: "error" };

export function RewardDialog({ reward, onDone }: { reward: WheelReward; onDone: (reward: WheelReward | null) => void }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<WheelReward | null>(null);
  const [load, setLoad] = useState<RewardsLoad>({ kind: "loading" });
  const [chosen, setChosen] = useState(reward.id ?? "");
  useEffect(() => {
    let live = true;
    void bridge.request("rewards.list", {}).then(
      (page) => live && setLoad({ kind: "ready", page }),
      () => live && setLoad({ kind: "error" }),
    );
    return () => {
      live = false;
    };
  }, [bridge]);
  const rewards = load.kind === "ready" ? load.page.rewards : [];
  const picked = rewards.find((r) => r.id === chosen);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!picked) return;
    result.current = { on: true, id: picked.id, title: picked.title.slice(0, 45), cost: picked.cost };
    dialog.current?.close("confirm");
  };
  let body: ReactElement;
  if (load.kind === "loading") body = <p className="small muted">Asking Twitch for your rewards…</p>;
  else if (load.kind === "error") body = <p className="error">ShowSteward's background service did not answer. Close this and try again in a moment.</p>;
  else if (load.page.status !== "ready" || rewards.length === 0)
    body = (
      <p className="small">
        {load.page.message ??
          (rewards.length === 0
            ? "Your channel has no channel point rewards yet. Make one on the Channel rewards page first."
            : "Twitch didn't list your rewards.")}
      </p>
    );
  else
    body = (
      <div className="field">
        <label htmlFor={`${id}-pick`}>The reward that spins it</label>
        <select id={`${id}-pick`} ref={autofocus} className="select" value={chosen} onChange={(e) => setChosen(e.target.value)}>
          {!picked && <option value="">Choose a reward…</option>}
          {rewards.map((r) => (
            <option key={r.id} value={r.id}>
              {r.title} · {r.cost.toLocaleString("en-GB")} points
            </option>
          ))}
        </select>
        <span className="help">Each time a viewer redeems it, the wheel spins for them.</span>
      </div>
    );
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} onClose={() => onDone(result.current)}>
      <form className="col own-dialog whl-dialog" onSubmit={submit}>
        <h2 id={`${id}-title`}>A channel point reward</h2>
        {body}
        <Buttons cancel={() => dialog.current?.close("cancel")} ok="Done" disabled={!picked} />
      </form>
    </Dialog>
  );
}

const SAY_VALUES: readonly InsertValue[] = [
  { token: "{user}", help: "Who spun it" },
  { token: "{result}", help: "What it landed on" },
  { token: "{wheel}", help: "The wheel's name" },
];

export function SayDialog({ say, wheel, onDone }: { say: WheelSay; wheel: Wheel; onDone: (say: WheelSay | null) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<WheelSay | null>(null);
  const [text, setText] = useState(say.text);
  const problem = sayProblem(text);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (problem) return;
    result.current = { on: true, text: text.trim() };
    dialog.current?.close("confirm");
  };
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} onClose={() => onDone(result.current)}>
      <form className="col own-dialog whl-dialog" onSubmit={submit}>
        <h2 id={`${id}-title`}>Say it in chat</h2>
        <div className="field">
          <label htmlFor={`${id}-text`}>What ShowSteward says when it lands</label>
          {/* The one text box that takes variables (UX-122). */}
          <VarText
            id={`${id}-text`}
            boxRef={autofocus}
            rows={3}
            maxLength={WHEEL_LIMITS.say + 20}
            value={text}
            values={SAY_VALUES}
            aria-invalid={problem ? "true" : undefined}
            aria-describedby={`${id}-why`}
            onChange={setText}
            between={
              <span id={`${id}-why`} className={problem ? "error" : "help"}>
                {problem ?? `In chat: ${wheelWordsSample(text, wheel)}`}
              </span>
            }
          />
        </div>
        <Buttons cancel={() => dialog.current?.close("cancel")} ok="Done" disabled={problem !== null} />
      </form>
    </Dialog>
  );
}

export function PasteDialog({
  room,
  newChoice,
  onDone,
}: {
  /** How many more choices fit. */
  room: number;
  newChoice: (label: string) => WheelChoice;
  onDone: (choices: WheelChoice[] | null) => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<WheelChoice[] | null>(null);
  const [text, setText] = useState("");
  const read = readPastedList(text, room);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (read.labels.length === 0) return;
    result.current = read.labels.map(newChoice);
    dialog.current?.close("confirm");
  };
  const count = read.labels.length;
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} onClose={() => onDone(result.current)}>
      <form className="col own-dialog whl-dialog" onSubmit={submit}>
        <h2 id={`${id}-title`}>Paste a list</h2>
        <div className="field">
          <label htmlFor={`${id}-text`}>One choice a line</label>
          <textarea
            id={`${id}-text`}
            ref={autofocus}
            className="input"
            rows={8}
            value={text}
            aria-describedby={`${id}-count`}
            onChange={(e) => setText(e.target.value)}
          />
          <span id={`${id}-count`} className="help" role="status">
            {count === 0 ? "They are added below the choices there are." : `${count === 1 ? "1 choice" : `${count} choices`} to add.`}
            {read.left > 0 && ` A wheel can have ${WHEEL_LIMITS.maxChoices} choices, so the last ${read.left} are left out.`}
          </span>
        </div>
        <Buttons cancel={() => dialog.current?.close("cancel")} ok={count > 1 ? `Add ${count} choices` : "Add it"} disabled={count === 0} />
      </form>
    </Dialog>
  );
}
