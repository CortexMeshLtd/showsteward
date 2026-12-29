/**
 * Decision record 63's two steps, open in the rule editor (S-17-web, S-17-run) and in a command's steps
 * (S-13-lights): the same blocks in both, through the editor's EditorApi.
 *
 * - Web request: GET, POST, PUT or DELETE; the address; headers as name and value rows, each with a
 *   lock that keeps its value in this PC's password store (webRequests.keepSecret; the step keeps only
 *   the reference and its last four letters); a body with the event's details (not for GET or DELETE);
 *   "Give up after"; Test, with the reply.
 * - Run a program: the program, chosen in the file dialog only (programs.allow takes nothing else), its
 *   path cut at the start; fixed arguments with Insert a number, which offers only the event's numbers,
 *   and anything else in braces refused with the same line and not saved; Start in; whether to wait;
 *   Test. It never goes through a command prompt.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  type DISCORD_ACTION,
  looksSecretHeader,
  PROGRAM_LIMITS,
  PROGRAM_NO_SHELL,
  PROGRAM_NUMBERS_ONLY,
  programArgumentsProblem,
  RUN_PROGRAM_ACTION,
  WEB_METHODS,
  WEB_REQUEST_ACTION,
  WEB_REQUEST_LIMITS,
  type ProgramStep,
  type StepTestResult,
  type WebHeader,
  type WebOrProgramAction,
  type WebRequestStep,
} from "@showsteward/protocol";
import { Button, Icon, MenuButton, Segmented } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { VarText } from "../shell/var-text.js";
import { NumberBox, TextBox, useEditor } from "./rule-inputs.js";
import { stepVariables, variablesFor } from "./rule-words.js";
import { variableChip } from "./step-tools.js";
import { programNumbers, programStepOf, showsBody, webStepOf } from "./web-program-words.js";

type Put = (changes: Record<string, unknown>) => void;

/** S-17-web, under a header whose value is a key (WEB5-3). */
export const SECRET_HEADER_NOTE =
  "This looks like a key, so when you leave the box it is kept secret: stored locally, in your computer's secure store, where we have no access to it. It is never saved as it is.";

/** One line of the step's form: its label on the left (S-17's `.f63`). */
export function Line({ label, top = false, children }: { label: string; top?: boolean; children: ReactNode }): ReactElement {
  return (
    <>
      <span className={top ? "small muted wp-label top" : "small muted wp-label"} aria-hidden="true">
        {label}
      </span>
      <div className={top ? "wp-value stack" : "wp-value"}>{children}</div>
    </>
  );
}

/** A path on one line, cut at the start when long, whole on hover (lesson 59). */
function PathBox({ path, empty, label }: { path: string | null; empty: string; label: string }): ReactElement {
  if (!path)
    return (
      <span className="wp-path empty" role="status" aria-label={`${label}: ${empty}`}>
        {empty}
      </span>
    );
  return (
    <span className="wp-path" title={path} aria-label={`${label}: ${path}`}>
      <bdi dir="ltr">{path}</bdi>
    </span>
  );
}

/** The Test button, its line, and what came back (S-17-web, S-17-run, and S-17-discord's Post to Discord). */
export function StepTest({
  action,
  params,
  note,
}: {
  action: WebOrProgramAction | typeof DISCORD_ACTION;
  params: Record<string, unknown>;
  note?: string;
}): ReactElement {
  const api = useEditor();
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<StepTestResult | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // An answer to a step that has since been changed is still shown: it says what was sent.
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const run = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const sample = api.testSample?.();
      const answer = await bridge.request("rules.testStep", { triggers: api.draft.triggers, ...(sample ? { sample } : {}), action, params });
      if (!live.current) return;
      setResult(answer);
      api.announce(answer.ok ? `Test: ${answer.words}` : `Test failed: ${answer.words}`);
    } catch (err) {
      if (live.current) setFailed(failureText(err, "change"));
    } finally {
      if (live.current) setBusy(false);
    }
  };
  const seconds = result ? `${Math.max(0.1, result.ms / 1000).toFixed(1)} s` : "";
  return (
    <div className="col wp-test">
      <div className="row wp-test-row">
        <Button label="Test" icon="play" size="sm" busy={busy} onClick={() => void run()} />
        {!result && !failed && note && <span className="small dim">{note}</span>}
        {result && (
          <>
            <span className={result.ok ? "chip good" : "chip bad"} role="status">
              <Icon name={result.ok ? "check" : "alert"} size="sm" /> {result.words}
            </span>
            {action === WEB_REQUEST_ACTION && result.ok && <span className="small dim num">in {seconds}</span>}
            {result.ran && <span className="small muted truncate wp-ran">{result.ran}</span>}
            {action === WEB_REQUEST_ACTION && result.reply && <span className="small muted">The reply:</span>}
          </>
        )}
        {failed && (
          <span className="small re-bad" role="status">
            {failed}
          </span>
        )}
      </div>
      {action === WEB_REQUEST_ACTION && result?.reply && <pre className="wp-code wp-reply">{result.reply}</pre>}
    </div>
  );
}

