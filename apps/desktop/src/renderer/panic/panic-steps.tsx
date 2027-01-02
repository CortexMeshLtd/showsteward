/**
 * S-33's Steps: the list, in the order it runs (drag a row by its grip, or use the arrow keys on the
 * grip), each step's option and switch, and "Add a step" with the question some of them need first
 * (an OBS source, its filter, the words to send).
 */
import { useId, useLayoutEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type ReactElement } from "react";
import { isFixedPanicKind, PANIC_ADDED_KINDS, PANIC_LIMITS, panicStepUndoable, type PanicAddedKind, type PanicStep } from "@showsteward/protocol";
import { Button, Dialog, Icon, SkipPast, Switch, useToaster } from "@showsteward/ui";
import { MenuButton } from "../commands/commands-ui.js";
import { ObsFilterBox, ObsSourceBox, useFilters, useObsInputs } from "../rules/obs-fields.js";
import { createPlaces } from "../shell/put-back.js";
import { useSavedText } from "../shell/saved-text.js";
import {
  ADD_STEP,
  addStep,
  canAddStep,
  followAges,
  goneText,
  isSilentSource,
  movedText,
  moveStep,
  newStepId,
  putStepBack,
  removeStep,
  sceneChoice,
  setStep,
  stepsOnText,
  stepWords,
  switchStep,
  type PanicChange,
} from "./panic-format.js";

/** For Undo. Outside the page, as the toast with Undo stays when the page is left. */
const places = createPlaces();
/** Never the id of a step taken off, whose Undo would find it in use. */
const nextStepId = (steps: readonly PanicStep[]): string => newStepId(places.order(steps.map((s) => s.id)));

/** Null once the Core has the change, else why not. */
type Save = (change: PanicChange) => Promise<string | null>;

/** A step being added (`step` null) or changed in the dialog. */
interface Editing {
  kind: "mute-source" | "filter" | "chat-message";
  step: PanicStep | null;
}

