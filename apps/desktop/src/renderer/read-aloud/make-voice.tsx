/**
 * S-32 Make your own voice, mock-up docs/v2/mockups/studio.html "S-32": five short steps in the
 * Studio window, Name, Microphone, Record, Make and Done, and the cards for when something goes
 * wrong (the microphone not allowed or not found; a take too quiet, too short or too noisy).
 *
 * The take is recorded in this window and sent to the Core in pieces of 16-bit samples
 * (`readAloud.takeBegin`, `takeAppend`, then `takeCheck`). "Use this recording" makes a draft voice
 * on this PC (`readAloud.voiceMake`); Test reads a line in it here only; "Save this voice" keeps it
 * (`readAloud.voiceSave`). Cancel at any step keeps nothing: the take and any draft are thrown away.
 * Any other way out asks first once there is a recording (shell/leave-guard.tsx).
 * Keyboard: each step starts on its first field; Record and Stop are one button, so Space starts
 * and stops a take; Esc is Cancel.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { READ_ALOUD_LIMITS, type TakeCheck } from "@showsteward/protocol";
import { Button, buttonClass, Chip, Icon, PageHeader, Progress, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { listMicrophones, openMicrophone, playBack, systemMicrophone, type MicSession, type Microphone } from "./mic.js";
import {
  checkLines,
  clockText,
  MAKE_TEST_LINE,
  micBlockedText,
  micProblem,
  nameProblem,
  PASSAGE,
  pcmChunks,
  problemCard,
  READ_ALOUD_ROUTE,
  tooLow,
} from "./read-aloud-format.js";
import { useReadAloud, useSayHere } from "./read-aloud-step.js";
import { noteVoiceSaved } from "./read-aloud-view.js";

type Step = "name" | "mic" | "record" | "make" | "done";
const STEPS: readonly { key: Step; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "mic", label: "Microphone" },
  { key: "record", label: "Record" },
  { key: "make", label: "Make" },
  { key: "done", label: "Done" },
];
const NOTHING_TO_SAVE = "There is no finished recording to make a voice from yet.";
const isMac = (): boolean => /Mac/i.test(navigator.userAgent);

/** The level meter, with the two lines speech should sit between. */
function Meter({ level, label, low }: { level: number; label: string; low?: boolean }): ReactElement {
  return (
    <div className={low ? "meter low" : "meter"} role="img" aria-label={label}>
      <i style={{ "--v": `${Math.round(level * 100)}%` } as CSSProperties} />
      <b />
    </div>
  );
}

function StepRow({ now }: { now: Step }): ReactElement {
  const at = STEPS.findIndex((s) => s.key === now);
  return (
    <ol className="steprow" aria-label="Steps">
      {STEPS.map((s, i) => (
        <li key={s.key} className={i < at ? "done" : i === at ? "now" : undefined} aria-current={i === at ? "step" : undefined}>
          <span className="n">{i < at ? <Icon name="check" size="sm" label="Done:" /> : String(i + 1)}</span> {i === at ? <b>{s.label}</b> : s.label}
        </li>
      ))}
    </ol>
  );
}

function Card({ children, className }: { children: ReactNode; className?: string }): ReactElement {
  return <div className={className ? `card col ra-step-card ${className}` : "card col ra-step-card"}>{children}</div>;
}

