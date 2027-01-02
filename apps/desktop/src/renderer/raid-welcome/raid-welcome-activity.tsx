/**
 * Raid welcome on the dashboard (D-46; decision record 58):
 * - `WelcomeButton`: "Welcome them" on a raid's line in Activity. It opens the question: what will happen, each
 *   with a tick that starts as the Studio has it (S-43), and Welcome them. A change counts for this raid only.
 * - `RaidWelcomePanel`: "While it happens", over the feed: a line for each step, with Stop it for the clip (from
 *   the moment it is held for, not only once it plays), Cancel for a shoutout waiting its turn and Try again for
 *   what went wrong. Under it, shoutouts of earlier welcomes still waiting, each with Cancel. It goes by itself a
 *   while after the last step, or with its close button.
 *
 * The Core does the work and words every line (core/src/raid-welcome); these only draw it.
 */
import { useEffect, useId, useState, type ReactElement } from "react";
import {
  RAID_STEPS,
  type RaidOffer,
  type RaidQuestion,
  type RaidStep,
  type RaidTicks,
  type RaidWelcomeRun,
  type RaidWelcomeState,
} from "@showsteward/protocol";
import { Button, Icon, useToaster, spell } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { Popover } from "../shell/popover.js";
import { clipMeta, stepLook, stepsMoving, stepWords, waitingWords } from "./raid-welcome-format.js";

/** "Welcome them", and the question it opens. */
export function WelcomeButton({ offer, offline }: { offer: RaidOffer; offline: boolean }): ReactElement {
  // The question grows when Twitch's answer comes: the shared pop-over sees it grow and places it again.
  return (
    <Popover
      id={`raid-welcome-${offer.eventId}`}
      trigger="Welcome them"
      triggerClass="btn primary sm"
      triggerLabel={`Welcome them: ${offer.raider.name}`}
      label={`Welcome ${offer.raider.name}`}
      className="rw-pop"
    >
      {(close) => <WelcomeQuestion offer={offer} offline={offline} close={close} />}
    </Popover>
  );
}