// ---------- Web request ----------

/**
 * One header row. A value kept secret is in this PC's password store, for the site of the step's
 * address; the step keeps its reference and last four letters. A header named like a key (Authorization,
 * Cookie, X-Api-Key, *token*) or a value that starts like a sign-in is kept secret by itself when the box
 * is left, and is never saved as it is: until then it is "not saved yet" (the fifth review, WEB5-3).
 */
function HeaderRow({
  header,
  index,
  url,
  put,
  remove,
}: {
  header: WebHeader;
  index: number;
  url: string;
  put: (next: WebHeader) => void;
  remove: () => void;
}): ReactElement {
  const api = useEditor();
  const { setUnreadable } = api;
  const bridge = useBridge();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** What is typed in a value that will be kept secret: never in the step until it is. */
  const [draft, setDraft] = useState<string | null>(null);
  const secret = header.secretRef !== null;
  const n = index + 1;
  const typed = draft ?? header.value;
  const secretLooking = !secret && looksSecretHeader(header.name, typed);
  useEffect(() => {
    setUnreadable(id, draft ? `Header ${n}'s value is kept secret when you leave its box, and isn't saved until then.` : null);
    return () => setUnreadable(id, null);
  }, [id, draft, n, setUnreadable]);

  // A ref, not the state: leaving the box and pressing the lock come in the same moment.
  const keeping = useRef(false);
  const keep = async (value: string): Promise<void> => {
    if (keeping.current) return;
    keeping.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      const kept = await bridge.request("webRequests.keepSecret", { value, url });
      setDraft(null);
      put({ ...header, value: "", secretRef: kept.secretRef, hint: kept.hint });
      api.announce("Kept secret, with your passwords.");
    } catch (err) {
      const words = failureText(err, "change");
      setRefusal(words);
      api.announce(words);
    } finally {
      keeping.current = false;
      setBusy(false);
    }
  };
  // A value already in the step whose name now says it is a key (typed before the name, or written by an
  // assistant) is kept secret at once, once for each value.
  const keepNow = useRef(keep);
  keepNow.current = keep;
  const tried = useRef<string | null>(null);
  useEffect(() => {
    if (!secretLooking || draft !== null || !header.value || tried.current === header.value) return;
    tried.current = header.value;
    void keepNow.current(header.value);
  }, [secretLooking, draft, header.value]);
  const lock = async (): Promise<void> => {
    if (secret) {
      setDraft(null);
      put({ ...header, value: "", secretRef: null, hint: null });
      api.announce("The secret value was taken out. Type a new value.");
      return;
    }
    if (!typed) {
      api.announce("Type the value first, then keep it secret.");
      return;
    }
    await keep(typed);
  };
  const type = (value: string): void => {
    if (looksSecretHeader(header.name, value) || draft !== null) {
      setDraft(value);
      if (header.value) put({ ...header, value: "" });
    } else put({ ...header, value });
  };
  return (
    <>
      <div className="wp-header">
        <TextBox label={`Header name ${n}`} mono value={header.name} placeholder="Authorization" onChange={(name) => put({ ...header, name })} />
        {secret ? (
          <input className="input mono" aria-label={`Header value ${n}`} value={`Secret, ending …${header.hint ?? ""}`} readOnly />
        ) : (
          <input
            className="input mono re-text"
            type={secretLooking ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            aria-label={`Header value ${n}`}
            maxLength={WEB_REQUEST_LIMITS.maxHeaderValue}
            value={typed}
            onChange={(e) => type(e.currentTarget.value)}
            onBlur={() => {
              if (draft) void keep(draft);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && draft) void keep(draft);
            }}
          />
        )}
        <Button
          label={secret ? `Header ${n}: kept secret, with your passwords` : `Keep the value of header ${n} secret`}
          title={secret ? "Kept secret, with your passwords" : "Keep this value secret"}
          icon={secret ? "lock" : "eye"}
          iconOnly
          variant="ghost"
          size="sm"
          pressed={secret}
          busy={busy}
          // Pressing the eye while typing a secret keeps it once: the box isn't left first, so it isn't
          // kept on the way out and then taken out again by the same press.
          onMouseDown={(e) => {
            if (draft) e.preventDefault();
          }}
          onClick={() => void lock()}
        />
        <Button
          label={`Remove this header, ${header.name || n}`}
          title="Remove this header"
          asWritten
          icon="x"
          iconOnly
          variant="ghost"
          size="sm"
          onClick={remove}
        />
      </div>
      {secretLooking && !refusal && <span className="small dim wp-own-line">{SECRET_HEADER_NOTE}</span>}
      {refusal && (
        <span className="error wp-own-line" role="alert">
          {refusal}
        </span>
      )}
    </>
  );
}