export function StepsSection({
  steps,
  scenes,
  disabled,
  change,
  save,
  skipTo,
}: {
  steps: readonly PanicStep[];
  /** OBS's scenes, live; null while OBS isn't connected. */
  scenes: readonly string[] | null;
  disabled: boolean;
  /** Saves, and says so in a toast when it can't. */
  change: Save;
  /** Saves, and leaves what went wrong to the caller. */
  save: Save;
  /** The heading after the list, where "Skip past the steps" goes. */
  skipTo: string;
}): ReactElement {
  const toaster = useToaster();
  const list = useRef<HTMLOListElement>(null);
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<{ id: string; below: boolean } | null>(null);
  const [said, setSaid] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [focusGrip, setFocusGrip] = useState<{ id: string } | null>(null);
  const inputs = useObsInputs(scenes !== null);
  const sources = scenes && inputs ? [...inputs.map((i) => i.name), ...scenes] : null;

  // A step moved from the keyboard, or just added, has focus on its grip, wherever it is now.
  useLayoutEffect(() => {
    if (focusGrip) list.current?.querySelector<HTMLElement>(`#panic-step-${focusGrip.id} .alerts-grip`)?.focus();
  }, [focusGrip]);

  const move = (id: string, to: number): void => {
    if (to < 0 || to >= steps.length || steps[to]?.id === id) return;
    setSaid(movedText(to, steps.length));
    void change(moveStep(id, to));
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
      const from = steps.findIndex((s) => s.id === dragged.current);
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

  const remove = async (step: PanicStep, at: number): Promise<void> => {
    const next = steps[at + 1] ?? steps[at - 1];
    if (next) setFocusGrip({ id: next.id });
    const order = places.order(steps.map((s) => s.id));
    if ((await change(removeStep(step.id))) !== null) return;
    toaster.show({
      kind: "done",
      title: "Step removed",
      text: stepWords(step).title,
      lifetimeMs: 10_000,
      action: { label: "Undo", run: () => void change(putStepBack(step, order)) },
    });
  };

  const pick = (kind: PanicAddedKind): void => {
    switch (kind) {
      case "mute-source":
      case "filter":
      case "chat-message":
        return setEditing({ kind, step: null });
      case "emotes-only":
      case "subs-only":
      case "pause-timers": {
        const id = nextStepId(steps);
        void change(addStep({ id, kind, on: true }));
        setFocusGrip({ id });
      }
    }
  };

  return (
    <section className="sec" aria-labelledby="panic-steps-title">
      <div className="sec-head">
        <h2 id="panic-steps-title">Steps</h2>
        <span className="small muted">{stepsOnText(steps)}</span>
      </div>
      <p className="small muted">
        They start from the top, a moment apart, so the first happens first. None waits for the one before, and a step that can't be done never stops the rest.
        Drag to change the order.
      </p>
      {!steps.some((s) => s.on) && (
        <p className="small pb-warn" role="status">
          <Icon name="alert" size="sm" /> Every step is off, so the panic button does nothing.
        </p>
      )}
      <SkipPast to={skipTo} label="Skip past the steps" />
      <ol className="panel pb-steps" aria-labelledby="panic-steps-title" ref={list}>
        {steps.map((step, i) => (
          <li
            key={step.id}
            id={`panic-step-${step.id}`}
            className="pstp"
            data-step={step.kind}
            data-over={over?.id === step.id ? (over.below ? "below" : "above") : undefined}
            {...dropOn(step.id, i)}
          >
            <button
              className="alerts-grip hit"
              type="button"
              draggable={!disabled}
              disabled={disabled}
              aria-label={`Move ${stepWords(step).title}, step ${i + 1} of ${steps.length}`}
              title="Drag to move, or use the up and down arrow keys"
              onKeyDown={gripKeys(step.id, i)}
              onDragStart={(event) => {
                dragged.current = step.id;
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", stepWords(step).title);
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
            <span className="n num" aria-hidden="true">
              {i + 1}
            </span>
            <StepRow
              step={step}
              scenes={scenes}
              sources={sources}
              disabled={disabled}
              change={change}
              save={save}
              onEdit={setEditing}
              onRemove={() => void remove(step, i)}
            />
          </li>
        ))}
      </ol>
      <span className="sr-only" role="status" data-said="">
        {said}
      </span>
      <div className="col pb-add">
        <MenuButton
          trigger={
            <button className="btn sm" type="button" disabled={disabled || !canAddStep(steps)}>
              <Icon name="plus" size="sm" /> Add a step
            </button>
          }
          label="Add a step"
          heading="Add a step"
          align="left"
          items={() =>
            PANIC_ADDED_KINDS.map((kind) => {
              const { label, icon, why, needs } = ADD_STEP[kind];
              const undoable = panicStepUndoable(kind);
              return {
                label,
                icon,
                description: why,
                divider: kind === "chat-message",
                hint: undoable ? "Undo puts back" : "Can't be taken back",
                hintWarn: !undoable,
                later: !needs && steps.some((s) => s.kind === kind) ? "In the list already" : undefined,
                onSelect: () => pick(kind),
              };
            })
          }
        />
        <span className="small dim">
          {canAddStep(steps)
            ? "Each step says whether Undo can put it back."
            : `There can be ${PANIC_LIMITS.added} steps of your own. Remove one to add another.`}
        </span>
      </div>
      {editing && (
        <StepDialog
          editing={editing}
          inputs={scenes === null ? null : inputs}
          scenes={scenes ?? []}
          onSave={async (answer) => {
            const id = editing.step?.id ?? nextStepId(steps);
            const step = { ...answer, id, on: editing.step?.on ?? true };
            const problem = await save(editing.step ? setStep(step) : addStep(step));
            if (problem === null && !editing.step) setFocusGrip({ id });
            return problem;
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

/** A row's words, option and switch. */
function StepRow({
  step,
  scenes,
  sources,
  disabled,
  change,
  save,
  onEdit,
  onRemove,
}: {
  step: PanicStep;
  scenes: readonly string[] | null;
  sources: readonly string[] | null;
  disabled: boolean;
  change: Save;
  save: Save;
  onEdit: (editing: Editing) => void;
  onRemove: () => void;
}): ReactElement {
  const id = useId();
  const { title, text } = stepWords(step);
  const filters = useFilters(step.kind === "filter" ? step.source : "", scenes !== null);
  const scene = step.kind === "scene" ? sceneChoice(step.scene, scenes) : null;
  const problem = scene ? scene.problem : goneText(step, sources, filters);
  const problemId = problem ? `${id}-problem` : undefined;
  const put = (next: PanicStep): void => void change(setStep(next));

  const option = (): ReactElement => {
    switch (step.kind) {
      case "music":
        return (
          <select
            className="select"
            aria-label="What happens to the music"
            value={step.how}
            disabled={disabled}
            onChange={(e) => put({ ...step, how: e.currentTarget.value === "pause" ? "pause" : "mute" })}
          >
            <option value="mute">Mute it</option>
            <option value="pause">Pause it</option>
          </select>
        );
      case "scene":
        return (
          <select
            className="select"
            aria-label="Scene to switch to"
            aria-describedby={problemId}
            value={scene!.value}
            disabled={disabled}
            onChange={(e) => e.currentTarget.value && put({ ...step, scene: e.currentTarget.value })}
          >
            {scene!.value === "" && <option value="">{scenes ? "Choose a scene" : "Open OBS to choose"}</option>}
            {scene!.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        );
      case "followers-only":
        return (
          <select
            className="select"
            aria-label="How long they must have followed"
            value={String(step.minutes)}
            disabled={disabled}
            onChange={(e) => put({ ...step, minutes: Number(e.currentTarget.value) })}
          >
            {followAges(step.minutes).map((age) => (
              <option key={age.minutes} value={String(age.minutes)}>
                {age.label}
              </option>
            ))}
          </select>
        );
      default:
        if (isFixedPanicKind(step.kind)) return <span />;
        return (
          <div className="row pb-own">
            {(step.kind === "mute-source" || step.kind === "filter") && (
              <Button
                label="Change"
                variant={problem ? undefined : "ghost"}
                size="sm"
                aria-label={`Change ${title}`}
                aria-describedby={problemId}
                disabled={disabled}
                onClick={() => onEdit({ kind: step.kind, step })}
              />
            )}
            <Button label="Remove" variant="ghost" size="sm" aria-label={`Remove ${title}`} disabled={disabled} onClick={onRemove} />
          </div>
        );
    }
  };

  return (
    <>
      <div>
        <b id={`${id}-title`}>{title}</b>
        <span className="s" id={`${id}-text`}>
          {text}
        </span>
        {step.kind === "chat-message" && <MessageField step={step} disabled={disabled} save={save} />}
        {problem && (
          <span className="pb-warn small" id={problemId} role="status">
            <Icon name="alert" size="sm" /> {problem}
          </span>
        )}
      </div>
      {option()}
      <Switch
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        on={step.on}
        disabled={disabled}
        onChange={(on) => void change(switchStep(step.id, on))}
      />
    </>
  );
}

const NO_WORDS = "Write the chat message.";

/** The words of "Send a message in chat", saved as they are typed. */
function MessageField({ step, disabled, save }: { step: Extract<PanicStep, { kind: "chat-message" }>; disabled: boolean; save: Save }): ReactElement {
  const id = useId();
  const field = useSavedText(
    step.text,
    (text) =>
      text.trim()
        ? save((s) => ({ ...s, steps: s.steps.map((x) => (x.id === step.id && x.kind === "chat-message" ? { ...x, text: text.trim() } : x)) }))
        : Promise.resolve(NO_WORDS),
    "the panic button's chat message",
  );
  return (
    <>
      <input
        className="input pb-message"
        aria-label="Message to send in chat"
        maxLength={PANIC_LIMITS.message}
        disabled={disabled}
        aria-invalid={field.error ? "true" : undefined}
        aria-describedby={field.error ? `${id}-error` : undefined}
        {...field.bind}
      />
      {field.error && (
        <span className="error small" id={`${id}-error`} role="alert">
          {field.error}
        </span>
      )}
    </>
  );
}

const DIALOG_WORDS: Readonly<Record<Editing["kind"], { title: string; lead: string }>> = {
  "mute-source": { title: "Mute an OBS source", lead: "Choose what goes quiet when panic starts, for example your microphone." },
  filter: { title: "Turn on an OBS filter", lead: "Choose a filter you have set up in OBS and leave switched off, for example a blur on your webcam." },
  "chat-message": { title: "Send a message in chat", lead: "It is sent as soon as panic starts, and Undo can't take it back." },
};

type Answer = { kind: "mute-source"; source: string } | { kind: "filter"; source: string; filter: string } | { kind: "chat-message"; text: string };

/** What an added step needs to know: a source, a source and its filter, or the words. */
function StepDialog({
  editing: { kind, step },
  inputs,
  scenes,
  onSave,
  onClose,
}: {
  editing: Editing;
  /** OBS's sources; null while they aren't known, when names are typed. */
  inputs: ReturnType<typeof useObsInputs>;
  scenes: readonly string[];
  onSave: (answer: Answer) => Promise<string | null>;
  onClose: () => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState(step && "source" in step ? step.source : "");
  const [filter, setFilter] = useState(step?.kind === "filter" ? step.filter : "");
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const filters = useFilters(kind === "filter" ? source : "", inputs !== null);
  const names =
    inputs === null ? null : kind === "filter" ? [...inputs.map((i) => i.name), ...scenes] : inputs.filter((i) => !isSilentSource(i.kind)).map((i) => i.name);

  const read = (): Answer | string => {
    if (kind === "chat-message") return text.trim() ? { kind, text: text.trim() } : NO_WORDS;
    const name = source.trim();
    if (!name) return "Choose the OBS source.";
    if (names && !names.includes(name)) return `OBS has no source${kind === "mute-source" ? " with sound" : ""} called "${name}". Choose one from the list.`;
    if (kind === "mute-source") return { kind, source: name };
    return filter.trim() ? { kind, source: name, filter: filter.trim() } : "Choose the filter.";
  };
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const answer = read();
    if (typeof answer === "string") return setProblem(answer);
    setBusy(true);
    const refused = await onSave(answer);
    setBusy(false);
    if (refused === null) dialog.current?.close("confirm");
    else setProblem(refused);
  };

  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} describedBy={`${id}-lead`} onClose={onClose}>
      <form className="col pb-dialog" onSubmit={(e) => void submit(e)}>
        <h2 id={`${id}-title`}>{DIALOG_WORDS[kind].title}</h2>
        <p id={`${id}-lead`}>{DIALOG_WORDS[kind].lead}</p>
        {kind === "chat-message" ? (
          <div className="field">
            <label htmlFor={`${id}-text`}>Message</label>
            <input
              id={`${id}-text`}
              className="input"
              value={text}
              maxLength={PANIC_LIMITS.message}
              placeholder="Back in a minute, everyone."
              onChange={(e) => setText(e.currentTarget.value)}
            />
          </div>
        ) : (
          <>
            <div className="field">
              <span className="label">Source</span>
              <ObsSourceBox
                label="OBS source"
                names={names ?? []}
                value={source}
                placeholder={kind === "filter" ? "Webcam" : "Mic/Aux"}
                onChange={(next) => {
                  setSource(next);
                  setFilter("");
                  setProblem(null);
                }}
              />
            </div>
            {kind === "filter" && (
              <div className="field">
                <span className="label">Filter</span>
                <ObsFilterBox filters={filters} value={filter} onChange={setFilter} />
                {filters?.length === 0 && <span className="small pb-warn">This source has no filters yet. Add one to it in OBS first.</span>}
              </div>
            )}
            {names === null && <p className="small dim">Type the names as OBS shows them. With OBS open, its sources are offered here.</p>}
          </>
        )}
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {step ? "Save" : "Add the step"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
