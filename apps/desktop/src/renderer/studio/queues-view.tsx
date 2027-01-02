/**
 * S-18 Taking turns, the second tab of Alerts (decision 99; the page Queues until then): which lanes take turns and which can
 * overlap, the timing between alerts, what happens when the queue gets long, and what happens when you go offline. Every
 * control saves at once (`queues.saveSettings`, only the field changed); "Reset to recommended" is
 * `queues.resetSettings`. "Right now" follows the Core's `queues.state` topic.
 *
 * The settings also follow the `settings.changed` topic for the "scheduler" area, so a change made
 * elsewhere (the dashboard's queue controls, a profile import) shows here at once.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import {
  CLOSED_DONATIONS,
  HELD_RELEASES,
  parseQueueSettings,
  QUEUE_LANE_LABELS,
  WHEN_WAITED_TOO_LONG,
  type LaneMode,
  type QueueSettings,
  type QueueSettingsPatch,
  type QueueState,
} from "@showsteward/protocol";
import { Button, Icon, PageColumns, PageHeader, Segmented, SettingRow, sliderFill, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { AlertsTabs } from "../alerts/alerts-tabs.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useMusicLive } from "../music/live.js";
import { DUCK_TITLE, duckLine } from "../music/setup/settings-format.js";
import { MUSIC_ROUTES } from "../music/setup/setup-ui.js";
import {
  CHAT_LANE_NOTE,
  CLOSED_DONATION_LABELS,
  GAP_MAX_MS,
  HELD_RELEASE_LABELS,
  GAP_STEP_MS,
  gapSpoken,
  gapText,
  LANE_ROWS,
  laneNow,
  laneNowSpoken,
  playingTogether,
  queueSwitches,
  type LaneNow,
  MODE_OPTIONS,
  OFFLINE_CHOICES,
  SOUNDS_TOGETHER_CHOICES,
  WAITED_TOO_LONG_LABELS,
  waitChoices,
  waitingMoreText,
  waitingThatFit,
} from "./queues-format.js";
import { keptUnsaved } from "../shell/why-not.js";

/** The settings with the fields of `patch` changed, as the Core merges them. */
function merged(settings: QueueSettings, patch: QueueSettingsPatch): QueueSettings {
  const { modes, ...rest } = patch;
  const defined = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as Partial<QueueSettings>;
  const modesDefined = Object.fromEntries(Object.entries(modes ?? {}).filter(([, v]) => v !== undefined)) as Partial<QueueSettings["modes"]>;
  return { ...settings, ...defined, modes: { ...settings.modes, ...modesDefined } };
}

/** How long the gap slider waits after the last move before it saves. */
const GAP_SAVE_DELAY_MS = 350;

