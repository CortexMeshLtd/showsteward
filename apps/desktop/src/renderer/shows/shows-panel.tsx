/**
 * The running order on the dashboard: its panel before the show (D-41) and during it (D-42), and the
 * row in compact mode. The Running order icon's panel (D-69, dashboard/icons/order-tool.tsx) is the same pieces,
 * small: useShowsPanel, ShowNotes, PartRows, ShowSteps, and BeforeShow while live with no show. The questions (D-43) are show-question.tsx. The Core runs the show; the time is
 * counted here, from the times it gives. The check and its reminders are preshow/, the stream the
 * Twitch schedule says is due is schedule/.
 *
 * Next and Back name the part they were pressed in, and the second click of a double click or a key
 * held down does nothing, so no part is skipped by accident. "End show" is a button of its own, so a second Enter
 * meant for Next doesn't end the show: the keyboard goes to the part instead (useKeptFocus).
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement, type RefObject } from "react";
import type { RunningShow, Show, ShowProblem, ShowsState, TwitchFeature } from "@showsteward/protocol";
import { Button, Icon, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { useAllowOnTwitch } from "../chat/chat-tools.js";
import { MenuButton, type MenuItem } from "../commands/commands-ui.js";
import { useNow } from "../connections/use-now.js";
import { PanelHead, type HeadAction } from "../dashboard/panel-frame.js";
import { PreshowCard } from "../preshow/preshow-card.js";
import { DueLine } from "../schedule/due-line.js";
import { RehearseButton, useLiveForRehearsal } from "../rehearsal/rehearsal-ui.js";
import {
  CHECK_ROUTE,
  doneFold,
  partLook,
  partRoute,
  partsWords,
  runningView,
  shortLength,
  showRoute,
  SHOWS_ROUTE,
  spokenMove,
  spokenPart,
  tickMs,
  type RunningView,
} from "./shows-format.js";
import { useAskShows, type AskShows } from "./use-shows.js";

/** Once for each press: not for the second click of a double click, nor for a key held down. */
const once = (run: () => void): { onClick: (event: MouseEvent) => void; onKeyDown: (event: KeyboardEvent) => void } => ({
  onClick: (event) => {
    if (event.detail <= 1) run();
  },
  onKeyDown: (event) => {
    if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
  },
});

export interface ShowsPanelData {
  /** Null until the Core has said it. */
  state: ShowsState | null;
  running: RunningShow | null;
  /** The show under way's name. */
  runningName: string | undefined;
  /** The one Start show starts. */
  picked: Show | null;
  offline: boolean;
  ask: AskShows;
  studio: (route: string) => void;
  /** "Which show": every show, and where its parts are changed. */
  choices: () => MenuItem[];
}

export function useShowsPanel(connection: ConnectionState | null): ShowsPanelData {
  const bridge = useBridge();
  const state = useTopic("shows.state");
  const ask = useAskShows();
  const studio = (route: string): void => void bridge.windows.open("studio", route);
  const running = state?.running ?? null;
  const picked = state?.shows.find((e) => e.show.id === state.picked)?.show ?? null;
  const choices = (): MenuItem[] =>
    state
      ? [
          ...state.shows.map(({ show }) => ({
            label: show.name,
            icon: "list" as const,
            checked: show.id === state.picked,
            hint: partsWords(show.parts.length),
            onSelect: () => void ask("shows.pick", { id: show.id }, "That show wasn't picked"),
          })),
          {
            label: "Change the parts…",
            icon: "edit" as const,
            hint: "Studio",
            divider: true,
            onSelect: () => studio(picked ? showRoute(picked.id) : SHOWS_ROUTE),
          },
        ]
      : [];
  return {
    state,
    running,
    runningName: running ? state?.shows.find((e) => e.show.id === running.show)?.show.name : undefined,
    picked,
    offline: connection !== "connected",
    ask,
    studio,
    choices,
  };
}

