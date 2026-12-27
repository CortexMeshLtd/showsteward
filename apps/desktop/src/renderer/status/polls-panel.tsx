/**
 * The "Poll and prediction" card (mock-ups D-32 and D-33, decision record 40): start a Twitch poll
 * or prediction from a short form, watch the count live, end a poll early, lock a prediction, pay
 * out the winner or give the points back. Polls and predictions started on Twitch's own site or by
 * a rule show here too, because Twitch runs one of each at a time.
 *
 * A dashboard panel: "Add panel" (D-24) puts it on the dashboard. Self-contained: it reads `polls.get`, follows `polls.state`, and acts through
 * `polls.*` and `predictions.*`, whose results never fail as calls but say what happened. A refusal
 * becomes one of the card's banners (D-32, D-33 "If it can't start").
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  checkPollDraft,
  checkPredictionDraft,
  POLL_LIMITS,
  PREDICTION_LIMITS,
  type Poll,
  type PollDraft,
  type PollsResult,
  type PollsState,
  type Prediction,
  type PredictionDraft,
  type PredictionOutcome,
  type TwitchAuthState,
} from "@showsteward/protocol";
import { autofocus, Banner, Button, Chip, Dialog, Icon, Segmented, useFloating, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { PanelHead, type HeadAction } from "../dashboard/panel-frame.js";
import { failureText } from "../commands/commands-format.js";
import { usePermissionAsk } from "../connections/twitch-shared.js";
import { usePopoverClose } from "../shell/popover-focus.js";
import {
  chooseTime,
  pollForm,
  pollPoints,
  predictionForm,
  typeTime,
  type PollFormDraft,
  type PollsDrafts,
  type PredictionFormDraft,
  type TimeDraft,
} from "./polls-drafts.js";
import {
  AFFILIATE_HELP,
  clockText,
  countText,
  draftFromPoll,
  draftFromPrediction,
  lastPollLine,
  lastPredictionLine,
  listCount,
  locksInText,
  paidOutLine,
  payOutCheck,
  pointsPeopleText,
  pointsVotingLine,
  POLL_TIMES,
  PAY_OUT_HINT,
  pollRows,
  pollVotes,
  PREDICTION_TIMES,
  predictionPeople,
  predictionPoints,
  predictionRows,
  problemBanner,
  recentPollLabel,
  recentPredictionLabel,
  standingBanner,
  showsResult,
  startingSide,
  timeLeftText,
  votesText,
  wonName,
  type CardAction,
  type ChoiceRow,
  type ProblemBanner,
} from "./polls-format.js";

type Side = "poll" | "prediction";
type Failure = { banner: ProblemBanner; retry?: () => void };

const EMPTY_POLL: PollDraft = { question: "", choices: ["", ""], seconds: 120, pointsPerVote: null };
const EMPTY_PREDICTION: PredictionDraft = { question: "", outcomes: ["", ""], seconds: 60 };

/** The Core's state: `polls.get` once (and when the background service comes back), then every `polls.state`, keeping whichever is newest. */
function usePollsState(connection: ConnectionState | null): [PollsState | null, (s: PollsState) => void] {
  const bridge = useBridge();
  const [state, setState] = useState<PollsState | null>(null);
  const connected = connection === "connected";
  useEffect(() => {
    let heard = false;
    let live = true;
    const stop = bridge.subscribe("polls.state", (next) => {
      heard = true;
      setState(next);
    });
    if (connected)
      bridge.request("polls.get", {}).then(
        (now) => live && !heard && setState(now),
        () => undefined,
      );
    return () => {
      live = false;
      stop();
    };
  }, [bridge, connected]);
  return [state, setState];
}