export function TakingTurns({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [settings, setSettings] = useState<QueueSettings | null>(null);
  const [state, setState] = useState<QueueState | null>(null);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  // The gap while the slider moves; saved a moment after it stops.
  const [gap, setGap] = useState<number | null>(null);
  const gapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<QueueSettings | null>(null);
  latest.current = settings;
  const offline = connection !== "connected";
  const music = useMusicLive("music.settings", connection);

  useEffect(() => {
    if (connection !== "connected") return;
    let live = true;
    void bridge.request("queues.getSettings", {}).then(
      (value) => {
        if (!live) return;
        setSettings(value);
        setLoadProblem(null);
      },
      (err: unknown) => live && setLoadProblem(failureText(err, "change")),
    );
    void bridge.request("queues.getState", {}).then(
      (value) => live && setState(value),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, connection]);

  useEffect(() => {
    const stops = [
      bridge.subscribe("queues.state", setState),
      bridge.subscribe("settings.changed", ({ area, value }) => {
        if (area !== "scheduler") return;
        try {
          setSettings(parseQueueSettings(value));
        } catch {
          // Not readable: the page keeps what it has; the next save answers with the saved settings.
        }
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [bridge]);

  const save = async (patch: QueueSettingsPatch): Promise<void> => {
    const before = latest.current;
    if (!before) return;
    setSettings(merged(before, patch));
    try {
      setSettings(await bridge.request("queues.saveSettings", { settings: patch }));
    } catch (err) {
      if (!keptUnsaved(err)) setSettings(before);
      toaster.show({ kind: "problem", title: "Not saved", text: failureText(err, "save") });
    }
  };

  // The gap waiting to be saved; saved straight away if the page closes first.
  const pendingGap = useRef<number | null>(null);
  const cancelGap = (): void => {
    if (gapTimer.current !== null) clearTimeout(gapTimer.current);
    gapTimer.current = null;
    pendingGap.current = null;
  };
  useEffect(
    () => () => {
      const ms = pendingGap.current;
      if (gapTimer.current !== null) clearTimeout(gapTimer.current);
      if (ms !== null) void bridge.request("queues.saveSettings", { settings: { alertGapMs: ms } }).catch(() => undefined);
    },
    [bridge],
  );

  const moveGap = (ms: number): void => {
    cancelGap();
    setGap(ms);
    pendingGap.current = ms;
    gapTimer.current = setTimeout(() => {
      gapTimer.current = null;
      pendingGap.current = null;
      void save({ alertGapMs: ms }).finally(() => setGap(null));
    }, GAP_SAVE_DELAY_MS);
  };

  const reset = async (): Promise<void> => {
    cancelGap();
    setGap(null);
    try {
      setSettings(await bridge.request("queues.resetSettings", {}));
      toaster.show({ kind: "done", title: "Taking turns is reset", text: "Every setting on this tab is back to the recommended one." });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not reset", text: failureText(err, "change") });
    }
  };

  const disabled = offline || settings === null;
  const s = settings;
  const gapShown = gap ?? s?.alertGapMs ?? 0;

  const modeControl = (lane: "alerts" | "effects" | "sounds"): ReactElement => (
    <Segmented
      label={`How ${QUEUE_LANE_LABELS[lane]} runs`}
      className="qs-mode"
      value={s ? MODE_OPTIONS.findIndex((o) => o.mode === s.modes[lane]) : -1}
      options={MODE_OPTIONS.map((o) => ({ label: o.label, disabled }))}
      onChange={(i) => {
        const mode: LaneMode | undefined = MODE_OPTIONS[i]?.mode;
        if (mode && s && mode !== s.modes[lane]) void save({ modes: { [lane]: mode } });
      }}
    />
  );

  /** The switches of one part of the page. */
  const switches = (part: "timing" | "long"): ReactElement[] =>
    queueSwitches(part).map(({ key, title, text }) => (
      <SettingRow
        key={key}
        toggles
        title={title}
        text={text}
        control={(names) => <Switch {...names} on={s?.[key] ?? false} disabled={disabled} onChange={(on) => void save({ [key]: on })} />}
      />
    ));
  /** A row whose control is a list. */
  const listRow = (
    title: string,
    text: string,
    list: (names: { "aria-labelledby": string; "aria-describedby": string | undefined }) => ReactElement,
  ): ReactElement => <SettingRow title={title} text={text} control={list} />;

  return (
    <section className="alerts-page" aria-labelledby="alerts-title">
      <PageHeader
        title="Alerts"
        headingId="alerts-title"
        lead="When several things happen at once, they wait in a lane. Commands, animations, sounds and chat messages take turns here too, not only alerts."
        actions={<Button label="Reset to recommended" variant="ghost" size="sm" disabled={disabled} onClick={() => void reset()} />}
      />
      <AlertsTabs tab="turns">
        {loadProblem && (
          <p className="error qs-problem" role="alert">
            <Icon name="alert" size="sm" /> How things take turns could not be read. {loadProblem}
          </p>
        )}
        <PageColumns>
          <section className="sec" aria-labelledby={`${ids}-lanes`}>
            <h2 id={`${ids}-lanes`}>Who waits for whom</h2>
            <div className="panel qs-lanes" role="table" aria-label="Lanes">
              <div className="lane lane-head" role="row">
                <span className="small dim" role="columnheader">
                  Lane
                </span>
                <span className="small dim" role="columnheader">
                  Right now
                </span>
                <span className="small dim" role="columnheader">
                  How it runs
                </span>
              </div>
              {LANE_ROWS.map((row) => {
                const now = laneNow(
                  state?.lanes.find((l) => l.id === row.id),
                  !offline,
                );
                const together = row.id !== "chat" && s?.modes[row.id] === "together";
                return (
                  <div className="lane" role="row" key={row.id} data-lane={row.id}>
                    <div role="rowheader">
                      <b>
                        <Icon name={row.icon} size="sm" /> {QUEUE_LANE_LABELS[row.id]}
                      </b>
                      <div className="small muted">{row.what}</div>
                    </div>
                    <div role="cell" className="qs-now-cell">
                      <span className="sr-only">{laneNowSpoken(now, together)}</span>
                      <LaneChips now={now} together={together} />
                    </div>
                    <div role="cell">{row.id === "chat" ? <div className="small muted">{CHAT_LANE_NOTE}</div> : modeControl(row.id)}</div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="sec" aria-labelledby={`${ids}-timing`}>
            <h2 id={`${ids}-timing`}>Timing</h2>
            <div className="card setting-list">
              <SettingRow
                title="Gap between alerts"
                text="A breath so two alerts don't run into each other."
                control={(names) => (
                  <div className="row qs-gap">
                    <input
                      {...names}
                      className="slider"
                      type="range"
                      min={0}
                      max={GAP_MAX_MS}
                      step={GAP_STEP_MS}
                      value={gapShown}
                      style={sliderFill(gapShown, 0, GAP_MAX_MS)}
                      aria-valuetext={gapSpoken(gapShown)}
                      disabled={disabled}
                      onChange={(event) => moveGap(Number(event.currentTarget.value))}
                    />
                    <span className="num small" aria-hidden="true">
                      {gapText(gapShown)}
                    </span>
                  </div>
                )}
              />
              {listRow("Sounds playing together", "More than this and the extra ones wait.", (names) => (
                <select
                  {...names}
                  className="select qs-sel-s"
                  value={s?.soundsTogether ?? ""}
                  disabled={disabled}
                  onChange={(event) => void save({ soundsTogether: Number(event.currentTarget.value) })}
                >
                  {SOUNDS_TOGETHER_CHOICES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              ))}
              {switches("timing")}
              {/* Set on Music settings and nowhere else (decision record 50); this says how it is now. */}
              <div id="qs-duck">
                <SettingRow
                  title={DUCK_TITLE}
                  text={duckLine(music.value)}
                  control={
                    <a className="btn ghost sm" href={MUSIC_ROUTES.settings}>
                      Music settings
                    </a>
                  }
                />
              </div>
            </div>
          </section>

          <section className="sec" aria-labelledby={`${ids}-long`}>
            <h2 id={`${ids}-long`}>When the queue gets long</h2>
            <div className="card setting-list">
              {listRow("Longest an alert may wait", "After a raid or gift storm, old alerts stop making sense.", (names) => (
                <select
                  {...names}
                  className="select qs-sel-m"
                  value={s?.alertMaxWaitMs ?? ""}
                  disabled={disabled}
                  onChange={(event) => void save({ alertMaxWaitMs: Number(event.currentTarget.value) })}
                >
                  {waitChoices(s?.alertMaxWaitMs ?? 5 * 60_000).map((c) => (
                    <option key={c.ms} value={c.ms}>
                      {c.label}
                    </option>
                  ))}
                </select>
              ))}
              {listRow("If one waits too long", "Skipped alerts still appear in Activity, where you can replay them.", (names) => (
                <select
                  {...names}
                  className="select qs-sel-l"
                  value={s?.whenWaitedTooLong ?? ""}
                  disabled={disabled}
                  onChange={(event) => void save({ whenWaitedTooLong: event.currentTarget.value as (typeof WHEN_WAITED_TOO_LONG)[number] })}
                >
                  {WHEN_WAITED_TOO_LONG.map((v) => (
                    <option key={v} value={v}>
                      {WAITED_TOO_LONG_LABELS[v]}
                    </option>
                  ))}
                </select>
              ))}
              {switches("long")}
              {listRow("Letting held alerts play", "The main button when you have held alerts. Either way, both are offered.", (names) => (
                <select
                  {...names}
                  className="select qs-sel-xl"
                  value={s?.heldRelease ?? ""}
                  disabled={disabled}
                  onChange={(event) => void save({ heldRelease: event.currentTarget.value as (typeof HELD_RELEASES)[number] })}
                >
                  {HELD_RELEASES.map((v) => (
                    <option key={v} value={v}>
                      {HELD_RELEASE_LABELS[v]}
                    </option>
                  ))}
                </select>
              ))}
            </div>
          </section>

          <section className="sec" aria-labelledby={`${ids}-offline`}>
            <h2 id={`${ids}-offline`}>When you go offline</h2>
            <div className="card setting-list qs-offline">
              <div className="col qs-radios" role="radiogroup" aria-labelledby={`${ids}-offline`}>
                {OFFLINE_CHOICES.map((c) => (
                  <label className="check" key={c.value}>
                    <input
                      className="radio"
                      type="radio"
                      name={`${ids}-offline`}
                      value={c.value}
                      checked={s?.whenOffline === c.value}
                      disabled={disabled}
                      onChange={() => void save({ whenOffline: c.value })}
                    />
                    <span>
                      <b>{c.title}</b> <span className="muted">· {c.text}</span>
                    </span>
                  </label>
                ))}
              </div>
              {listRow(
                "Donations that arrive while ShowSteward is closed",
                "The relay keeps Ko-fi donations, Throne gifts and Buy Me a Coffee payments for up to 72 hours. Choose what happens when you open the app again.",
                (names) => (
                  <select
                    {...names}
                    className="select qs-sel-xl"
                    value={s?.closedDonations ?? ""}
                    disabled={disabled}
                    onChange={(event) => void save({ closedDonations: event.currentTarget.value as (typeof CLOSED_DONATIONS)[number] })}
                  >
                    {CLOSED_DONATIONS.map((v) => (
                      <option key={v} value={v}>
                        {CLOSED_DONATION_LABELS[v]}
                      </option>
                    ))}
                  </select>
                ),
              )}
            </div>
          </section>
        </PageColumns>
      </AlertsTabs>
    </section>
  );
}

/** The gap between two chips on a lane's line, as app.css draws it (.qs-lanes .q). */
const CHIP_GAP_PX = 6;

/**
 * A lane's "Right now" on one line (UX-061): the status, what plays (side by side, "playing
 * together" when the lane runs them together), then as many waiting as fit, and "+N waiting" for
 * the rest. The chips are measured in a hidden copy, so the count follows the room at every size.
 */
function LaneChips({ now, together }: { now: LaneNow; together: boolean }): ReactElement {
  const line = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(now.waiting.length);
  const [room, setRoom] = useState(0);
  const side = playingTogether(now, together);
  const sep = now.playing.length > 0 && now.waiting.length > 0;
  // Measured again when the words change, not only when their number does.
  const words = JSON.stringify([now.status, now.playing, now.waiting, side]);

  useEffect(() => {
    const el = line.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setRoom(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Reads the hidden copy's widths before the line is painted; `words` and `room` are what change them.
  useLayoutEffect(() => {
    const box = line.current;
    const copy = ruler.current;
    if (!box || !copy) return;
    const widths = (kind: string): number[] => [...copy.querySelectorAll(`[data-chip=${kind}]`)].map((el) => el.getBoundingClientRect().width);
    setFit(
      waitingThatFit({
        room: box.clientWidth,
        gap: CHIP_GAP_PX,
        fixed: widths("fixed"),
        waiting: widths("waiting"),
        more: widths("more")[0] ?? 0,
      }),
    );
  }, [words, room]);

  const hidden = now.waiting.length - fit;
  const chips = (measure: boolean): ReactElement[] => {
    const tag = (kind: string): { "data-chip"?: string } => (measure ? { "data-chip": kind } : {});
    const out: ReactElement[] = [];
    if (now.status)
      out.push(
        <span key="status" className="qs-status" {...tag("fixed")}>
          {now.status}
        </span>,
      );
    now.playing.forEach((label, i) =>
      out.push(
        <span key={`p${String(i)}`} className="now" title={label} {...tag("fixed")}>
          {label}
        </span>,
      ),
    );
    if (side)
      out.push(
        <small key="together" className="qs-tog" {...tag("fixed")}>
          playing together
        </small>,
      );
    if (sep && (measure || fit > 0))
      out.push(
        <b key="sep" className="qs-sep" {...tag("fixed")}>
          <Icon name="right" size="sm" />
        </b>,
      );
    now.waiting.slice(0, measure ? undefined : fit).forEach((label, i) =>
      out.push(
        <span key={`w${String(i)}`} title={label} {...tag("waiting")}>
          {label}
        </span>,
      ),
    );
    if (measure ? now.waiting.length > 0 : hidden > 0)
      out.push(
        <span key="more" className="qs-more" {...tag("more")}>
          {waitingMoreText(measure ? now.waiting.length : hidden)}
        </span>,
      );
    return out;
  };

  return (
    <>
      <div className="q" aria-hidden="true" ref={line}>
        {chips(false)}
        {!now.status && now.playing.length === 0 && now.waiting.length === 0 && (
          <em className="small dim qs-empty">{now.known ? "Nothing waiting" : "Not known"}</em>
        )}
      </div>
      <div className="qs-ruler" aria-hidden="true" ref={ruler}>
        {chips(true)}
      </div>
    </>
  );
}