export function WebRequestFields({ p, put, focus }: { p: Record<string, unknown>; put: Put; focus: string }): ReactElement {
  const api = useEditor();
  const step: WebRequestStep = webStepOf(p);
  const names = [...new Set([...(api.variables ?? variablesFor(api.draft.triggers)), ...stepVariables(api.draft.actions).filter((v) => v !== "reply")])];
  const setHeaders = (headers: WebHeader[]): void => put({ headers });
  return (
    <>
      <div className="wp-form">
        <Line label="Method">
          <span data-re-focus={focus} tabIndex={-1} className="wp-focus">
            <Segmented
              label="Method"
              options={WEB_METHODS.map((m) => ({ label: m }))}
              value={WEB_METHODS.indexOf(step.method)}
              onChange={(i) => put({ method: WEB_METHODS[i] ?? "POST" })}
            />
          </span>
        </Line>
        <Line label="Address">
          <TextBox label="Address" mono value={step.url} placeholder="https://example.com/hook" onChange={(url) => put({ url })} />
        </Line>
        <Line label="Headers" top>
          {step.headers.map((h, i) => (
            <HeaderRow
              key={i}
              header={h}
              index={i}
              url={step.url}
              put={(next) => setHeaders(step.headers.map((x, j) => (j === i ? next : x)))}
              remove={() => setHeaders(step.headers.filter((_, j) => j !== i))}
            />
          ))}
          {step.headers.length < WEB_REQUEST_LIMITS.maxHeaders && (
            <span>
              <Button
                label="Add a header"
                icon="plus"
                variant="ghost"
                size="sm"
                onClick={() => setHeaders([...step.headers, { name: "", value: "", secretRef: null, hint: null }])}
              />
            </span>
          )}
        </Line>
        {showsBody(step.method) && (
          <Line label="Body" top>
            <VarText label="Body" className="wp-code" rows={3} value={step.body} onChange={(body) => put({ body })} values={names.map(variableChip)} />
          </Line>
        )}
        <Line label="Give up after">
          <NumberBox
            label="Give up after"
            value={step.timeoutSeconds}
            min={WEB_REQUEST_LIMITS.minSeconds}
            max={WEB_REQUEST_LIMITS.maxSeconds}
            unit="seconds"
            onCommit={(n) => n !== null && put({ timeoutSeconds: n })}
          />
        </Line>
      </div>
      <StepTest action={WEB_REQUEST_ACTION} params={p} note="Sends it now, with the sample data from Test this rule" />
      <div className="row small wp-info">
        <Icon name="info" size="sm" />
        <span>
          Chat messages after this step can use <span className="var">{"{reply}"}</span>, the reply&apos;s text.
        </span>
      </div>
      {!showsBody(step.method) && <p className="small dim">A GET or DELETE has no body. The address can use the event&apos;s details too.</p>}
    </>
  );
}