export function MakeVoiceScreen(): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const uid = useId();
  const state = useReadAloud();
  const sayHere = useSayHere();
  const mac = isMac();

  const [step, setStep] = useState<Step>("name");
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [mics, setMics] = useState<Microphone[] | null>(null);
  const [micId, setMicId] = useState<string | null>(null);
  const [micError, setMicError] = useState<{ kind: "blocked" | "none" | "other"; text: string } | null>(null);
  const [level, setLevel] = useState(0);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<TakeCheck | null>(null);
  const [playing, setPlaying] = useState(false);
  const [making, setMaking] = useState(false);
  const [madeMs, setMadeMs] = useState<number | null>(null);
  const [makeError, setMakeError] = useState<string | null>(null);
  const [testLine, setTestLine] = useState(MAKE_TEST_LINE);
  const [saving, setSaving] = useState(false);
  const [usualSet, setUsualSet] = useState(false);

  const session = useRef<MicSession | null>(null);
  /** Counts each opening and closing of the microphone: one that finishes late belongs to nobody and is closed. */
  const opening = useRef(0);
  /** The page has gone, or Cancel was pressed: an answer that comes now is thrown away. */
  const gone = useRef(false);
  const isRecording = useRef(false);
  /** The voice being made, while it is. */
  const job = useRef<Promise<string | null> | null>(null);
  const samples = useRef<{ data: Float32Array; rate: number } | null>(null);
  const take = useRef<string | null>(null);
  const draft = useRef<string | null>(null);
  const saved = useRef<{ id: string; name: string } | null>(null);
  const startedAt = useRef(0);
  const stopPlay = useRef<(() => void) | null>(null);
  const levelAt = useRef(0);
  const first = useRef<HTMLElement | null>(null);
  const recordButton = useRef<HTMLButtonElement>(null);

  // Each step starts on its first field.
  const micWorks = micError === null;
  const unchecked = check === null;
  useLayoutEffect(() => {
    first.current?.focus();
  }, [step, micWorks, unchecked, checking]);
  const firstRef = (el: HTMLElement | null): void => {
    first.current = el;
  };

  // ---------- the microphone ----------
  const closeMic = (): void => {
    opening.current++;
    session.current?.close();
    session.current = null;
    setLevel(0);
  };
  const onLevel = (next: number): void => {
    const t = performance.now();
    if (t - levelAt.current < 80) return;
    levelAt.current = t;
    setLevel(next);
  };
  const openMic = async (id: string | null): Promise<void> => {
    closeMic();
    setMicError(null);
    const mine = opening.current;
    const stale = (): boolean => mine !== opening.current;
    try {
      const opened = await openMicrophone(id, onLevel);
      if (stale()) return opened.close();
      session.current = opened;
      const list = await listMicrophones();
      if (stale()) return;
      setMics(list);
      if (list.length === 0) throw Object.assign(new Error("none"), { name: "NotFoundError" });
      const chosen = id ?? (await systemMicrophone(list));
      if (!stale()) setMicId(chosen);
    } catch (err) {
      if (stale()) return;
      closeMic();
      const kind = micProblem(err);
      setMicError({ kind, text: err instanceof Error ? err.message : "" });
    }
  };
  useEffect(() => {
    if ((step === "mic" || step === "record") && !session.current && !micError) void openMic(micId);
    if (step === "make" || step === "done" || step === "name") closeMic();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the step changes; choosing a microphone and Try again open it themselves
  }, [step]);

  // ---------- leaving keeps nothing ----------
  const discardTake = (id: string | null): void => {
    if (id) void bridge.request("readAloud.takeDiscard", { take: id }).catch(() => undefined);
  };
  const deleteDraft = (id: string | null): void => {
    if (id) void bridge.request("readAloud.voiceDelete", { voice: id }).catch(() => undefined);
  };
  const throwAway = (): void => {
    gone.current = true;
    isRecording.current = false;
    samples.current = null;
    stopPlay.current?.();
    closeMic();
    discardTake(take.current);
    take.current = null;
    deleteDraft(draft.current);
    draft.current = null;
  };
  useEffect(() => {
    gone.current = false;
    return () => throwAway();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the page closes; what it throws away is in refs
  }, []);
  const cancel = (): void => {
    throwAway();
    location.hash = READ_ALOUD_ROUTE;
  };

  // ---------- recording ----------
  const sendTake = async (data: Float32Array, rate: number): Promise<void> => {
    setChecking(true);
    try {
      const old = take.current;
      take.current = null;
      if (old) await bridge.request("readAloud.takeDiscard", { take: old }).catch(() => undefined);
      const begun = await bridge.request("readAloud.takeBegin", { sampleRate: rate });
      if (gone.current) return discardTake(begun.take);
      take.current = begun.take;
      for (const pcm of pcmChunks(data)) {
        await bridge.request("readAloud.takeAppend", { take: begun.take, pcm });
        if (gone.current) return;
      }
      setCheck(await bridge.request("readAloud.takeCheck", { take: begun.take }));
    } catch (err) {
      if (gone.current) return;
      toaster.show({ kind: "problem", title: "The recording wasn't checked", text: failureText(err, "change") });
      setCheck(null);
    } finally {
      setChecking(false);
    }
  };
  const stop = (): void => {
    const s = session.current;
    if (!s || !recording) return;
    setRecording(false);
    isRecording.current = false;
    const data = s.stop();
    samples.current = { data, rate: s.sampleRate };
    void sendTake(data, s.sampleRate);
  };
  const record = (): void => {
    const s = session.current;
    if (!s) return;
    stopPlay.current?.();
    setCheck(null);
    setSeconds(0);
    startedAt.current = performance.now();
    s.record();
    isRecording.current = true;
    setRecording(true);
  };
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      const elapsed = (performance.now() - startedAt.current) / 1000;
      setSeconds(elapsed);
      if (elapsed >= READ_ALOUD_LIMITS.maxRecordingSeconds) stop();
    }, 200);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer for each recording, and the stop made with it
  }, [recording]);
  const recordAgain = (): void => {
    discardTake(take.current);
    take.current = null;
    samples.current = null;
    record();
    recordButton.current?.focus();
  };
  // Space starts and stops a take from anywhere on the step but a field.
  useEffect(() => {
    if (step !== "record") return;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== " " || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, button, a")) return;
      if (checking) return;
      event.preventDefault();
      if (recording) stop();
      else if (!check) record();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const playTake = (): void => {
    if (playing) {
      stopPlay.current?.();
      return;
    }
    const take = samples.current;
    if (!take) return;
    setPlaying(true);
    stopPlay.current = playBack(take.data, take.rate, () => {
      stopPlay.current = null;
      setPlaying(false);
    });
  };

  // ---------- making ----------
  const make = (): Promise<string | null> => {
    job.current ??= makeNow().finally(() => {
      job.current = null;
    });
    return job.current;
  };
  /** Makes the voice from the recording: null once made, else why not. */
  const makeNow = async (): Promise<string | null> => {
    const t = take.current;
    if (!t) return NOTHING_TO_SAVE;
    stopPlay.current?.();
    setStep("make");
    setMaking(true);
    setMakeError(null);
    setMadeMs(null);
    try {
      const old = draft.current;
      draft.current = null;
      if (old) await bridge.request("readAloud.voiceDelete", { voice: old }).catch(() => undefined);
      const made = await bridge.request("readAloud.voiceMake", { take: t });
      if (gone.current) {
        if (made.ok) deleteDraft(made.voice);
        return NOTHING_TO_SAVE;
      }
      if (!made.ok) {
        const why = made.reason || "The voice couldn't be made from this recording.";
        setMakeError(why);
        return why;
      }
      draft.current = made.voice;
      setMadeMs(made.ms);
      return null;
    } catch (err) {
      const why = failureText(err, "change");
      setMakeError(why);
      return why;
    } finally {
      setMaking(false);
    }
  };
  const backToRecord = (): void => {
    deleteDraft(draft.current);
    draft.current = null;
    setMadeMs(null);
    setMakeError(null);
    setStep("record");
  };
  /** True once the voice is kept, else why not. */
  const saveVoice = async (): Promise<true | string> => {
    const dv = draft.current;
    if (!dv) return NOTHING_TO_SAVE;
    setSaving(true);
    try {
      const voice = await bridge.request("readAloud.voiceSave", { voice: dv, name: name.trim() });
      saved.current = { id: voice.id, name: voice.name };
      draft.current = null;
      // The recording is kept with the voice by the Core: the take is no longer this screen's to throw away.
      take.current = null;
      samples.current = null;
      setStep("done");
      return true;
    } catch (err) {
      return failureText(err, "save");
    } finally {
      setSaving(false);
    }
  };
  const pressSave = async (): Promise<void> => {
    const done = await saveVoice();
    if (done !== true) toaster.show({ kind: "problem", title: "The voice was not saved", text: done });
  };

  // ---------- leaving with a recording or a voice that isn't saved ----------
  useLeaveGuard({
    name: () => (name.trim() ? `the voice "${name.trim()}"` : "your new voice"),
    dirty: () => !saved.current && !gone.current && (isRecording.current || samples.current !== null || draft.current !== null),
    about: () =>
      draft.current
        ? "If you leave without saving, the voice and its recording are thrown away."
        : "If you leave without saving, the recording is thrown away.",
    save: async () => {
      if (!draft.current) {
        if (!job.current && (recording || checking || !check || check.problem !== null)) return NOTHING_TO_SAVE;
        const why = await make();
        if (why !== null) return why;
      }
      return saveVoice();
    },
  });

  // ---------- the steps ----------
  const own = state?.voices.filter((v) => v.group === "own") ?? [];
  const goOnFromName = (): void => {
    const problem = nameProblem(name, own);
    setNameError(problem);
    if (!problem) setStep("mic");
  };

  const micErrorCard = micError && (
    <Card>
      <Icon name="micoff" size="xl" className={micError.kind === "blocked" ? "bad" : "warn"} />
      {micError.kind === "blocked" ? (
        <>
          <h2>ShowSteward can't use your microphone</h2>
          <p className="muted">{micBlockedText(mac)}</p>
          <span className="spacer" />
          <div className="row">
            <Button
              ref={firstRef}
              label="Open microphone settings"
              icon="external"
              variant="primary"
              onClick={() =>
                void bridge.appPages.openLink("microphoneSettings").catch(() => toaster.show({ kind: "problem", title: "The settings could not be opened" }))
              }
            />
            <Button label="Try again" variant="ghost" onClick={() => void openMic(micId)} />
          </div>
        </>
      ) : micError.kind === "none" ? (
        <>
          <h2>No microphone found</h2>
          <p className="muted">Plug one in or switch it on, then look again. A headset or webcam microphone works too.</p>
          <span className="spacer" />
          <div className="row">
            <Button ref={firstRef} label="Look again" icon="refresh" variant="primary" onClick={() => void openMic(null)} />
            <Button label="Cancel" variant="ghost" onClick={cancel} />
          </div>
        </>
      ) : (
        <>
          <h2>The microphone couldn't be opened</h2>
          <p className="muted">{micError.text ? `It said: ${micError.text}` : "Another app may be using it. Close that app, then try again."}</p>
          <span className="spacer" />
          <div className="row">
            <Button ref={firstRef} label="Try again" icon="refresh" variant="primary" onClick={() => void openMic(micId)} />
            <Button label="Cancel" variant="ghost" onClick={cancel} />
          </div>
        </>
      )}
    </Card>
  );

  let body: ReactElement;
  let heading = "Make your own voice";
  let lead = "Five short steps: name it, choose your microphone, read a short passage, and ShowSteward makes the voice on this PC.";
  let foot: ReactElement | null = null;

  if (step === "name") {
    body = (
      <Card>
        <h2>Name your voice</h2>
        <input
          ref={firstRef}
          className="input"
          aria-label="Voice name"
          maxLength={READ_ALOUD_LIMITS.maxVoiceName}
          placeholder="Late night me"
          value={name}
          aria-invalid={nameError ? "true" : undefined}
          aria-describedby={`${uid}-name-help`}
          onChange={(event) => {
            setName(event.currentTarget.value);
            setNameError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              goOnFromName();
            }
          }}
        />
        <span className={nameError ? "small error" : "small muted"} id={`${uid}-name-help`} role={nameError ? "alert" : undefined}>
          {nameError ?? "Shown in your voice lists. You can rename it later."}
        </span>
        <span className="spacer" />
        <div className="row end">
          <Button label="Cancel" variant="ghost" onClick={cancel} />
          <Button label="Continue" variant="primary" onClick={goOnFromName} />
        </div>
      </Card>
    );
  } else if (step === "mic") {
    body = micErrorCard ?? (
      <Card>
        <h2>Choose your microphone</h2>
        <select
          ref={firstRef}
          className="select"
          aria-label="Microphone"
          value={micId ?? ""}
          disabled={!mics}
          onChange={(event) => {
            setMicId(event.currentTarget.value);
            void openMic(event.currentTarget.value);
          }}
        >
          {!mics && <option value="">Looking for microphones…</option>}
          {mics?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        <div className="col ra-meter">
          <Meter level={level} label="Microphone level" />
          <span className="small dim">Say something: the bar moves when it hears you.</span>
        </div>
        <span className="small muted">A quiet room works best. Sit as you do on stream.</span>
        <span className="spacer" />
        <div className="row end">
          <Button label="Back" icon="left" variant="ghost" onClick={() => setStep("name")} />
          <Button label="Continue" variant="primary" disabled={!session.current} onClick={() => setStep("record")} />
        </div>
      </Card>
    );
  } else if (step === "record") {
    heading = "Read this out loud";
    lead = "Read it in your normal voice, as if you were talking on stream. It takes about 20 seconds.";
    const problem = check?.problem ? problemCard(check.problem, check, mac) : null;
    const recordToggle = (
      // One button for Record and Stop, so Space starts and stops a take without focus moving.
      <button
        ref={(el) => {
          recordButton.current = el;
          if (!check && !checking) firstRef(el);
        }}
        type="button"
        className={buttonClass({ variant: recording ? "danger" : "primary" })}
        aria-keyshortcuts="Space"
        disabled={!session.current}
        onClick={() => (recording ? stop() : record())}
      >
        {recording ? <Icon name="stop" size="sm" /> : <span className="rec-dot ra-rec-dot" aria-hidden="true" />}
        <span>{recording ? "Stop" : "Record"}</span>
      </button>
    );
    const card = micErrorCard ?? (
      <Card className="ra-rec">
        {checking ? (
          <>
            <div className="row">
              <span className="spinner" aria-hidden="true" />
              <b className="grow">Checking your recording…</b>
            </div>
            <span className="rec-time">{clockText(seconds)}</span>
          </>
        ) : check && problem ? (
          <>
            <Icon name={problem.icon} size="xl" className="warn" />
            <h2 role="alert">{problem.title}</h2>
            {check.problem === "quiet" && <Meter level={Math.min(level, 0.3)} label="Level: well under the lines" low />}
            <p className="muted">{problem.text}</p>
            <span className="spacer" />
            <div className="row">
              <Button ref={firstRef} label="Record again" icon="refresh" variant="primary" onClick={recordAgain} />
              {check.problem === "quiet" && (
                <Button label={playing ? "Stop" : "Play back"} icon={playing ? "stop" : "play"} variant="ghost" onClick={playTake} />
              )}
              {check.problem === "noisy" && <Button label="Use it anyway" variant="ghost" onClick={() => void make()} />}
            </div>
          </>
        ) : check ? (
          <>
            <div className="row">
              <b className="grow">Your recording</b>
              <Chip tone="good" dot>
                Ready to use
              </Chip>
            </div>
            <span className="rec-time">{clockText(check.seconds)}</span>
            <div className="col ra-meter">
              <Meter level={level} label={tooLow(level) ? "Level now: under the lines" : "Level now: inside the lines"} />
              <span className="small dim">Keep the bar between the lines while you read.</span>
            </div>
            <div className="checks">
              {checkLines(check).map((line) => (
                <span key={line.text} className={line.ok ? "ok" : "no"}>
                  <Icon name={line.ok ? "check" : "alert"} size="sm" /> {line.text}
                </span>
              ))}
            </div>
            <div className="row">
              <Button ref={firstRef} label={playing ? "Stop" : "Play back"} icon={playing ? "stop" : "play"} onClick={playTake} />
              <Button label="Redo" icon="refresh" variant="ghost" onClick={recordAgain} />
            </div>
            <span className="small dim">The voice is made from your recording, on this PC.</span>
          </>
        ) : recording ? (
          <>
            <div className="row">
              <span className="rec-dot" aria-hidden="true" />
              <b className="grow" role="status">
                Recording
              </b>
            </div>
            <span className="rec-time" aria-hidden="true">
              {clockText(seconds)}
            </span>
            <div className="col ra-meter">
              <Meter level={level} label={tooLow(level) ? "Level while you read: under the lines" : "Level while you read: inside the lines"} />
              <span className="small dim">Keep the bar between the lines while you read.</span>
            </div>
            <span className="small muted">{`Read the whole passage, then press Stop. It stops by itself at ${READ_ALOUD_LIMITS.maxRecordingSeconds} seconds.`}</span>
            <span className="spacer" />
            <div className="row">{recordToggle}</div>
          </>
        ) : (
          <>
            <h2>Ready when you are</h2>
            <p className="muted">Press Record, read the passage all the way through, then press Stop.</p>
            <span className="rec-time dim">0:00</span>
            <Meter level={level} label="Microphone level" />
            <span className="spacer" />
            <div className="row">{recordToggle}</div>
          </>
        )}
      </Card>
    );
    body = (
      <div className="ed ra-record">
        <div className="col ra-passage-col">
          <div className="passage">{PASSAGE}</div>
          <span className="small muted">A small slip doesn't matter: carry on reading. Redo if you'd like a cleaner take.</span>
        </div>
        {card}
      </div>
    );
    foot = (
      <div className="foot ra-make-foot" data-toasts-above="">
        <Button
          label="Back"
          icon="left"
          variant="ghost"
          disabled={recording || checking}
          onClick={() => {
            discardTake(take.current);
            take.current = null;
            samples.current = null;
            setCheck(null);
            setStep("mic");
          }}
        />
        <span className="spacer" />
        <Button label="Cancel" variant="ghost" onClick={cancel} />
        <Button label="Use this recording" variant="primary" disabled={!check || check.problem !== null || recording || checking} onClick={() => void make()} />
      </div>
    );
  } else if (step === "make") {
    const made = madeMs !== null;
    const testKey = "ra-make-test";
    body = (
      <Card>
        <h2>{makeError ? "The voice wasn't made" : "Making your voice"}</h2>
        {!makeError && <Progress value={made ? 1 : 0.5} label={made ? "Made" : "Making your voice"} />}
        {made && (
          <span className="small muted">
            <Icon name="check" size="sm" className="good" />{" "}
            {madeMs < 10_000 ? "Made in a few seconds, on this PC." : `Made in ${Math.round(madeMs / 1000)} seconds, on this PC.`}
          </span>
        )}
        {making && <span className="small muted">This takes a few seconds, on this PC.</span>}
        {makeError && (
          <p className="error" role="alert">
            {makeError}
          </p>
        )}
        {made && (
          <div className="field">
            <label htmlFor={`${uid}-test`}>Test it</label>
            <div className="row">
              <input ref={firstRef} id={`${uid}-test`} className="input" value={testLine} onChange={(event) => setTestLine(event.currentTarget.value)} />
              <Button
                label={sayHere.playing === testKey ? "Stop" : "Test"}
                icon={sayHere.playing === testKey ? "stop" : "play"}
                busy={sayHere.busy === testKey}
                onClick={() => void sayHere.say(testKey, { text: testLine, voice: draft.current, speed: null })}
              />
            </div>
          </div>
        )}
        <span className="small dim">Not quite you? Go back and record again.</span>
        <span className="spacer" />
        <div className="row end">
          <Button label="Record again" icon="left" variant="ghost" disabled={making} onClick={backToRecord} />
          {makeError ? (
            <Button ref={firstRef} label="Try again" variant="primary" onClick={() => void make()} />
          ) : (
            <Button label="Save this voice" variant="primary" busy={saving} disabled={!made} onClick={() => void pressSave()} />
          )}
        </div>
      </Card>
    );
  } else {
    const voice = saved.current;
    body = (
      <Card>
        <Icon name="check" size="xl" className="good" />
        <h2>{`${voice?.name ?? name} is ready`}</h2>
        <p className="muted">It's in Your voices on Read aloud, and in every Read aloud step's voice list.</p>
        <span className="small dim">It is stored locally on this PC, and we have no access to it. It isn't included when you export themes or settings.</span>
        <span className="spacer" />
        <div className="row end">
          <Button
            label={usualSet ? "It's your usual voice" : "Make it my usual voice"}
            variant="ghost"
            disabled={usualSet || !voice}
            onClick={() => {
              if (!voice) return;
              void bridge.request("readAloud.saveSettings", { settings: { usualVoice: voice.id } }).then(
                () => {
                  setUsualSet(true);
                  toaster.show({ kind: "done", title: `${voice.name} is your usual voice` });
                },
                (err: unknown) => toaster.show({ kind: "problem", title: "Not changed", text: failureText(err, "change") }),
              );
            }}
          />
          <Button
            ref={firstRef}
            label="Done"
            variant="primary"
            onClick={() => {
              if (voice) noteVoiceSaved(voice);
              location.hash = READ_ALOUD_ROUTE;
            }}
          />
        </div>
      </Card>
    );
  }

  return (
    <section
      className="ra-make"
      aria-labelledby="ra-make-title"
      onKeyDown={(event) => {
        if (event.key === "Escape" && step !== "done" && !(event.target instanceof HTMLSelectElement)) {
          event.preventDefault();
          cancel();
        }
      }}
    >
      <div className="ra-make-body">
        <PageHeader title={heading} headingId="ra-make-title" lead={lead} crumbs={studioCrumbs("read-aloud", { label: "Make your own voice" })} />
        <StepRow now={step} />
        {body}
      </div>
      {foot}
    </section>
  );
}
