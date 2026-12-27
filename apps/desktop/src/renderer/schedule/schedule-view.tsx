/**
 * The Twitch schedule in the Studio (S-40; decision record 56): a week at a time, the next stream, a
 * holiday, and how viewers hear of it. Twitch holds it and sends nothing when it changes, so it is read
 * again each time this page opens. S-41's form is schedule-form.tsx.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react";
import {
  addDays,
  mondayOf,
  NEXT_STREAM_WIDGET,
  shortDate,
  wallTime,
  weekdayName,
  zoneCity,
  type ScheduleState,
  type ScheduleStream,
  type ScheduleWeek,
  type ShowsState,
  type TwitchAuthState,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, EmptyState, Icon, PageHeader, SettingRow, Switch, useBusy, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { builtinRoute } from "../commands/builtin-format.js";
import { useBuiltinCommands } from "../commands/builtin-list.js";
import { failureText } from "../commands/commands-format.js";
import { errorWords, SignInCode, useTwitchSignIn } from "../connections/twitch-shared.js";
import { useNow } from "../connections/use-now.js";
import { layoutName, openLayout, showingNow } from "../overlays/layouts-format.js";
import { useLayoutContents, useLayouts } from "../overlays/overlay-frame.js";
import { widgetRoute } from "../overlays/overlays-format.js";
import {
  blockedWords,
  blockWords,
  clockWords,
  detailWords,
  holidayDays,
  holidayWords,
  isOver,
  replyNow,
  startWords,
  untilWords,
  weekWords,
  whenWords,
} from "./schedule-format.js";
import { ScheduleFormDialog } from "./schedule-form.js";
import { showNameOf, useScheduleChanges, type ScheduleChanges } from "./use-schedule.js";

const NOT_READ = "ShowSteward could not read your schedule";

export function ScheduleScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("schedule.state");
  const auth = useTopic("twitch.auth");
  const shows = useTopic("shows.state");
  const changes = useScheduleChanges(auth);
  const [reading, read] = useBusy();
  const connected = connection === "connected";
  const signedOut = state?.status === "signed-out";

  // What Twitch has now: it may have been changed there since the last read.
  useEffect(() => {
    if (connected && !signedOut) void bridge.request("schedule.refresh", {}).catch(() => undefined);
  }, [bridge, connected, signedOut]);

  const again = (): void =>
    void read(() =>
      bridge.request("schedule.refresh", {}).then(
        (answer) => (answer.ok ? undefined : toaster.show({ kind: "problem", title: NOT_READ, text: answer.reason })),
        (err: unknown) => toaster.show({ kind: "problem", title: NOT_READ, text: errorWords(err) }),
      ),
    );
  const ready = state?.status === "ready" ? state : null;
  const account = auth?.broadcaster.status === "signed-in" ? (auth.broadcaster.account?.userId ?? null) : null;
  /** `state`: as it was when the form opened, for while nobody is signed in. */
  const [form, setForm] = useState<{ stream: ScheduleStream | null; day: string; state: ScheduleState; account: string | null } | null>(null);
  const openForm = async (stream: ScheduleStream | null, day: string): Promise<void> => {
    if (ready && (await changes.allowed())) setForm({ stream, day, state: ready, account });
  };
  // What is typed outlives the sign-in. It ends only with another channel, whose schedule it isn't about.
  const isOthers = form !== null && account !== null && form.account !== null && account !== form.account;
  useEffect(() => {
    if (isOthers) setForm(null);
  }, [isOthers]);
  const today = ready ? wallTime(Date.now(), ready.zone).date : "";

  return (
    <section className="sch-page" aria-labelledby="schedule-title">
      <PageHeader
        title="Schedule"
        headingId="schedule-title"
        lead={`When you stream, as viewers see it on your Twitch channel.${state ? ` Times are this computer's: ${zoneCity(state.zone)}.` : ""}`}
        actions={
          state &&
          !signedOut && (
            <>
              <Button
                label="Read again"
                icon="refresh"
                variant="ghost"
                size="sm"
                title="Read it from Twitch again"
                busy={reading}
                disabled={!connected}
                onClick={again}
              />
              {ready && <Button label="Add a stream" icon="plus" variant="primary" disabled={!connected} onClick={() => void openForm(null, today)} />}
            </>
          )
        }
      />
      {!state && <p className="muted">{connected ? "Reading your schedule…" : "Waiting for the background service…"}</p>}
      {state?.status === "reading" && <p className="muted">Reading your schedule from Twitch…</p>}
      {signedOut && (
        <EmptyState
          icon="calendar"
          title="Connect Twitch to see your schedule"
          text="Your schedule is kept on your Twitch channel."
          action={
            <a className={buttonClass({ variant: "primary" })} href="#twitch">
              Connect Twitch
            </a>
          }
        />
      )}
      {state?.status === "failed" && (
        <Banner
          tone="bad"
          title={NOT_READ}
          text={state.problem ?? undefined}
          asWritten
          actions={<Button label="Try again" size="sm" busy={reading} disabled={!connected} onClick={again} />}
        />
      )}
      {ready && (
        <>
          <Notices state={ready} auth={auth} changes={changes} connected={connected} />
          <Week state={ready} shows={shows} disabled={!connected} onOpen={(stream, day) => void openForm(stream, day)} />
          <div className="grid g2 sch-cards">
            {ready.any && <NextCard state={ready} changes={changes} disabled={!connected} onChange={(stream) => void openForm(stream, today)} />}
            <HolidayCard state={ready} changes={changes} disabled={!connected} />
          </div>
          <TellViewers state={ready} connection={connection} />
        </>
      )}
      {form && !isOthers && (
        <ScheduleFormDialog
          state={ready ?? form.state}
          blocked={ready ? null : blockedWords(state)}
          stream={form.stream}
          day={form.day}
          auth={auth}
          onClose={() => setForm(null)}
        />
      )}
      {changes.dialogs}
    </section>
  );
}