// ---------- Run a program ----------

/** Arguments: what is typed stays in the box; only arguments with nothing but event numbers in braces reach the step. */
function ArgumentsBox({
  value,
  onChange,
  onLeave,
  numbers,
}: {
  value: string;
  onChange: (value: string) => void;
  onLeave: () => void;
  numbers: readonly string[];
}): ReactElement {
  const { setUnreadable } = useEditor();
  const id = useId();
  const [text, setText] = useState(value);
  const last = useRef(value);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value);
    }
  }, [value]);
  const refused = programArgumentsProblem(text);
  useEffect(() => {
    setUnreadable(id, refused);
    return () => setUnreadable(id, null);
  }, [id, refused, setUnreadable]);
  const type = (raw: string): void => {
    setText(raw);
    if (programArgumentsProblem(raw) || raw.length > PROGRAM_LIMITS.maxArguments) return;
    last.current = raw;
    onChange(raw);
  };
  const insert = (token: string): void => {
    const el = box.current;
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    const before = text.slice(0, at);
    const gap = before && !/\s$/.test(before) ? " " : "";
    type(`${before}${gap}${token}${text.slice(end)}`);
    el?.focus();
  };
  return (
    <>
      <input
        ref={box}
        className="input mono re-text"
        type="text"
        autoComplete="off"
        spellCheck={false}
        aria-label="Arguments"
        aria-invalid={refused ? "true" : undefined}
        aria-describedby={refused ? `${id}-e` : undefined}
        maxLength={PROGRAM_LIMITS.maxArguments}
        placeholder="--times {count}"
        value={text}
        onChange={(e) => type(e.currentTarget.value)}
        onBlur={onLeave}
      />
      {refused && (
        <span className="error" id={`${id}-e`}>
          {refused}
        </span>
      )}
      <span className="row wrap">
        <MenuButton
          label="Insert a number"
          align="left"
          footer={PROGRAM_NUMBERS_ONLY}
          className="wp-numbers"
          trigger={<Button label="Insert a number" icon="down" variant="ghost" size="sm" />}
          items={() =>
            numbers.length > 0
              ? numbers.map((n) => ({ label: `{${n}}`, description: variableChip(n).help, onSelect: () => insert(`{${n}}`) }))
              : [{ label: "No numbers", later: "What starts this rule gives no numbers." }]
          }
        />
      </span>
    </>
  );
}

/** S-17-run, when the arguments or folder changed and this window no longer holds the program it chose (WEB5-2). */
export const PROGRAM_CHOOSE_AGAIN = "Choose the program again to let it run with these arguments and this folder.";

