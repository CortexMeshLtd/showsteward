/** S-41: adding and changing a stream on the Twitch schedule, and the questions Twitch's own rules make necessary. */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import {
  SCHEDULE_LIMITS,
  shortLength,
  weekdayName,
  zoneCity,
  type ScheduleForm,
  type ScheduleResult,
  type ScheduleState,
  type ScheduleStream,
  type TwitchAuthState,
} from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, Segmented, useBusy, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { errorWords, SignInCode, useTwitchSignIn } from "../connections/twitch-shared.js";
import { CategoryField, useCategoryBox } from "../status/category-box.js";
import { deleteWords, formOf, moveQuestion, oftenNote, readLength, whatChanged, type DeleteWords } from "./schedule-format.js";
import { useScheduleChanges } from "./use-schedule.js";

type Problem = { field: Extract<ScheduleResult, { ok: false }>["field"]; text: string };

export function ScheduleFormDialog({
  state,
  blocked,
  stream,
  day,
  auth,
  onClose,
}: {
  state: ScheduleState;
  /** Why it can't be saved now; null when it can. */
  blocked: string | null;
  /** Null to add one. */
  stream: ScheduleStream | null;
  /** The day a new one begins on. */
  day: string;
  auth: TwitchAuthState | null;
  onClose: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const changes = useScheduleChanges(auth);
  const signIn = useTwitchSignIn();
  const [asking, ask] = useBusy();
  const shows = useTopic("shows.state")?.shows ?? [];
  const { zone } = state;
  const [was] = useState(() => formOf(stream, day, zone));
  const [form, setForm] = useState(was);
  const [length, setLength] = useState(() => shortLength(was.minutes));
  const category = useCategoryBox(was.category);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [deleting, setDeleting] = useState<DeleteWords | null>(null);
  const boxes = useRef<Partial<Record<NonNullable<Problem["field"]>, HTMLInputElement | HTMLSelectElement | null>>>({});
  const closed = useRef(false);
  useEffect(
    () => () => {
      closed.current = true;
    },
    [],
  );

  // What was wrong before the sign-in ended, or because it did, isn't any more.
  const isBlocked = blocked !== null;
  useEffect(() => setProblem(null), [isBlocked]);

  const change = (patch: Partial<ScheduleForm>): void => setForm((f) => ({ ...f, ...patch }));
  const close = (): void => dialog.current?.close();
  const wrong = (field: Problem["field"], text: string): void => {
    // The form may have been closed while Twitch was asked.
    if (closed.current) return void toaster.show({ kind: "problem", title: stream ? "The stream was not changed" : "The stream was not added", text });
    setProblem({ field, text });
    if (field === "category") category.box.current?.focus();
    else if (field) boxes.current[field]?.focus();
  };

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (changes.busy || isBlocked) return;
    setProblem(null);
    if ([...form.title.trim()].length > SCHEDULE_LIMITS.title) return wrong("title", `Twitch allows up to ${SCHEDULE_LIMITS.title} characters in a title.`);
    if (!form.weekly && !form.date) return wrong("day", "Choose a day.");
    if (!form.time) return wrong("start", "Type when it starts, like 19:00.");
    const minutes = readLength(length);
    if (minutes === null) return wrong("length", "Type how long it is, like 3 h or 90 min.");
    if (minutes < SCHEDULE_LIMITS.minMinutes || minutes > SCHEDULE_LIMITS.maxMinutes)
      return wrong("length", "A stream on Twitch's schedule lasts from 30 minutes to 23 hours.");
    let chosen;
    try {
      chosen = await category.read();
    } catch (err) {
      return wrong("category", errorWords(err));
    }
    if (chosen === "unknown") return wrong("category", `Twitch has no category called "${category.query.trim()}". Choose one from the list.`);
    const to: ScheduleForm = { ...form, title: form.title.trim(), category: chosen, minutes };
    const what = whatChanged(was, to);
    if (stream && what === "nothing") return close();

    const failed = stream ? "The stream was not changed" : "The stream was not added";
    let answer = await changes.send(
      () => (stream ? bridge.request("schedule.change", { was: stream, form: to, move: false }) : bridge.request("schedule.add", { form: to })),
      failed,
    );
    if (stream && answer && !answer.ok && answer.asksToMove) {
      if (!(await changes.ask(moveQuestion(was, to)))) return;
      answer = await changes.send(() => bridge.request("schedule.change", { was: stream, form: to, move: true }), failed);
    }
    if (!answer) return;
    if (!answer.ok) return wrong(answer.field, answer.reason);
    const done = !stream ? "Added to Twitch" : what === "here" ? "Saved" : "Changed on Twitch";
    toaster.show({ kind: "done", title: done, ...(answer.note ? { text: answer.note } : {}) });
    close();
  }

  async function remove(choice: string): Promise<void> {
    const words = deleting;
    setDeleting(null);
    if (!stream || !words) return;
    if (choice === "cancel" && (await changes.cancel(stream, zone))) close();
    if (choice === "delete" && (await changes.run(() => bridge.request("schedule.remove", { was: stream }), words.done, "The stream was not deleted"))) close();
  }

  const often = oftenNote(form, stream !== null, state.canOneOff);
  const field = (name: NonNullable<Problem["field"]>, label: string, help: string | null, box: (props: BoxProps) => ReactNode): ReactElement => {
    const bad = problem?.field === name ? problem.text : null;
    const described = bad || help ? `${id}-${name}-h` : undefined;
    return (
      <div className="field">
        <label htmlFor={`${id}-${name}`}>{label}</label>
        {box({
          id: `${id}-${name}`,
          ref: (el) => {
            boxes.current[name] = el;
          },
          "aria-invalid": bad ? true : undefined,
          "aria-describedby": described,
        })}
        {described && (
          <span id={described} className={bad ? "help si-over" : "help"} role={bad ? "alert" : undefined}>
            {bad ?? help}
          </span>
        )}
      </div>
    );
  };

  return (
    <Dialog ref={dialog} className="dialog wide" labelledBy={`${id}-heading`} onClose={onClose}>
      <form className="col sch-form" onSubmit={(event) => void save(event)} noValidate>
        <h2 id={`${id}-heading`}>{stream ? "Change this stream" : "Add a stream"}</h2>
        {field("title", "Title", "Up to 140 characters", (props) => (
          <input {...props} className="input" value={form.title} maxLength={280} onChange={(e) => change({ title: e.currentTarget.value })} />
        ))}
        <CategoryField model={category} problem={problem?.field === "category" ? problem.text : null} />
        <div className="field sch-often">
          <span className="label">How often</span>
          <Segmented
            label="How often"
            options={[
              { label: "Every week", disabled: stream !== null && !was.weekly },
              { label: "Once", disabled: stream ? was.weekly : state.canOneOff === false },
            ]}
            value={form.weekly ? 0 : 1}
            onChange={(i) => change({ weekly: i === 0 })}
          />
          {often && <span className="help">{often}</span>}
        </div>
        <div className="sch-times">
          {field("day", "Day", null, (props) =>
            form.weekly ? (
              <select {...props} className="select" value={form.weekday} onChange={(e) => change({ weekday: Number(e.currentTarget.value) })}>
                {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                  <option key={d} value={d}>
                    {weekdayName(d)}
                  </option>
                ))}
              </select>
            ) : (
              <input {...props} className="input" type="date" value={form.date} onChange={(e) => change({ date: e.currentTarget.value })} />
            ),
          )}
          {field("start", "Starts", `${zoneCity(zone)} time`, (props) => (
            <input {...props} className="input num" type="time" value={form.time} onChange={(e) => change({ time: e.currentTarget.value })} />
          ))}
          {field("length", "How long", "30 min to 23 h", (props) => (
            <input {...props} className="input num" value={length} maxLength={30} onChange={(e) => setLength(e.currentTarget.value)} />
          ))}
        </div>
        <div className="field">
          <label htmlFor={`${id}-show`}>Running order to use</label>
          <select
            id={`${id}-show`}
            className="select"
            aria-describedby={`${id}-show-h`}
            value={form.show ?? ""}
            onChange={(e) => change({ show: e.currentTarget.value || null })}
          >
            <option value="">None</option>
            {shows.map(({ show }) => (
              <option key={show.id} value={show.id}>
                {show.name}
              </option>
            ))}
          </select>
          <span id={`${id}-show-h`} className="help">
            Picked for you on the dashboard when this stream is due, with this title and category. Nothing starts by itself.
          </span>
        </div>
        {blocked && (
          <div role="alert" className="col">
            <Banner
              tone="warn"
              title="This can't be saved now"
              text={blocked}
              asWritten
              actions={
                auth?.broadcaster.status === "signed-in" || auth?.broadcaster.signIn ? undefined : (
                  <Button label="Connect Twitch" size="sm" busy={asking} onClick={() => void ask(() => signIn("broadcaster"))} />
                )
              }
            />
            {auth?.broadcaster.signIn && <SignInCode state={auth.broadcaster} compact />}
          </div>
        )}
        {problem && !blocked && (problem.field === null || problem.field === "holiday") && (
          <div role="alert">
            <Banner tone="bad" title={stream ? "The stream was not changed as you asked" : "The stream was not added"} text={problem.text} asWritten />
          </div>
        )}
        <div className="row">
          {stream && (
            <Button
              label="Delete"
              icon="trash"
              variant="danger"
              size="sm"
              disabled={changes.busy || isBlocked}
              onClick={() => setDeleting(deleteWords(stream, Date.now(), zone))}
            />
          )}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={close}>
            Cancel
          </button>
          <Button type="submit" label={stream ? "Save on Twitch" : "Add to Twitch"} variant="primary" busy={changes.busy} disabled={isBlocked} />
        </div>
      </form>
      {deleting && <DeleteDialog words={deleting} onDone={(choice) => void remove(choice)} />}
      {changes.dialogs}
    </Dialog>
  );
}

interface BoxProps {
  id: string;
  ref: (el: HTMLInputElement | HTMLSelectElement | null) => void;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
}

/** "Delete every Friday's stream?", which also offers to cancel only the next one. */
function DeleteDialog({ words, onDone }: { words: DeleteWords; onDone: (choice: string) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const pick = (choice: string) => (): void => dialog.current?.close(choice);
  return (
    <Dialog ref={dialog} question labelledBy={`${id}-t`} describedBy={`${id}-b`} onClose={onDone}>
      <h2 id={`${id}-t`}>{words.title}</h2>
      <p id={`${id}-b`}>{words.body}</p>
      <div className="row end wrap">
        <button type="button" className="btn ghost" ref={autofocus} onClick={pick("keep")}>
          {words.keep}
        </button>
        {words.cancel && (
          <button type="button" className="btn" onClick={pick("cancel")}>
            {words.cancel}
          </button>
        )}
        <button type="button" className="btn danger" onClick={pick("delete")}>
          {words.remove}
        </button>
      </div>
    </Dialog>
  );
}