/** The button that opens "Which show", with the picked one's name. */
export function ShowPicker({ data }: { data: ShowsPanelData }): ReactElement {
  const { picked, offline, choices } = data;
  return (
    <MenuButton
      label="Which show"
      trigger={
        <button type="button" className="btn sm ro-pick" disabled={offline} aria-label={`Which show: ${picked?.name ?? "none"}`}>
          <span className="truncate">{picked?.name ?? "Choose a show"}</span>
          <Icon name="down" size="sm" />
        </button>
      }
      items={choices}
    />
  );
}

export function ShowsPanel({ connection }: { connection: ConnectionState | null }): ReactElement {
  const data = useShowsPanel(connection);
  const { state, running, runningName, picked, offline, ask, studio, choices } = data;
  const panel = useRef<HTMLElement>(null);
  useKeptFocus(panel);
  const said = useSpoken(state, true);
  const endNow = (): void => void ask("shows.end", { from: "dashboard" }, "The show didn't end");
  // UX-009: one head row; in a narrow panel End show and Which show move into the More menu under the same names.
  const headActions: HeadAction[] = [];
  if (running && state && !inLastPart(state, running))
    headActions.push({
      key: "end",
      priority: 1,
      render: () => <Button label="End show" variant="ghost" size="sm" disabled={offline} {...once(endNow)} />,
      menu: () => [{ label: "End show", icon: "stop", later: offline ? "Not connected" : undefined, onSelect: endNow }],
    });
  if (!running && state && state.shows.length > 0)
    headActions.push({
      key: "pick",
      priority: 1,
      render: () => <ShowPicker data={data} />,
      menu: () => [
        {
          label: "Which show",
          icon: "list",
          hint: picked?.name ?? "None",
          later: offline ? "Not connected" : undefined,
          submenu: () => choices(),
        },
      ],
    });
  return (
    <section className="panel ro-panel" aria-labelledby="running-order-title" ref={panel} tabIndex={-1}>
      <PanelHead
        titleId="running-order-title"
        title="Running order"
        chips={runningName !== undefined && <span className="muted small truncate ro-show-name">{runningName}</span>}
        actions={headActions}
        extra={[{ label: "Pre-show check settings…", icon: "settings", onSelect: () => studio(CHECK_ROUTE) }]}
        measure={picked?.name ?? ""}
      />
      <p className="sr-only" role="status">
        {said}
      </p>
      {!state ? (
        <div className="panel-body">
          <p className="muted">{offline ? "Your running order shows here once ShowSteward's background service is running." : "Loading…"}</p>
        </div>
      ) : running ? (
        <DuringShow state={state} running={running} offline={offline} ask={ask} studio={studio} />
      ) : state.shows.length === 0 ? (
        <NoShows connection={connection} studio={studio} />
      ) : (
        <BeforeShow state={state} connection={connection} ask={ask} studio={studio} />
      )}
    </section>
  );
}

const inLastPart = (state: ShowsState, running: RunningShow): boolean =>
  state.shows.find((e) => e.show.id === running.show)?.show.parts.at(-1)?.id === running.part;

// ---------------------------------------------------------------- before the show (D-41)