export function ProgramFields({ p, put, focus }: { p: Record<string, unknown>; put: Put; focus: string }): ReactElement {
  const api = useEditor();
  const bridge = useBridge();
  const step: ProgramStep = programStepOf(p);
  const [choosing, setChoosing] = useState<"program" | "folder" | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const numbers = programNumbers(api.variables ?? variablesFor(api.draft.triggers));

  /**
   * A program runs only with the arguments and folder it was allowed with (WEB5-2). Changing them here
   * allows them again: the Core takes it only while this window still holds the program the streamer
   * chose in its file dialog; otherwise the program is chosen again.
   */
  const allowNow = async (program: string, args: string, startIn: string | null): Promise<boolean> => {
    try {
      await bridge.request("programs.allow", { path: program, args, startIn });
      setRefusal(null);
      api.recheck?.();
      return true;
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      setRefusal(code === "forbidden" ? PROGRAM_CHOOSE_AGAIN : failureText(err, "change"));
      return false;
    }
  };
  // Arguments are allowed a moment after the typing stops, and at once when the box is left (for Save or Test) or the step closes.
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; run: () => void } | null>(null);
  const allowWaiting = useCallback((): void => {
    const waiting = pending.current;
    if (!waiting) return;
    clearTimeout(waiting.timer);
    waiting.run();
  }, []);
  useEffect(() => allowWaiting, [allowWaiting]);
  const allowSoon = (args: string): void => {
    const program = step.program;
    if (!program) return;
    if (pending.current) clearTimeout(pending.current.timer);
    const startIn = step.startIn;
    const run = (): void => {
      pending.current = null;
      void allowNow(program, args, startIn);
    };
    pending.current = { timer: setTimeout(run, 400), run };
  };

  const chooseProgram = async (): Promise<void> => {
    if (choosing) return;
    setChoosing("program");
    setRefusal(null);
    try {
      const [file] = await bridge.files.pick("program");
      if (!file) return;
      const chosen = await bridge.request("programs.allow", { path: file.path, args: step.args, startIn: step.startIn });
      put({ program: chosen.path });
      // The same program chosen again for these arguments changes nothing in the step, so its note is read again.
      api.recheck?.();
      api.announce(`${chosen.name} chosen.`);
    } catch (err) {
      setRefusal(failureText(err, "change"));
    } finally {
      setChoosing(null);
    }
  };
  const chooseFolder = async (): Promise<void> => {
    if (choosing) return;
    setChoosing("folder");
    try {
      const [folder] = await bridge.files.pick("program-folder");
      if (!folder) return;
      put({ startIn: folder.path });
      if (step.program) await allowNow(step.program, step.args, folder.path);
    } catch (err) {
      api.announce(failureText(err, "change"));
    } finally {
      setChoosing(null);
    }
  };
  const ownFolder = (): void => {
    put({ startIn: null });
    if (step.program) void allowNow(step.program, step.args, null);
  };

  return (
    <>
      <div className="wp-form">
        <Line label="Program">
          <PathBox path={step.program} empty="No program chosen" label="Program" />
          <span data-re-focus={focus} tabIndex={-1} className="wp-focus">
            <Button
              label="Choose"
              aria-label={step.program ? "Choose another program" : "Choose the program"}
              icon="folder"
              variant="ghost"
              size="sm"
              busy={choosing === "program"}
              onClick={() => void chooseProgram()}
            />
          </span>
          {refusal && (
            <span className="error wp-own-line" role="alert">
              {refusal}
            </span>
          )}
        </Line>
        <Line label="Arguments" top>
          <ArgumentsBox
            value={step.args}
            numbers={numbers}
            onChange={(args) => {
              put({ args });
              allowSoon(args);
            }}
            onLeave={allowWaiting}
          />
        </Line>
        <Line label="Start in">
          <PathBox path={step.startIn} empty="The program's own folder" label="Start in" />
          <Button
            label="Choose"
            aria-label="Choose the folder it starts in"
            icon="folder"
            variant="ghost"
            size="sm"
            busy={choosing === "folder"}
            onClick={() => void chooseFolder()}
          />
          {step.startIn && (
            <Button
              label="Start in the program's own folder"
              title="Start in the program's own folder"
              icon="x"
              iconOnly
              variant="ghost"
              size="sm"
              onClick={ownFolder}
            />
          )}
        </Line>
        <Line label="Then">
          <Segmented
            label="Then"
            options={[{ label: "Carry on at once" }, { label: "Wait for it to finish" }]}
            value={step.wait ? 1 : 0}
            onChange={(i) => put({ wait: i === 1 })}
          />
          {step.wait && (
            <>
              <span className="small muted">at most</span>
              <NumberBox
                label="At most"
                value={step.waitSeconds}
                min={PROGRAM_LIMITS.minWaitSeconds}
                max={PROGRAM_LIMITS.maxWaitSeconds}
                unit="seconds"
                onCommit={(n) => n !== null && put({ waitSeconds: n })}
              />
            </>
          )}
        </Line>
      </div>
      <StepTest action={RUN_PROGRAM_ACTION} params={p} />
      <span className="small dim">{PROGRAM_NO_SHELL}</span>
    </>
  );
}