/** What needs the streamer first: a stream lost while it moved, a read that failed, Twitch's permission. */
function Notices({
  state,
  auth,
  changes,
  connected,
}: {
  state: ScheduleState;
  auth: TwitchAuthState | null;
  changes: ScheduleChanges;
  connected: boolean;
}): ReactElement {
  const bridge = useBridge();
  const signIn = useTwitchSignIn();
  const [asking, ask] = useBusy();
  const { lost, problem } = state;
  const putBack = (back: boolean): void =>
    void changes.run(() => bridge.request("schedule.putBack", { back }), back ? "It is back on your schedule" : null, "The stream is not back yet");
  return (
    <>
      {lost && (
        <div role="alert" className="sch-notice">
          <Banner
            tone="warn"
            title={`${lost.title ? `"${lost.title}"` : "A stream"} is not on your schedule`}
            asWritten
            text={`It was on ${weekdayName(lost.weekday)}s at ${clockWords(lost.time)}. ShowSteward took it off to move it, and it isn't at its new time either.`}
            actions={
              <>
                <Button label="Put it back" size="sm" busy={changes.busy} disabled={!connected} onClick={() => putBack(true)} />
                <Button label="Leave it off" size="sm" variant="ghost" disabled={!connected || changes.busy} onClick={() => putBack(false)} />
              </>
            }
          />
        </div>
      )}
      {problem && (
        <div role="status" className="sch-notice">
          <Banner
            tone="warn"
            title={NOT_READ}
            text={`${problem}${state.readAt === null ? "" : ` This is how it was at ${timeOfDay(state.readAt)}.`}`}
            asWritten
          />
        </div>
      )}
      {!state.canChange && (
        <div className="card col sch-notice">
          <b>Twitch needs to allow this</b>
          <p className="small muted">You can see your schedule. To change it, allow ShowSteward to manage it, with everything else it needs, in one go.</p>
          {auth?.broadcaster.signIn ? (
            <SignInCode state={auth.broadcaster} compact />
          ) : (
            <Button
              className="sch-start"
              label="Allow everything on Twitch"
              variant="primary"
              busy={asking}
              disabled={!connected}
              onClick={() => void ask(() => signIn("broadcaster"))}
            />
          )}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- the week

function Week({
  state,
  shows,
  disabled,
  onOpen,
}: {
  state: ScheduleState;
  shows: ShowsState | null;
  disabled: boolean;
  onOpen: (stream: ScheduleStream | null, day: string) => void;
}): ReactElement {
  const bridge = useBridge();
  const { zone, revision } = state;
  const now = useNow(60_000);
  const today = wallTime(now, zone).date;
  const [ahead, setAhead] = useState(0);
  const monday = addDays(mondayOf(today), ahead * 7);
  const [week, setWeek] = useState<ScheduleWeek | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(() => {
    let live = true;
    setFailed(null);
    bridge.request("schedule.week", { monday }).then(
      (got) => live && setWeek(got),
      (err: unknown) => live && setFailed(errorWords(err)),
    );
    return () => {
      live = false;
    };
  }, [bridge, monday]);
  // Again after each change too.
  useEffect(load, [load, revision]);

  const shown = week?.monday === monday ? week.streams : null;
  const count = shown?.filter((s) => !s.cancelled).length ?? 0;
  const back = useRef<HTMLButtonElement>(null);
  const move = (by: number): void => {
    setAhead((a) => Math.max(0, a + by));
  };
  if (!state.any && shown?.length === 0)
    return (
      <div className="card col sch-notice">
        <b>No streams on your schedule</b>
        <p className="small muted">Add the days you usually stream. Viewers can see them on your channel page.</p>
        <Button className="sch-start" label="Add a stream" icon="plus" variant="primary" disabled={disabled} onClick={() => onOpen(null, today)} />
      </div>
    );
  return (
    <>
      <div className="row sch-bar">
        <Button ref={back} label="The week before" icon="left" iconOnly variant="ghost" size="sm" disabled={ahead === 0} onClick={() => move(-1)} />
        <b aria-live="polite">{weekWords(monday)}</b>
        <Button label="The week after" icon="right" iconOnly variant="ghost" size="sm" onClick={() => move(1)} />
        <Button label="This week" variant="ghost" size="sm" onClick={() => setAhead(0)} />
        <span className="spacer" />
        <span className="small muted" role="status">
          {failed
            ? ""
            : shown === null
              ? "Reading this week…"
              : `${count === 0 ? "No" : count} ${count === 1 ? "stream" : "streams"} ${ahead === 0 ? "this" : "that"} week`}
        </span>
      </div>
      {failed && (
        <div role="alert" className="sch-notice">
          <Banner
            tone="bad"
            title="ShowSteward could not read that week"
            text={failed}
            asWritten
            actions={<Button label="Try again" size="sm" onClick={() => load()} />}
          />
        </div>
      )}
      <div className="sch-week" role="list" aria-label={weekWords(monday)} aria-busy={shown === null && !failed}>
        {[0, 1, 2, 3, 4, 5, 6].map((d) => {
          const date = addDays(monday, d);
          const day = weekdayName(d);
          return (
            <div key={d} className="sch-day" role="listitem" aria-label={`${day} ${shortDate(date)}`}>
              <div className="sch-date" aria-hidden="true" data-today={date === today || undefined}>
                {day.slice(0, 3)} <b>{Number(date.slice(8))}</b>
              </div>
              {shown
                ?.filter((s) => wallTime(s.startsAt, zone).date === date)
                .map((s) => (
                  <Block
                    key={s.id}
                    stream={s}
                    time={startWords(s.startsAt, zone)}
                    isNext={s.id === state.next?.id}
                    thisWeek={ahead === 0}
                    over={isOver(s, now)}
                    show={showNameOf(s, shows?.shows)}
                    disabled={disabled}
                    onOpen={() => onOpen(s, date)}
                  />
                ))}
              <button
                type="button"
                className="sch-add"
                aria-label={`Add a stream on ${day}`}
                title={`Add a stream on ${day}`}
                disabled={disabled}
                onClick={() => onOpen(null, date < today ? addDays(date, 7) : date)}
              >
                <Icon name="plus" size="sm" />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Block({
  stream,
  time,
  isNext,
  thisWeek,
  over,
  show,
  disabled,
  onOpen,
}: {
  stream: ScheduleStream;
  time: string;
  isNext: boolean;
  thisWeek: boolean;
  over: boolean;
  show: string | null;
  disabled: boolean;
  onOpen: () => void;
}): ReactElement {
  const details = blockWords(stream);
  const { cancelled, weekly } = stream;
  return (
    <button
      type="button"
      className={["sch-stream", isNext && "next", cancelled && "off", over && "over"].filter(Boolean).join(" ")}
      // A one-off that is over can't be changed any more.
      disabled={disabled || (over && !weekly)}
      onClick={onOpen}
    >
      <b>{time}</b>
      {stream.title && <span className="sch-title">{stream.title}</span>}
      {details && <span className="sch-what">{details}</span>}
      {/* One row that wraps, so the agenda shows Weekly, the running order and Next side by side (UX-020). */}
      <span className="sch-chips">
        {cancelled ? (
          <Chip tone="warn">{weekly ? `Cancelled ${thisWeek ? "this" : "that"} week` : "Cancelled"}</Chip>
        ) : (
          <Chip>
            <Icon name={weekly ? "repeat" : "calendar"} size="sm" /> {weekly ? "Weekly" : "Once"}
          </Chip>
        )}
        {show && !cancelled && (
          <Chip>
            <Icon name="flag" size="sm" /> <span className="sch-show">{show}</span>
          </Chip>
        )}
        {isNext && <Chip tone="accent">Next</Chip>}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- the cards

function NextCard({
  state,
  changes,
  disabled,
  onChange,
}: {
  state: ScheduleState;
  changes: ScheduleChanges;
  disabled: boolean;
  onChange: (stream: ScheduleStream) => void;
}): ReactElement {
  const now = useNow(60_000);
  const { next, zone } = state;
  return (
    <div className="card col sch-card">
      <div className="row">
        <h2 className="panel-title grow">Next stream</h2>
        {next && <span className="muted small">{untilWords(next.startsAt, now, zone)}</span>}
      </div>
      {next ? (
        <>
          <div>
            <b className="sch-when">{whenWords(next.startsAt, zone)}</b>
            <div className="muted">{detailWords(next)}</div>
          </div>
          <div className="row wrap">
            <Button label="Change" icon="edit" size="sm" disabled={disabled} onClick={() => onChange(next)} />
            {next.canCancel && (
              <Button label="Cancel this one" size="sm" busy={changes.busy} disabled={disabled} onClick={() => void changes.cancel(next, zone)} />
            )}
          </div>
        </>
      ) : (
        <p className="muted">{spell("Nothing is coming up: what is on your schedule is cancelled, done or in your holiday.")}</p>
      )}
    </div>
  );
}

function HolidayCard({ state, changes, disabled }: { state: ScheduleState; changes: ScheduleChanges; disabled: boolean }): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const [days, setDays] = useState(() => holidayDays(wallTime(Date.now(), state.zone).date));
  const { holiday } = state;
  const set = (): void =>
    void changes.run(() => bridge.request("schedule.setHoliday", { on: true, ...days }), "Your holiday is on Twitch", "Your holiday was not set");
  const end = (done: string): void => void changes.run(() => bridge.request("schedule.setHoliday", { on: false }), done, "Your holiday is still on");
  if (holiday) {
    const words = holidayWords(holiday);
    return (
      <div className="card col sch-card">
        <div className="row">
          <Icon name="sun" size="sm" />
          <b className="grow">{words.title}</b>
        </div>
        <p className="small muted">{words.text}</p>
        <Button
          className="sch-start"
          label={holiday.now ? "I'm back" : "Take it off"}
          size="sm"
          busy={changes.busy}
          disabled={disabled}
          onClick={() => end("Your holiday is off on Twitch")}
        />
      </div>
    );
  }
  return (
    <div className="card col sch-card">
      <div className="row">
        <h2 className="panel-title grow">Going away?</h2>
        <Switch label="Holiday" aria-describedby={`${id}-h`} on={false} disabled={disabled || changes.busy || !days.from || !days.until} onChange={set} />
      </div>
      <p className="muted small" id={`${id}-h`}>
        Shows viewers you are on holiday. Your weekly streams stay on the schedule.
      </p>
      <div className="row sch-days">
        <input
          className="input"
          type="date"
          aria-label="First day away"
          value={days.from}
          onChange={(e) => {
            const from = e.currentTarget.value;
            // The last day goes along, so the two are never the wrong way round by accident.
            setDays((d) => ({ from, until: from > d.until ? from : d.until }));
          }}
        />
        <span className="muted">to</span>
        <input
          className="input"
          type="date"
          aria-label="Last day away"
          min={days.from}
          value={days.until}
          onChange={(e) => {
            const until = e.currentTarget.value;
            setDays((d) => ({ ...d, until }));
          }}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- tell your viewers

function TellViewers({ state, connection }: { state: ScheduleState; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const commands = useBuiltinCommands(bridge);
  const command = commands.state.kind === "ready" ? commands.state.list.commands.find((c) => c.id === "schedule") : undefined;
  // Shown at once; the Core's answer follows.
  const [on, setOn] = useState(command?.enabled ?? false);
  useEffect(() => setOn(command?.enabled ?? false), [command?.enabled]);
  const { state: layouts } = useLayouts(connection);
  const contents = useLayoutContents(connection, layouts);
  const there = [...(contents ?? [])].flatMap(([layout, widgets]) =>
    widgets.filter((w) => w.type === NEXT_STREAM_WIDGET).map((w) => ({ layout, id: w.id })),
  )[0];
  const [adding, add] = useBusy();

  const addWidget = async (): Promise<void> => {
    if (!layouts) return;
    const layout = showingNow(layouts) ?? openLayout(layouts, null);
    try {
      const added = await bridge.request("overlayLayout.add", { layout, widget: { type: NEXT_STREAM_WIDGET } });
      toaster.show({ kind: "done", title: `Next stream added to ${layoutName(layouts, layout)}` });
      location.hash = widgetRoute(added.widget.id, layout);
    } catch (err) {
      toaster.show({ kind: "problem", title: "The widget was not added", text: failureText(err, "change") });
    }
  };

  return (
    <section className="sec sch-tell" aria-labelledby={`${id}-tell`}>
      <h2 id={`${id}-tell`}>Tell your viewers</h2>
      <div className="card setting-list">
        <SettingRow
          title="!schedule in chat"
          text={
            command ? <>{`"${replyNow(command.reply, state)}"`}</> : commands.state.kind === "error" ? "It could not be read. Open the page again." : "Reading…"
          }
          control={(names) => (
            <>
              <a className={buttonClass({ variant: "ghost", size: "sm" })} href={builtinRoute("schedule")}>
                Change the words
              </a>
              <Switch
                {...names}
                on={on}
                disabled={!command || connection !== "connected"}
                onChange={(enabled) => {
                  setOn(enabled);
                  void commands.save({ id: "schedule", enabled }).then((problem) => {
                    if (problem === null) return;
                    setOn(!enabled);
                    toaster.show({ kind: "problem", title: "!schedule was not changed", text: problem });
                  });
                }}
              />
            </>
          )}
        />
        <SettingRow
          title="Next stream on your overlay"
          text="A widget for your Ending scene, or anywhere you like"
          control={
            there ? (
              <a className={buttonClass({ size: "sm" })} href={widgetRoute(there.id, there.layout)}>
                Open it
              </a>
            ) : (
              <Button label="Add it" size="sm" busy={adding} disabled={connection !== "connected" || !contents} onClick={() => void add(addWidget)} />
            )
          }
        />
      </div>
    </section>
  );
}