export function NoShows({ connection, studio }: { connection: ConnectionState | null; studio: (route: string) => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const checked = useTopic("preshow.state")?.check ?? null;
  const check = (): void =>
    void bridge.request("preshow.check", {}).then(
      (result) => {
        if (!result.ok) toaster.show({ kind: "problem", title: "The check didn't start", text: result.reason });
      },
      () => toaster.show({ kind: "problem", title: "The check didn't start", text: "ShowSteward's background service did not answer. Try again in a moment." }),
    );
  return (
    <>
      <div className="panel-body col">
        <p className="muted">
          Plan your stream as parts, such as Starting soon, Chat and Gameplay. One button moves to the next, with its scene, music and messages.
        </p>
        <div className="row wrap">
          <Button label="Make a running order" variant="primary" onClick={() => studio(SHOWS_ROUTE)} />
          {checked === null && <Button label="Only check I'm ready" disabled={connection !== "connected"} onClick={check} />}
        </div>
      </div>
      {checked !== null && (
        <div className="ro-only-check">
          <PreshowCard connection={connection} showId={null} />
        </div>
      )}
    </>
  );
}

export function BeforeShow({
  state,
  connection,
  ask,
  studio,
}: {
  state: ShowsState;
  connection: ConnectionState | null;
  ask: AskShows;
  studio: (route: string) => void;
}): ReactElement {
  const check = useTopic("preshow.state")?.check ?? null;
  // D-47: Rehearse isn't there while live.
  const live = useLiveForRehearsal();
  const show = state.shows.find((e) => e.show.id === state.picked)?.show ?? null;
  const checking = state.starting || check?.phase === "running";
  const start = once(() => void ask("shows.start", { from: "dashboard" }, "The show didn't start"));
  return (
    <>
      <DueLine connection={connection} pickedShow={state.picked} />
      <PreshowCard connection={connection} showId={state.picked} />
      {/* The plan is on view until a check has something to say. */}
      {show && check === null && !checking && (
        <ol className="ro-plan" aria-label={`The parts of ${show.name}`}>
          {show.parts.map((part, i) => (
            <li className="ro-l still" key={part.id}>
              <span className="n num" aria-hidden="true">
                {i + 1}
              </span>
              <span className="ro-name">{part.name}</span>
              {part.minutes !== null && <span className="ro-time">{shortLength(part.minutes)}</span>}
            </li>
          ))}
        </ol>
      )}
      {show && show.parts.length === 0 && !checking ? (
        <div className="ro-self">
          <Icon name="info" size="sm" />
          <span className="grow">{show.name} has no parts yet.</span>
          <Button label="Add its parts" size="sm" onClick={() => studio(showRoute(show.id))} />
        </div>
      ) : (
        show &&
        (check?.phase !== "running" || state.starting) && (
          <div className="ro-go top" data-toasts-above="">
            {!live && !checking && <RehearseButton show={show.id} name={show.name} disabled={connection !== "connected"} />}
            <button type="button" className="btn primary next" disabled={connection !== "connected" || checking} {...start}>
              <span>{state.goingLive ? "Going live…" : checking ? "Checking first…" : "Start show"}</span>
              <Icon name="play" size="sm" />
            </button>
          </div>
        )
      )}
    </>
  );
}

// ---------------------------------------------------------------- during the show (D-42)

/** The show under way, drawn again each second while its part has a clock. Null while none is. */
export function useRunningView(state: ShowsState | null, running: RunningShow | null): RunningView | null {
  const [every, setEvery] = useState<number | null>(null);
  const now = useNow(every);
  const view = state && running && runningView(state.shows, running, now);
  const wanted = tickMs(view);
  useEffect(() => setEvery(wanted), [wanted]);
  return view;
}

/** What the show under way is drawn from. */
export interface ShowUnderWay {
  view: RunningView;
  running: RunningShow;
  offline: boolean;
  ask: AskShows;
  studio: (route: string) => void;
}

function DuringShow({ state, running, ...rest }: { state: ShowsState; running: RunningShow } & Omit<ShowUnderWay, "view">): ReactElement | null {
  const view = useRunningView(state, running);
  if (!view) return null;
  const { part, clock } = view;
  const on: ShowUnderWay = { view, running, ...rest };
  return (
    <>
      <div className={clock?.over ? "ro-now over" : "ro-now"} data-part={part.id} tabIndex={-1}>
        <div className="ro-what">
          <span className="small muted">
            {view.where}
            {running.busy && " · starting it now"}
          </span>
          <div className="nm">{part.name}</div>
        </div>
        {clock && (
          <>
            <div className="ro-clock">
              <div className="t num">{clock.text}</div>
              <span className="small muted">{clock.under}</span>
            </div>
            <div className="progress" role="img" aria-label={clock.over ? "Longer than planned" : `${clock.percent}% of this part has gone`}>
              <i style={{ width: `${clock.percent}%` }} />
            </div>
          </>
        )}
      </div>
      <ShowNotes {...on} />
      <div className={view.movesOnTo || running.waitsForPanic || running.problems.length > 0 ? "ro-go top" : "ro-go"} data-toasts-above="">
        <ShowSteps {...on} />
      </div>
      <PartRows {...on} />
    </>
  );
}

/** What there is to know about the part under way: panic, that it is about to move on, and what didn't work. */
export function ShowNotes({ view, running, offline, ask, studio }: ShowUnderWay): ReactElement {
  const toaster = useToaster();
  const { show, part } = view;
  const stay = (): void => {
    const staying = `Staying in ${part.name} until you press Next`;
    void ask("shows.stay", { on: true }, "It still moves on by itself").then((result) => {
      if (result)
        toaster.show({
          kind: "done",
          title: staying,
          action: { label: "Undo", run: () => void ask("shows.stay", { on: false }, "It stays until you press Next") },
        });
    });
  };
  return (
    <>
      {running.waitsForPanic && (
        <div className="ro-self">
          <Icon name="siren" size="sm" />
          <span className="grow">Panic is on. Next and Back wait until you undo it.</span>
        </div>
      )}
      {view.movesOnTo && (
        <div className="ro-self">
          <Icon name="clock" size="sm" />
          <span className="grow">{view.movesOnTo}</span>
          <Button label="Stay here" size="sm" disabled={offline} onClick={stay} />
        </div>
      )}
      <Problems running={running} things={part.things.length} offline={offline} ask={ask} onOpen={() => studio(partRoute(show.id, part.id))} />
    </>
  );
}

/** Back, and Next with the name of the part it goes to. */
export function ShowSteps({ view, running, offline, ask, small = false }: ShowUnderWay & { small?: boolean }): ReactElement {
  const { part, next, previous } = view;
  const waits = offline || running.waitsForPanic;
  return (
    <>
      {previous && (
        <button type="button" className={small ? "btn sm" : "btn back"} aria-label={`Back to ${previous.name}`} disabled={waits} {...back(ask, part.id)}>
          {!small && <Icon name="left" size="sm" />}
          <span>Back</span>
        </button>
      )}
      {small && <span className="spacer" />}
      <button
        key={forwardKey(next)}
        type="button"
        className={small ? "btn primary sm next" : "btn primary next"}
        title={small && next ? `Next: ${next.name}` : undefined}
        disabled={waits}
        {...forward(ask, part.id, next === null)}
      >
        <span className={small ? "truncate" : undefined}>{next ? `Next: ${next.name}` : "End show"}</span>
        {!small && <Icon name={next ? "right" : "stop"} size="sm" />}
      </button>
    </>
  );
}

/** The parts, each with its menu. `small`: every one in its row, the one under way with its time (D-69). */
export function PartRows({ view, running, offline, ask, studio, small = false }: ShowUnderWay & { small?: boolean }): ReactElement {
  const [doneOpen, setDoneOpen] = useState(false);
  const { show, part, clock } = view;
  const fold = small ? null : doneFold(show.parts, running);
  return (
    <ol className={small ? "ro-list ro-small" : "ro-list"} aria-label={`The parts of ${show.name}`}>
      {show.parts.map((p, i) => {
        const look = partLook(p, running);
        const length = p.minutes === null ? null : shortLength(p.minutes);
        const time = look !== "now" ? length : small ? clock && `${clock.text} ${clock.over ? "over" : "left"}` : "now";
        const folded = fold?.ids.includes(p.id) ?? false;
        // UX-047: the parts done before this one are one row, which opens to show them in their places.
        const foldRow =
          fold && fold.ids[0] === p.id ? (
            <li key="done" className="ro-fold">
              <button type="button" className="ro-l was ro-done" aria-expanded={doneOpen} onClick={() => setDoneOpen(!doneOpen)}>
                <span className="n num" aria-hidden="true">
                  <Icon name="check" size="sm" />
                </span>
                <span className="ro-name">{fold.text}</span>
                <Icon name={doneOpen ? "up" : "down"} size="sm" className="ro-time" />
              </button>
            </li>
          ) : null;
        if (folded && !doneOpen) return <Fragment key={p.id}>{foldRow}</Fragment>;
        return (
          <Fragment key={p.id}>
            {foldRow}
            <li>
              <MenuButton
                label={p.name}
                floating
                trigger={
                  <button type="button" className={`ro-l ${look}`} aria-current={look === "now" ? "step" : undefined}>
                    <span className="n num" aria-hidden="true">
                      {look === "was" ? <Icon name="check" size="sm" /> : small ? <Icon name={look === "now" ? "play" : "clock"} size="sm" /> : i + 1}
                    </span>
                    <span className="ro-name">{p.name}</span>
                    {look === "was" && <span className="sr-only">, done</span>}
                    <span className="ro-time">{time}</span>
                  </button>
                }
                items={() => [
                  ...(look === "now"
                    ? []
                    : [
                        {
                          label: `Go to ${p.name} now`,
                          icon: "right" as const,
                          later: offline ? "Not connected" : running.waitsForPanic ? "After panic" : undefined,
                          onSelect: () => void ask("shows.goTo", { from: "dashboard", in: part.id, to: p.id }, `The show didn't go to ${p.name}`),
                        },
                      ]),
                  { label: "Change this part…", icon: "edit" as const, hint: "Studio", onSelect: () => studio(partRoute(show.id, p.id)) },
                ]}
              />
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

const back = (ask: AskShows, part: string) => once(() => void ask("shows.back", { from: "dashboard", in: part }, "The show didn't go back"));
const forward = (ask: AskShows, part: string, last: boolean) =>
  once(() => void ask("shows.next", { from: "dashboard", in: part }, last ? "The show didn't end" : "The show didn't move on"));

/** Next and End show are two buttons to React too: the one pressed goes, and takes the keyboard off what is now in its place. */
const forwardKey = (next: RunningView["next"]): string => (next ? "next" : "end");

/** What didn't work in this part, each with the one thing to do about it. */
function Problems({
  running,
  things,
  offline,
  ask,
  onOpen,
}: {
  running: RunningShow;
  things: number;
  offline: boolean;
  ask: AskShows;
  onOpen: () => void;
}): ReactElement {
  const allow = useAllowOnTwitch();
  /** Asked to allow it: the row then offers Try again, for once Twitch's page is done. */
  const [asked, setAsked] = useState<ReadonlySet<TwitchFeature>>(new Set());
  const { problems } = running;
  const forget = (feature: TwitchFeature): void => setAsked((before) => new Set([...before].filter((f) => f !== feature)));
  const button = (problem: ShowProblem): ReactElement => {
    const feature = problem.fix === "allow" ? problem.feature : null;
    if (feature && !asked.has(feature))
      return (
        <Button
          label="Allow it on Twitch"
          size="sm"
          disabled={offline}
          onClick={() => {
            setAsked((before) => new Set(before).add(feature));
            void allow(feature).then((started) => {
              if (!started) forget(feature);
            });
          }}
        />
      );
    if (problem.fix === "open-part") return <Button label="Open the part" size="sm" onClick={onOpen} />;
    return (
      <Button
        label="Try again"
        size="sm"
        aria-label={`Try again: ${problem.title}`}
        disabled={offline || running.waitsForPanic}
        onClick={() =>
          void ask("shows.retry", { thing: problem.thing }, "It still didn't work").then((result) => {
            // If Twitch still says no, allowing it is what helps.
            if (result && feature) forget(feature);
          })
        }
      />
    );
  };
  return (
    <>
      {problems.map((problem, i) => (
        <div className="ro-self warn" key={problem.thing}>
          <Icon name="alert" size="sm" />
          <span className="grow">
            <b>{problem.title}</b> {problem.why}
            {i === problems.length - 1 && !running.busy && problems.length < things && " The rest of this part was done."}
          </span>
          {button(problem)}
        </div>
      ))}
    </>
  );
}

/**
 * A screen reader hears the part change, what didn't work and that it is about to move on: never the
 * seconds. `stayHere`: the button for that is here.
 */
export function useSpoken(state: ShowsState | null, stayHere: boolean): string {
  const [said, setSaid] = useState("");
  const running = state?.running ?? null;
  const now = useNow((running?.movesAt ?? null) === null ? null : 1_000);
  const view = state && running && runningView(state.shows, running, now);
  const key = running ? `${running.part}:${running.partStartedAt}` : "";
  const problems = running?.problems.map((p) => `${p.title} ${p.why}`).join(" ") ?? "";
  const moves = view?.movesOnTo ? spokenMove(view.movesOnTo, stayHere) : "";
  const before = useRef<{ key: string; problems: string; moves: string } | null>(null);
  useEffect(() => {
    if (!state) return;
    const was = before.current;
    before.current = { key, problems, moves };
    // Nothing is said about how it already was when the window opened.
    if (!was) return;
    const other = key !== was.key;
    const news = [
      other && !problems && (view ? spokenPart(view) : "The show has ended."),
      (other || problems !== was.problems) && problems,
      (other || moves !== was.moves) && moves,
    ].filter(Boolean);
    if (news.length > 0) setSaid(news.join(" "));
    // Gone, so the same words are heard when it comes back.
    else if (was.moves && !moves) setSaid("");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when there is something new to say
  }, [state !== null, key, problems, moves]);
  return said;
}

/**
 * When the button that had focus goes because of what it did, focus goes to the part the show is in, or
 * to the panel: somewhere a second press does nothing, as on another button it would do something else.
 */
export function useKeptFocus(panel: RefObject<HTMLElement | null>): void {
  const last = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const into = (event: FocusEvent): void => void (last.current = event.target as Element);
    const out = (event: FocusEvent): void => {
      const left = event.target as Element;
      // Left by the person, rather than because it is being taken away now.
      queueMicrotask(() => {
        if (left.isConnected && last.current === left) last.current = null;
      });
    };
    el.addEventListener("focusin", into);
    el.addEventListener("focusout", out);
    return () => {
      el.removeEventListener("focusin", into);
      el.removeEventListener("focusout", out);
    };
  }, [panel]);
  useLayoutEffect(() => {
    const gone = last.current;
    if (!gone || gone.isConnected) return;
    last.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    (panel.current?.querySelector<HTMLElement>(".ro-now") ?? panel.current)?.focus();
  });
}

// ---------------------------------------------------------------- compact mode (D-42)

/** One row: the part, its time, Back and Next. Not there while no show runs. */
export function ShowsCompactRow({ connection }: { connection: ConnectionState | null }): ReactElement | null {
  const state = useTopic("shows.state");
  const said = useSpoken(state, false);
  if (!state) return null;
  return (
    <>
      <p className="sr-only" role="status">
        {said}
      </p>
      {state.running && <CompactRow state={state} running={state.running} offline={connection !== "connected"} />}
    </>
  );
}

function CompactRow({ state, running, offline }: { state: ShowsState; running: RunningShow; offline: boolean }): ReactElement | null {
  const ask = useAskShows();
  const row = useRef<HTMLElement>(null);
  useKeptFocus(row);
  const view = useRunningView(state, running);
  if (!view) return null;
  const { part, next, previous, clock } = view;
  const problem = running.problems[0];
  const waits = offline || running.waitsForPanic;
  return (
    <section className="panel ro-compact" id="compact-show" aria-label="Running order" ref={row} tabIndex={-1}>
      <span title={problem ? `${problem.title} ${problem.why}` : undefined} className={problem ? "ro-warn" : undefined}>
        <Icon name={problem ? "alert" : "list"} size="sm" />
      </span>
      <b className="truncate" title={part.name}>
        {part.name}
      </b>
      {clock && (
        <span className={clock.over ? "num ro-warn" : "num"} title={clock.under}>
          {clock.text}
        </span>
      )}
      <span className="spacer" />
      {previous && (
        <button
          type="button"
          className="btn ghost icon sm"
          aria-label={`Back to ${previous.name}`}
          title={`Back to ${previous.name}`}
          disabled={waits}
          {...back(ask, part.id)}
        >
          <Icon name="left" size="sm" />
        </button>
      )}
      <button
        key={forwardKey(next)}
        type="button"
        className="btn primary sm next"
        disabled={waits}
        title={next ? `Next: ${next.name}` : undefined}
        {...forward(ask, part.id, !next)}
      >
        <span className="truncate">{next ? `Next: ${next.name}` : "End show"}</span>
      </button>
    </section>
  );
}