/** The time now, once a second while `on`. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

export function PollsPanel({
  connection,
  auth,
  drafts,
}: {
  connection: ConnectionState | null;
  auth: TwitchAuthState | null;
  /** The forms being written, kept by the window while this panel moves or folds. */
  drafts: PollsDrafts;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [needs, askDialog] = usePermissionAsk(auth);
  const [state] = usePollsState(connection);
  const offline = connection !== "connected";
  const form = useSyncExternalStore(drafts.subscribe, drafts.get);
  const side = form.side;
  const setSide = (next: Side): void => drafts.set({ side: next });
  const pick = (next: Side): void => {
    setFailure(null);
    setSide(next);
  };
  // The form just opened takes the keyboard; one that comes back with its panel does not.
  const opening = useRef<Side | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [check, setCheck] = useState<{ kind: "pay"; outcome: PredictionOutcome } | { kind: "cancel" } | null>(null);
  const title = useId();

  const poll = state?.poll ?? null;
  const prediction = state?.prediction ?? null;
  const pollRunning = poll?.status === "running";
  const predictionLive = prediction?.status === "open" || prediction?.status === "locked";
  const now = useNow(pollRunning || prediction?.status === "open");

  // The side follows what starts running until the streamer picks one.
  // A result the card watched end stays until the next one starts; an older one only for a while.
  const watched = useRef(new Set<string>());
  if (poll && pollRunning) watched.current.add(poll.id);
  if (prediction && predictionLive) watched.current.add(prediction.id);
  const shown: Side = side ?? startingSide(state, now);
  const pollResult = poll && poll.status === "ended" && !dismissed.has(poll.id) && showsResult(poll.endedAt, watched.current.has(poll.id), now) ? poll : null;
  const predictionResult =
    prediction && !predictionLive && !dismissed.has(prediction.id) && showsResult(prediction.endedAt, watched.current.has(prediction.id), now)
      ? prediction
      : null;
  const pollBusy = form.poll !== null || pollRunning || pollResult !== null;
  const predictionBusy = form.prediction !== null || predictionLive || predictionResult !== null;
  const idle = !pollBusy && !predictionBusy;
  const standing = state ? standingBanner(state.ready) : null;
  const canStart = !offline && state !== null && state.ready.signedIn && state.ready.channel !== "other";

  /** Sends one request with `key` busy; a refusal becomes a banner, a success a toast. */
  async function act(key: string, action: CardAction, send: () => Promise<PollsResult>, retry?: () => void): Promise<boolean> {
    setBusy(key);
    setFailure(null);
    try {
      const result = await send();
      if (result.ok) {
        toaster.show({ kind: "done", title: result.done });
        return true;
      }
      if (result.problem === "permission") {
        if (await needs(result.feature ?? "polls")) setFailure(null);
        else setFailure({ banner: problemBanner(action, "permission", result.reason, state) });
        return false;
      }
      setFailure({ banner: problemBanner(action, result.problem, result.reason, state), ...(retry ? { retry } : {}) });
      return false;
    } catch (err) {
      setFailure({ banner: problemBanner(action, "twitch", failureText(err, "change"), state), ...(retry ? { retry } : {}) });
      return false;
    } finally {
      setBusy(null);
    }
  }

  /** The permission first (X-03), then the action. */
  async function withPermission(run: () => Promise<void>): Promise<void> {
    if (state && state.ready.signedIn && !state.ready.permission && !(await needs("polls"))) return;
    await run();
  }

  const openPollForm = (draft: PollDraft = EMPTY_POLL): void => {
    if (poll) setDismissed((s) => new Set(s).add(poll.id));
    setFailure(null);
    opening.current = "poll";
    drafts.set({ side: "poll", poll: pollForm(draft) });
  };
  const openPredictionForm = (draft: PredictionDraft = EMPTY_PREDICTION): void => {
    if (prediction && !predictionLive) setDismissed((s) => new Set(s).add(prediction.id));
    setFailure(null);
    opening.current = "prediction";
    drafts.set({ side: "prediction", prediction: predictionForm(draft) });
  };

  const startPoll = (draft: PollDraft): Promise<void> =>
    withPermission(async () => {
      if (await act("start-poll", "start-poll", () => bridge.request("polls.start", draft))) drafts.set({ poll: null });
    });
  const startPrediction = (draft: PredictionDraft): Promise<void> =>
    withPermission(async () => {
      if (await act("start-prediction", "start-prediction", () => bridge.request("predictions.start", draft))) drafts.set({ prediction: null });
    });
  const endPoll = (removeFromChat: boolean): Promise<boolean> => act("end", "end-poll", () => bridge.request("polls.end", { removeFromChat }));
  const hidePoll = (hidden: boolean): Promise<boolean> => act("hide", "hide", () => bridge.request("polls.hideOnStream", { kind: "poll", hidden }));
  const lock = (): Promise<boolean> => act("lock", "lock", () => bridge.request("predictions.lock", {}));
  const payOut = (outcome: PredictionOutcome): Promise<boolean> =>
    act(
      `pay-${outcome.id}`,
      "pay-out",
      () => bridge.request("predictions.payOut", { outcomeId: outcome.id }),
      () => void payOut(outcome),
    );
  const cancelPrediction = (): Promise<boolean> => act("cancel", "cancel", () => bridge.request("predictions.cancel", {}));

  // ---------- the banners ----------
  const bannerOf = (b: ProblemBanner, retry?: () => void): ReactElement => (
    <Banner
      tone={b.tone}
      icon={b.icon}
      title={b.title}
      text={b.text}
      asWritten
      className="pp-banner"
      actions={
        b.action === "end-poll" ? (
          <Button label="End it" size="sm" busy={busy === "end"} onClick={() => void endPoll(false)} />
        ) : b.action === "learn-more" ? (
          <a className="btn sm" href={AFFILIATE_HELP} target="_blank" rel="noopener noreferrer">
            Learn more
          </a>
        ) : b.action === "allow" ? (
          <Button label="Allow it on Twitch" size="sm" onClick={() => void needs("polls")} />
        ) : b.action === "retry" && retry ? (
          <Button label="Try again" size="sm" onClick={retry} />
        ) : undefined
      }
    />
  );
  const banners: ReactNode = (
    <>
      {standing && (!failure || failure.banner.title !== standing.title) && bannerOf(standing)}
      {failure && (
        <div role="alert" className="pp-failure">
          {bannerOf(failure.banner, failure.retry)}
        </div>
      )}
    </>
  );

  // ---------- the body ----------
  let body: ReactElement;
  if (!state) body = <p className="small muted pp">Loading polls and predictions…</p>;
  else if (idle || (shown === "poll" && !pollBusy) || (shown === "prediction" && !predictionBusy))
    body = (
      <div className="pp">
        <div className="row wrap">
          <Button label="Start a poll" icon="sort" variant="primary" size="sm" disabled={!canStart} onClick={() => openPollForm()} />
          <Button label="Start a prediction" icon="award" size="sm" disabled={!canStart} onClick={() => openPredictionForm()} />
        </div>
        {poll && poll.status !== "running" && <div className="small muted">{lastPollLine(poll)}</div>}
        {prediction && !predictionLive && <div className="small muted">{lastPredictionLine(prediction)}</div>}
      </div>
    );
  else if (shown === "poll") {
    if (form.poll)
      body = (
        <PollForm
          key="poll-form"
          form={form.poll}
          onEdit={drafts.editPoll}
          opening={opening}
          recent={state.recentPolls}
          busy={busy === "start-poll"}
          disabled={!canStart}
          onStart={(d) => void startPoll(d)}
          onCancel={() => {
            setFailure(null);
            drafts.set({ poll: null });
          }}
        />
      );
    else if (pollRunning && poll)
      body = (
        <RunningPoll
          poll={poll}
          now={now}
          hidden={state.hiddenOnStream.poll}
          offline={offline}
          busy={busy}
          onEnd={() => void endPoll(false)}
          onArchive={() => void endPoll(true)}
          onHide={(hidden) => void hidePoll(hidden)}
        />
      );
    else
      body = <PollResult poll={pollResult!} disabled={!canStart} onAnother={() => openPollForm()} onAgain={() => openPollForm(draftFromPoll(pollResult!))} />;
  } else if (form.prediction)
    body = (
      <PredictionForm
        key="prediction-form"
        form={form.prediction}
        onEdit={drafts.editPrediction}
        opening={opening}
        recent={state.recentPredictions}
        busy={busy === "start-prediction"}
        disabled={!canStart}
        onStart={(d) => void startPrediction(d)}
        onCancel={() => {
          setFailure(null);
          drafts.set({ prediction: null });
        }}
      />
    );
  else if (prediction && predictionLive)
    body = (
      <LivePrediction
        prediction={prediction}
        now={now}
        offline={offline}
        busy={busy}
        onLock={() => void lock()}
        onPay={(outcome) => setCheck({ kind: "pay", outcome })}
        onCancel={() => setCheck({ kind: "cancel" })}
      />
    );
  else
    body = (
      <PredictionEnded
        prediction={predictionResult!}
        disabled={!canStart}
        onAnother={() => openPredictionForm()}
        onAgain={() => openPredictionForm(draftFromPrediction(predictionResult!))}
      />
    );

  return (
    <section className="panel pp-panel live-data" aria-labelledby={title}>
      <PanelHead titleId={title} title="Poll and prediction" actions={idle ? [] : [sideAction(shown, pick)]} />
      {banners}
      {body}
      {check?.kind === "pay" && prediction && (
        <CheckDialog
          {...payOutCheck(prediction, check.outcome)}
          confirmLabel="Pay out"
          cancelLabel="Cancel"
          tone="primary"
          onDone={(yes) => {
            const outcome = check.outcome;
            setCheck(null);
            if (yes) void payOut(outcome);
          }}
        />
      )}
      {check?.kind === "cancel" && (
        <CheckDialog
          title="Cancel the prediction?"
          body="Everyone gets back the points they put in. Nobody wins."
          confirmLabel="Cancel and give points back"
          cancelLabel="Keep it"
          tone="danger"
          onDone={(yes) => {
            setCheck(null);
            if (yes) void cancelPrediction();
          }}
        />
      )}
      {askDialog}
    </section>
  );
}