function WelcomeQuestion({ offer, offline, close }: { offer: RaidOffer; offline: boolean; close: () => void }): ReactElement {
  const bridge = useBridge();
  const [question, setQuestion] = useState<RaidQuestion | null>(null);
  const [ticks, setTicks] = useState<RaidTicks | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Asked each time it opens: the clip, what they were playing and the chat modes are as they are now.
  useEffect(() => {
    let live = true;
    bridge.request("raidWelcome.prepare", { eventId: offer.eventId }).then(
      (answer) => {
        if (!live) return;
        if (!answer.ok) return setProblem(answer.reason);
        setQuestion(answer.question);
        setTicks(answer.question.ticks);
      },
      (err: unknown) => {
        if (live) setProblem(failureText(err, "change"));
      },
    );
    return () => {
      live = false;
    };
  }, [bridge, offer.eventId]);

  const welcome = async (): Promise<void> => {
    if (!question || !ticks || busy) return;
    setBusy(true);
    try {
      const done = await bridge.request("raidWelcome.welcome", { eventId: question.eventId, ticks });
      if (done.ok) close();
      else setProblem(done.reason);
    } catch (err) {
      setProblem(failureText(err, "change"));
    } finally {
      setBusy(false);
    }
  };

  const tick = (kind: RaidStep, on: boolean): void => setTicks((t) => (t ? { ...t, [kind]: on } : t));
  const none = !ticks || !RAID_STEPS.some((kind) => ticks[kind]);

  return (
    <>
      <div className="panel-head">
        <h3>Welcome {offer.raider.name}</h3>
        <span className="spacer" />
        <Button label="Close" icon="x" iconOnly size="sm" variant="ghost" onClick={close} />
      </div>
      {question && ticks ? (
        <div className="rw">
          <TickRow label="Shout them out" text="Twitch shows everyone a Follow button" on={ticks.shoutout} onChange={(on) => tick("shoutout", on)} />
          <TickRow label="Say hello in chat" text={`"${question.hello}"`} on={ticks.hello} onChange={(on) => tick("hello", on)} />
          {question.clipsOffered &&
            (question.clip ? (
              <TickRow label="Play a clip of theirs" on={ticks.clip} onChange={(on) => tick("clip", on)}>
                <div className="clipc">
                  <div className="th" aria-hidden="true">
                    <Icon name="play" />
                  </div>
                  <div className="small">
                    <b>{question.clip.title || "Untitled clip"}</b>
                    <div className="muted">{clipMeta(question.clip, Date.now())}</div>
                  </div>
                </div>
              </TickRow>
            ) : (
              <TickRow label="Play a clip of theirs" shown="No clip to play" text={question.noClip} on={false} disabled />
            ))}
          <TickRow
            label={`Let everyone chat for ${question.chatMinutes} ${question.chatMinutes === 1 ? "minute" : "minutes"}`}
            text={question.chat}
            on={ticks.chatOpen}
            disabled={!question.chatNeeded}
            onChange={(on) => tick("chatOpen", on)}
          />
        </div>
      ) : (
        !problem && <p className="rw-note small muted">Asking Twitch about {offer.raider.name}…</p>
      )}
      {problem && (
        <p className="rw-note small rw-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="rw-foot">
        <Button
          label="Welcome them"
          variant="primary"
          className="grow"
          busy={busy}
          disabled={offline || !question || none}
          title={question && none ? "Tick at least one thing to do" : undefined}
          onClick={() => void welcome()}
        />
      </div>
    </>
  );
}

/** One tick of the question. `shown` replaces the label in sight (D-46's "No clip to play"); the box keeps the label. */
function TickRow({
  label,
  shown,
  text,
  on,
  disabled = false,
  onChange,
  children,
}: {
  label: string;
  shown?: string;
  text?: string | null;
  on: boolean;
  disabled?: boolean;
  onChange?: (on: boolean) => void;
  children?: ReactElement;
}): ReactElement {
  const id = useId();
  return (
    <label className="rws">
      <span className="st">
        <input
          type="checkbox"
          className="box"
          checked={on}
          disabled={disabled}
          aria-label={label}
          aria-describedby={text ? `${id}-s` : undefined}
          onChange={(e) => onChange?.(e.currentTarget.checked)}
        />
      </span>
      <div>
        {shown ? <span className="muted">{shown}</span> : <b>{label}</b>}
        {text && (
          <span className="s" id={`${id}-s`}>
            {text}
          </span>
        )}
        {children}
      </div>
    </label>
  );
}

/** D-46 "While it happens", while a welcome is going on and a while after. */
export function RaidWelcomePanel({ offline }: { offline: boolean }): ReactElement | null {
  const state = useTopic("raidWelcome.state");
  const run = state?.run ?? null;
  const waiting = state?.shoutouts ?? [];
  if (!run && waiting.length === 0) return null;
  return <RunPanel run={run} waiting={waiting} offline={offline} />;
}

function RunPanel({ run, waiting, offline }: { run: RaidWelcomeRun | null; waiting: RaidWelcomeState["shoutouts"]; offline: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const steps = run?.steps ?? [];
  const moving = stepsMoving(steps, waiting);
  useEffect(() => {
    setNow(Date.now());
    if (!moving) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [moving, run, waiting]);

  const ask = async (what: string, send: () => Promise<{ ok: true; done: string } | { ok: false; reason: string }>, failed: string): Promise<void> => {
    setBusy(what);
    try {
      const done = await send();
      if (!done.ok) toaster.show({ kind: "problem", title: failed, text: done.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: failureText(err, "change") });
    } finally {
      setBusy(null);
    }
  };
  const close = (): void => void bridge.request("raidWelcome.dismiss", {}).catch(() => undefined);
  const cancel = (eventId: string): Promise<void> =>
    ask(`cancel-${eventId}`, () => bridge.request("raidWelcome.cancelShoutout", { eventId }), spell("The shoutout wasn't cancelled"));
  const title = !run ? "Shoutouts waiting" : run.eventId ? `Welcoming ${run.raider.name}` : "Trying a clip";
  // Said once for each change of a line, not each second of a countdown.
  const heard = [...steps.map((s) => s.title), ...waiting.map((w) => `${w.raider.name}'s shoutout is waiting`)].join(". ");

  return (
    <section className="rw-run" aria-labelledby={`${id}-title`}>
      <div className="panel-head">
        <h3 id={`${id}-title`}>{title}</h3>
        <span className="spacer" />
        {run?.finished && <Button label="Close" icon="x" iconOnly size="sm" variant="ghost" onClick={close} />}
      </div>
      <ul className="rw" aria-label={title}>
        {steps.map((step) => {
          const look = stepLook(step);
          const words = stepWords(step, now);
          return (
            <li key={step.kind} className={look.tone ? `rws ${look.tone}` : "rws"} data-step={step.kind} data-status={step.status}>
              <span className="st">
                <Icon name={look.icon} size="sm" />
              </span>
              <div>
                {look.plain ? <span>{words.title}</span> : <b>{words.title}</b>}
                {words.detail && <span className="s">{words.detail}</span>}
              </div>
              {step.kind === "clip" && step.stoppable ? (
                <Button
                  label="Stop it"
                  size="sm"
                  disabled={offline}
                  busy={busy === "stop"}
                  onClick={() => void ask("stop", () => bridge.request("raidWelcome.stopClip", {}), "The clip didn't stop")}
                />
              ) : step.kind === "shoutout" && step.status === "waiting" && run ? (
                <Button
                  label="Cancel"
                  size="sm"
                  aria-label={`Cancel ${run.raider.name}'s shoutout`}
                  disabled={offline}
                  busy={busy === `cancel-${run.eventId}`}
                  onClick={() => void cancel(run.eventId)}
                />
              ) : step.retry ? (
                <Button
                  label="Try again"
                  size="sm"
                  aria-label={`Try again: ${step.title}`}
                  disabled={offline}
                  busy={busy === step.kind}
                  onClick={() => void ask(step.kind, () => bridge.request("raidWelcome.retry", { kind: step.kind }), "Not tried again")}
                />
              ) : null}
            </li>
          );
        })}
        {waiting.map((w) => (
          <li key={`wait-${w.eventId}`} className="rws no" data-step="waiting-shoutout" data-status="waiting">
            <span className="st">
              <Icon name="clock" size="sm" />
            </span>
            <div>
              <b>{waitingWords(w, now)}</b>
              <span className="s">Twitch allows one every 2 minutes</span>
            </div>
            <Button
              label="Cancel"
              size="sm"
              aria-label={`Cancel ${w.raider.name}'s shoutout`}
              disabled={offline}
              busy={busy === `cancel-${w.eventId}`}
              onClick={() => void cancel(w.eventId)}
            />
          </li>
        ))}
      </ul>
      <span className="sr-only" role="status">
        {heard}
      </span>
    </section>
  );
}