// ---------------------------------------------------------------- the head

/**
 * Poll or prediction, in the head while there is something to switch between (UX-009). In a narrow panel it moves into
 * the panel's More menu as the same two choices.
 */
function sideAction(shown: Side, pick: (side: Side) => void): HeadAction {
  return {
    key: "side",
    priority: 1,
    render: () => (
      <Segmented
        label="Poll or prediction"
        options={[{ label: "Poll" }, { label: "Prediction" }]}
        value={shown === "poll" ? 0 : 1}
        onChange={(i) => pick(i === 0 ? "poll" : "prediction")}
      />
    ),
    menu: () => [
      { label: "Poll", group: "Poll or prediction", checked: shown === "poll", onSelect: () => pick("poll") },
      { label: "Prediction", checked: shown === "prediction", onSelect: () => pick("prediction") },
    ],
  };
}

// ---------------------------------------------------------------- the rows

/** `end`: a control at the end of a row's line (a locked prediction's Won, UX-046). */
function Rows({ rows, label, end }: { rows: readonly ChoiceRow[]; label: string; end?: (row: ChoiceRow) => ReactNode }): ReactElement {
  return (
    <ul className="pp-rows" aria-label={label}>
      {rows.map((r) => (
        <li key={r.id} className={["pp-ch", r.second && "o2", r.look].filter(Boolean).join(" ")}>
          <div className="t">
            <b>{r.title}</b>
            {r.look === "win" && <span className="sr-only">(won)</span>}
            <span className="n">
              <span className="pp-long">{r.detail}</span>
              <span className="pp-short">{r.short}</span>
            </span>
            <span className="pc">{r.share}%</span>
            {end?.(r)}
          </div>
          <div className="progress" role="progressbar" aria-label={r.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={r.share}>
            <i style={{ "--v": `${r.share}%` } as React.CSSProperties} />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- polls

function RunningPoll({
  poll,
  now,
  hidden,
  offline,
  busy,
  onEnd,
  onArchive,
  onHide,
}: {
  poll: Poll;
  now: number;
  hidden: boolean;
  offline: boolean;
  busy: string | null;
  onEnd: () => void;
  onArchive: () => void;
  onHide: (hidden: boolean) => void;
}): ReactElement {
  const points = pointsVotingLine(poll);
  return (
    <>
      <div className="pp">
        <div className="row">
          <Chip tone="accent">
            <span className="dot live" /> Poll running
          </Chip>
          <span className="num small" aria-label={`Voting closes in ${clockText(poll.endsAt - now)}`}>
            {timeLeftText(poll.endsAt, now)}
          </span>
          <span className="spacer" />
          <span className="small muted num">{votesText(pollVotes(poll))}</span>
        </div>
        <div className="q">{poll.question}</div>
        <Rows rows={pollRows(poll)} label="Votes so far" />
        {points && <div className="small muted">{points}</div>}
      </div>
      <div className="pp-acts">
        <Button label="End now" size="sm" busy={busy === "end"} disabled={offline} onClick={onEnd} />
        <MoreMenu label="More" title="More for this poll">
          {(close) => (
            <>
              <button
                type="button"
                disabled={offline}
                onClick={() => {
                  close();
                  onArchive();
                }}
              >
                <Icon name="eyeoff" size="sm" /> End and take it out of chat
              </button>
              <div className="desc">Viewers no longer see the result on Twitch.</div>
              <button
                type="button"
                disabled={offline}
                onClick={() => {
                  close();
                  onHide(!hidden);
                }}
              >
                <Icon name="tv" size="sm" /> {hidden ? "Show it on stream again" : "Hide it on stream"}
              </button>
            </>
          )}
        </MoreMenu>
        <span className="spacer" />
        <span className="small muted">
          <Icon name={hidden ? "eyeoff" : "tv"} size="sm" /> {hidden ? "Hidden on stream" : "On stream"}
        </span>
      </div>
    </>
  );
}

function PollResult({ poll, disabled, onAnother, onAgain }: { poll: Poll; disabled: boolean; onAnother: () => void; onAgain: () => void }): ReactElement {
  return (
    <>
      <div className="pp">
        <div className="row">
          <Chip tone="good" icon="check">
            Poll ended
          </Chip>
          <span className="spacer" />
          <span className="small muted num">{votesText(pollVotes(poll))}</span>
        </div>
        <div className="q">{poll.question}</div>
        <Rows rows={pollRows(poll)} label="Result" />
        {poll.archived && <div className="small muted">Taken out of chat: viewers no longer see the result on Twitch.</div>}
      </div>
      <div className="pp-acts">
        <Button label="Start another poll" icon="sort" size="sm" disabled={disabled} onClick={onAnother} />
        <Button label="Run it again" icon="copy" variant="ghost" size="sm" disabled={disabled} onClick={onAgain} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- predictions

function LivePrediction({
  prediction,
  now,
  offline,
  busy,
  onLock,
  onPay,
  onCancel,
}: {
  prediction: Prediction;
  now: number;
  offline: boolean;
  busy: string | null;
  onLock: () => void;
  onPay: (outcome: PredictionOutcome) => void;
  onCancel: () => void;
}): ReactElement {
  const locked = prediction.status === "locked";
  const totals = <span className="small muted num">{pointsPeopleText(predictionPoints(prediction), predictionPeople(prediction))}</span>;
  return (
    <>
      <div className="pp">
        <div className="row">
          {locked ? (
            <>
              <Chip icon="lock">Locked</Chip>
              {prediction.lockedAt !== null && <span className="small muted">at {timeOfDay(prediction.lockedAt)}</span>}
            </>
          ) : (
            <>
              <Chip tone="accent">
                <span className="dot live" /> Predicting
              </Chip>
              <span className="num small">{locksInText(prediction.locksAt, now)}</span>
            </>
          )}
          <span className="spacer" />
          {totals}
        </div>
        <div className="q">{prediction.question}</div>
        {locked && <div className="small muted pp-hint">{PAY_OUT_HINT}</div>}
        <Rows
          rows={predictionRows(prediction)}
          label="Points so far"
          end={
            locked
              ? (row) => {
                  const outcome = prediction.outcomes.find((o) => o.id === row.id);
                  return (
                    outcome && (
                      <Button
                        label="Won"
                        icon="award"
                        size="sm"
                        className="pp-won"
                        aria-label={wonName(outcome.title)}
                        title={wonName(outcome.title)}
                        busy={busy === `pay-${outcome.id}`}
                        disabled={offline}
                        onClick={() => onPay(outcome)}
                      />
                    )
                  );
                }
              : undefined
          }
        />
      </div>
      <div className="pp-acts">
        {!locked && <Button label="Lock now" icon="lock" size="sm" busy={busy === "lock"} disabled={offline} onClick={onLock} />}
        <Button label="Cancel and give points back…" variant="ghost" size="sm" busy={busy === "cancel"} disabled={offline} onClick={onCancel} />
        {locked && (
          <>
            <span className="spacer" />
            <span className="small dim">Twitch gives the points back by itself after 24 hours.</span>
          </>
        )}
      </div>
    </>
  );
}

function PredictionEnded({
  prediction,
  disabled,
  onAnother,
  onAgain,
}: {
  prediction: Prediction;
  disabled: boolean;
  onAnother: () => void;
  onAgain: () => void;
}): ReactElement {
  const paid = prediction.status === "paid";
  return (
    <>
      <div className="pp pp-done">
        <div className="row">
          {paid ? (
            <Chip tone="good" icon="check">
              Paid out
            </Chip>
          ) : (
            <Chip icon="refresh">Cancelled</Chip>
          )}
          <span className="small muted">{paid ? paidOutLine(prediction) : "Everyone got their points back."}</span>
        </div>
      </div>
      <div className="pp-acts">
        <Button label="Start another prediction" icon="award" size="sm" disabled={disabled} onClick={onAnother} />
        <Button label="Run it again" icon="copy" variant="ghost" size="sm" disabled={disabled} onClick={onAgain} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- the forms

/** Which form was just opened by a button, until it has drawn. */
type Opening = { current: Side | null };

/** A ref for the question: it takes the keyboard when a button opened the form, not when the form comes back with its panel. */
function useFocusOnOpen(opening: Opening, side: Side): (el: HTMLInputElement | null) => void {
  return useCallback(
    (el) => {
      if (!el || opening.current !== side) return;
      opening.current = null;
      el.focus();
    },
    [opening, side],
  );
}

/** A time choice: one of the buttons, or "Other…" with a typed length. */
function TimeField({
  label,
  times,
  time,
  hint,
  onChange,
}: {
  label: string;
  times: readonly { seconds: number; label: string }[];
  time: TimeDraft;
  hint: string;
  onChange: (time: TimeDraft) => void;
}): ReactElement {
  const id = useId();
  const choice = time.other ? -1 : times.findIndex((t) => t.seconds === time.seconds);
  return (
    <div className="field">
      <label id={id}>{label}</label>
      <div className="row wrap">
        <Segmented
          label={label}
          options={[...times.map((t) => ({ label: t.label })), { label: "Other…" }]}
          value={choice < 0 ? times.length : choice}
          onChange={(i) => onChange(chooseTime(time, times[i]?.seconds ?? null))}
        />
        {time.other && (
          <input
            className="input num pp-time"
            aria-label={`${label}, minutes and seconds`}
            placeholder="1:30"
            value={time.text}
            onChange={(e) => onChange(typeTime(e.currentTarget.value))}
          />
        )}
        <span className="small muted">{hint}</span>
      </div>
    </div>
  );
}

/** "Recent questions": the last ten, to fill the form again. */
function RecentMenu<D>({ items, label, onPick }: { items: readonly D[]; label: (d: D) => string; onPick: (d: D) => void }): ReactElement | null {
  if (items.length === 0) return null;
  return (
    <MoreMenu label="Recent questions" title="Recent questions" end dim>
      {(close) =>
        items.map((d, i) => (
          <button
            key={i}
            type="button"
            onClick={() => {
              close();
              onPick(d);
            }}
          >
            {label(d)}
          </button>
        ))
      }
    </MoreMenu>
  );
}

/** Ctrl + Enter anywhere in a form starts it. */
const ctrlEnter =
  (run: () => void) =>
  (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      run();
    }
  };

function Options({
  noun,
  values,
  max,
  min,
  limit,
  dots,
  focusLast,
  onChange,
  onAdd,
}: {
  noun: "Choice" | "Outcome";
  values: readonly string[];
  max: number;
  min: number;
  limit: number;
  dots: boolean;
  focusLast: boolean;
  onChange: (values: string[]) => void;
  onAdd: () => void;
}): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (focusLast)
      list.current
        ?.querySelectorAll<HTMLInputElement>("input")
        .item(values.length - 1)
        ?.focus();
  }, [focusLast, values.length]);
  return (
    <div className="col pp-opts" ref={list}>
      {values.map((v, i) => (
        <div className="opt" key={i}>
          {dots && <span className={values.length === 2 && i === 1 ? "dot pp-dot o2" : "dot pp-dot"} aria-hidden="true" />}
          <input
            className="input"
            aria-label={`${noun} ${i + 1}`}
            value={v}
            maxLength={limit}
            onChange={(e) => onChange(values.map((x, j) => (j === i ? e.currentTarget.value : x)))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && i === values.length - 1 && values.length < max) {
                e.preventDefault();
                onAdd();
              }
            }}
          />
          {values.length > min && (
            <Button
              label={`Remove ${noun.toLowerCase()} ${i + 1}`}
              title={`Remove ${noun.toLowerCase()} ${i + 1}`}
              icon="x"
              iconOnly
              variant="ghost"
              size="sm"
              onClick={() => onChange(values.filter((_, j) => j !== i))}
            />
          )}
        </div>
      ))}
      {values.length < max && (
        <Button label={noun === "Choice" ? "Add a choice" : "Add an outcome"} icon="plus" variant="ghost" size="sm" className="pp-add" onClick={onAdd} />
      )}
    </div>
  );
}

function FormError({ text }: { text: string | null }): ReactElement | null {
  return text ? (
    <p className="small bad pp-error" role="alert">
      {text}
    </p>
  ) : null;
}

function PollForm({
  form,
  onEdit,
  opening,
  recent,
  busy,
  disabled,
  onStart,
  onCancel,
}: {
  form: PollFormDraft;
  onEdit: (change: Partial<PollFormDraft>) => void;
  opening: Opening;
  recent: readonly PollDraft[];
  busy: boolean;
  disabled: boolean;
  onStart: (draft: PollDraft) => void;
  onCancel: () => void;
}): ReactElement {
  const { question, choices, time, pointsOn, points } = form;
  const { seconds } = time;
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const qid = useId();
  const first = useFocusOnOpen(opening, "poll");

  const fill = (d: PollDraft): void => {
    onEdit(pollForm(d));
    setError(null);
  };

  const submit = (): void => {
    if (disabled || busy) return;
    if (seconds === null) {
      setError("Type how long voting is open, such as 1:30. It can be 15 seconds to 30 minutes.");
      return;
    }
    const pts = pollPoints(form);
    if (pts === "wrong") {
      setError("Type the channel points for each extra vote, from 1 to 1,000,000.");
      return;
    }
    const checked = checkPollDraft({ question, choices, seconds, pointsPerVote: pts });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    onStart(checked.value);
  };

  return (
    <div onKeyDown={ctrlEnter(submit)}>
      <div className="pp">
        <div className="field">
          <div className="row">
            <label className="grow" htmlFor={qid}>
              Question
            </label>
            <span className="count">{countText(question, POLL_LIMITS.question)}</span>
          </div>
          <input
            id={qid}
            className="input"
            ref={first}
            value={question}
            maxLength={POLL_LIMITS.question}
            onChange={(e) => onEdit({ question: e.currentTarget.value })}
          />
        </div>
        <div className="field">
          {/* UX-110: the label and its count on one line, the hint under them, so nothing runs into anything in a narrow panel. */}
          <div className="row">
            <span className="grow pp-label">Choices</span>
            <span className="count">{listCount(choices, POLL_LIMITS.maxChoices)}</span>
          </div>
          <span className="count pp-hint">2 to 5, up to 25 letters each</span>
          <Options
            noun="Choice"
            values={choices}
            min={POLL_LIMITS.minChoices}
            max={POLL_LIMITS.maxChoices}
            limit={POLL_LIMITS.choice}
            dots={false}
            focusLast={added}
            onChange={(v) => {
              setAdded(false);
              onEdit({ choices: v });
            }}
            onAdd={() => {
              setAdded(true);
              onEdit({ choices: [...choices, ""] });
            }}
          />
        </div>
        <TimeField label="Voting is open for" times={POLL_TIMES} time={time} hint="15 seconds to 30 minutes" onChange={(next) => onEdit({ time: next })} />
        <div className="setting pp-points">
          <div className="grow">
            <b>Extra votes with channel points</b>
            <span>Viewers can spend points for more votes</span>
          </div>
          <input
            className="switch"
            type="checkbox"
            role="switch"
            aria-label="Extra votes with channel points"
            checked={pointsOn}
            onChange={(e) => onEdit({ pointsOn: e.currentTarget.checked })}
          />
          <input
            className="input num pp-pts"
            aria-label="Points for each extra vote"
            inputMode="numeric"
            value={points}
            disabled={!pointsOn}
            onChange={(e) => onEdit({ points: e.currentTarget.value })}
          />
          <span className="small muted">points a vote</span>
        </div>
        <FormError text={error} />
      </div>
      <div className="pp-acts">
        <Button label="Start poll" variant="primary" size="sm" busy={busy} disabled={disabled} onClick={submit} />
        <Button label="Cancel" variant="ghost" size="sm" onClick={onCancel} />
        <span className="spacer" />
        <RecentMenu items={recent} label={recentPollLabel} onPick={fill} />
      </div>
    </div>
  );
}

function PredictionForm({
  form,
  onEdit,
  opening,
  recent,
  busy,
  disabled,
  onStart,
  onCancel,
}: {
  form: PredictionFormDraft;
  onEdit: (change: Partial<PredictionFormDraft>) => void;
  opening: Opening;
  recent: readonly PredictionDraft[];
  busy: boolean;
  disabled: boolean;
  onStart: (draft: PredictionDraft) => void;
  onCancel: () => void;
}): ReactElement {
  const { question, outcomes, time } = form;
  const { seconds } = time;
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const qid = useId();
  const first = useFocusOnOpen(opening, "prediction");

  const fill = (d: PredictionDraft): void => {
    onEdit(predictionForm(d));
    setError(null);
  };

  const submit = (): void => {
    if (disabled || busy) return;
    if (seconds === null) {
      setError("Type how long viewers can predict, such as 1:30. It can be 1 second to 30 minutes.");
      return;
    }
    const checked = checkPredictionDraft({ question, outcomes, seconds });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    onStart(checked.value);
  };

  return (
    <div onKeyDown={ctrlEnter(submit)}>
      <div className="pp">
        <div className="field">
          <div className="row">
            <label className="grow" htmlFor={qid}>
              Question
            </label>
            <span className="count">{countText(question, PREDICTION_LIMITS.question)}</span>
          </div>
          <input
            id={qid}
            className="input"
            ref={first}
            value={question}
            maxLength={PREDICTION_LIMITS.question}
            onChange={(e) => onEdit({ question: e.currentTarget.value })}
          />
        </div>
        <div className="field">
          <div className="row">
            <span className="grow pp-label">Outcomes</span>
            <span className="count">{listCount(outcomes, PREDICTION_LIMITS.maxOutcomes)}</span>
          </div>
          <span className="count pp-hint">2 to 10, up to 25 letters each</span>
          <Options
            noun="Outcome"
            values={outcomes}
            min={PREDICTION_LIMITS.minOutcomes}
            max={PREDICTION_LIMITS.maxOutcomes}
            limit={PREDICTION_LIMITS.outcome}
            dots
            focusLast={added}
            onChange={(v) => {
              setAdded(false);
              onEdit({ outcomes: v });
            }}
            onAdd={() => {
              setAdded(true);
              onEdit({ outcomes: [...outcomes, ""] });
            }}
          />
        </div>
        <TimeField label="Viewers can predict for" times={PREDICTION_TIMES} time={time} hint="up to 30 minutes" onChange={(next) => onEdit({ time: next })} />
        <FormError text={error} />
      </div>
      <div className="pp-acts">
        <Button label="Start prediction" variant="primary" size="sm" busy={busy} disabled={disabled} onClick={submit} />
        <Button label="Cancel" variant="ghost" size="sm" onClick={onCancel} />
        <span className="spacer" />
        <RecentMenu items={recent} label={recentPredictionLabel} onPick={fill} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- small parts

/**
 * A small popover of buttons (D-32 "More", "Recent questions"): the arrow keys move through it,
 * Esc closes it and focus goes back to its button. Placed by the shared useFloating (UX-004): under
 * its button, above it when there is no room below, inside the window. `end`: right edges level.
 */
function MoreMenu({
  label,
  title,
  end = false,
  dim = false,
  children,
}: {
  label: string;
  title: string;
  end?: boolean;
  dim?: boolean;
  children: (close: () => void) => ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = usePopoverClose({ open, inside: wrap, opener: () => trigger.current, onClose: () => setOpen(false) });
  useFloating(open, trigger, pop, end ? "right" : "left");
  useLayoutEffect(() => {
    if (open) pop.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = [...(pop.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close("escape");
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
  };

  return (
    <div className="pp-menu-wrap" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        className={dim ? "btn ghost sm pp-recent" : "btn ghost sm"}
        title={title}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => (open ? close("escape") : setOpen(true))}
      >
        <span>{label}</span>
        <Icon name="down" size="sm" />
      </button>
      {open && (
        <div
          className="menu pop pp-menu"
          id={id}
          ref={pop}
          popover="manual"
          role="group"
          aria-label={title}
          onKeyDown={onKeyDown}
          onBlur={(event) => {
            if (!wrap.current?.contains(event.relatedTarget)) setOpen(false);
          }}
        >
          {children(() => close("done"))}
        </div>
      )}
    </div>
  );
}

/** The check before paying out or cancelling (D-33): Enter confirms, Esc goes back. */
function CheckDialog({
  title,
  body,
  confirmLabel,
  cancelLabel,
  tone,
  onDone,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  tone: "primary" | "danger";
  onDone: (yes: boolean) => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = (value: string) => () => dialog.current?.close(value);
  return (
    <Dialog ref={dialog} question labelledBy={`${id}-t`} describedBy={`${id}-b`} onClose={(value) => onDone(value === "confirm")}>
      <h2 id={`${id}-t`}>{title}</h2>
      <p id={`${id}-b`}>{body}</p>
      <div className="row end">
        <button className="btn ghost" type="button" ref={tone === "danger" ? autofocus : undefined} onClick={close("cancel")}>
          {cancelLabel}
        </button>
        <button className={`btn ${tone}`} type="button" ref={tone === "danger" ? undefined : autofocus} onClick={close("confirm")}>
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
