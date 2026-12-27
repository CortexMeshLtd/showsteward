/**
 * The alert queue controls (mock-ups D-20 and D-28) and alert sounds (decision record 33), at the top of the dashboard's Activity panel.
 *
 * The first row is D-20's: what is playing and how many wait, then Pause, Skip, Clear and a menu
 * with Hold. The second: "Mute alert sounds" and the Alert sounds and Effect sounds volumes. Under
 * them, only when there is something: while alerts are held, D-28's strip with "Catch up in one" and
 * "Play them one by one" and each held alert marked "Held"; alerts waiting for your approval with
 * Accept and Reject; and the last few alerts with Replay, those counted in a catch-up marked "In the
 * catch-up" (decision record 36).
 *
 * Sounds (D-54, decision record 66) wait their turn here with follows and subs: the row names a sound while it
 * plays, counts it among those waiting, and the count opens "Waiting, in turn", with Take out on a waiting sound
 * (`queues.skip` with its job; the Core refunds what was paid). The wording is in sound-queue-format.ts.
 *
 * The parts are shared with the dashboard's Activity panel (D-19, activity-panel.tsx), not copied:
 * `useAlertQueue` follows `queues.state` and `alertAudio.state` and acts through `queues.*` and
 * `alertAudio.set`; `AlertQueueStrip` draws the two rows, D-28's held strip and the approvals. The
 * Activity panel lists held and recent alerts in its own feed.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { AlertAudio, HeldRelease, QueueSettings, QueueState } from "@showsteward/protocol";
import { Button, Icon, Popover, Slider, useToaster, type MenuItem } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { useFitSteps } from "../dashboard/panel-frame.js";
import { MenuButton } from "../commands/commands-ui.js";
import { alertQueueLook, alertsLane, clearedText, releasedText, type AlertQueueLook } from "./alert-queue-format.js";
import { droppedSoundsText, queuedSplit, replayedText, skippedText, takenOutText, type WaitingRow } from "./sound-queue-format.js";

/** A slider sends its value this long after it stops moving (and at once when let go). */
const VOLUME_SEND_MS = 150;

const errorText = (err: unknown): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : "The background service did not answer. Try again.";
};

type VolumeKey = "alertVolume" | "effectVolume";

/** Everything the alert queue controls need: the queue and sounds as the Core has them, and the actions. */
export interface AlertQueueModel {
  connected: boolean;
  queue: QueueState | null;
  audio: AlertAudio | null;
  look: AlertQueueLook;
  busy: ReadonlySet<string>;
  busyWhile: <T>(key: string, title: string, send: () => Promise<T>) => Promise<T | undefined>;
  /** "summary": Catch up in one; "play": Play them one by one (D-28). */
  release: (mode: "summary" | "play") => Promise<void>;
  decide: (kind: "approve" | "reject", jobId: string, label: string) => Promise<void>;
  /** Replay on a recent alert or effect. */
  replay: (jobId: string, label: string) => Promise<void>;
  /** The volume slider for one of the two sounds; `short`: its name as an icon (UX-009, a narrow strip). */
  volume: (key: VolumeKey, label: string, short?: boolean) => ReactElement;
  toggleMute: () => Promise<void>;
}

/** `connection`: nothing can be pressed, and nothing is shown as playing, while the background service is gone. */
export function useAlertQueue(connection: ConnectionState | null): AlertQueueModel {
  const bridge = useBridge();
  const toaster = useToaster();
  const connected = connection === "connected";
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [audio, setAudio] = useState<AlertAudio | null>(null);
  // S-18 "Letting held alerts play": which button is the main one.
  const [heldRelease, setHeldRelease] = useState<HeldRelease>("catch-up");
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  // A volume being dragged shows its own value until the Core has the last one.
  const [drafts, setDrafts] = useState<Partial<Record<VolumeKey, number>>>({});
  const timers = useRef<Partial<Record<VolumeKey, ReturnType<typeof setTimeout>>>>({});
  const pending = useRef<Partial<Record<VolumeKey, number>>>({});

  useEffect(() => {
    const stops = [
      bridge.subscribe("queues.state", setQueue),
      bridge.subscribe("alertAudio.state", setAudio),
      bridge.subscribe("settings.changed", ({ area, value }) => {
        if (area === "scheduler") setHeldRelease((value as QueueSettings).heldRelease);
      }),
    ];
    void bridge.request("queues.getSettings", {}).then(
      (settings) => setHeldRelease(settings.heldRelease),
      () => undefined,
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, [bridge]);

  async function busyWhile<T>(key: string, title: string, send: () => Promise<T>): Promise<T | undefined> {
    setBusy((keys) => new Set(keys).add(key));
    try {
      return await send();
    } catch (err) {
      toaster.show({ kind: "problem", title, text: errorText(err) });
      return undefined;
    } finally {
      setBusy((keys) => {
        const next = new Set(keys);
        next.delete(key);
        return next;
      });
    }
  }

  // ---------- volumes ----------
  function sendVolume(key: VolumeKey): void {
    clearTimeout(timers.current[key]);
    delete timers.current[key];
    const value = pending.current[key];
    if (value === undefined) return;
    delete pending.current[key];
    bridge.request("alertAudio.set", { [key]: value }).then(
      (state) => {
        setAudio(state);
        if (pending.current[key] === undefined)
          setDrafts((d) => {
            const next = { ...d };
            delete next[key];
            return next;
          });
      },
      (err: unknown) => {
        setDrafts((d) => {
          const next = { ...d };
          delete next[key];
          return next;
        });
        toaster.show({ kind: "problem", title: "ShowSteward could not change the volume", text: errorText(err) });
      },
    );
  }
  function moveVolume(key: VolumeKey, value: number): void {
    setDrafts((d) => ({ ...d, [key]: value }));
    pending.current[key] = value;
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => sendVolume(key), VOLUME_SEND_MS);
  }
  // Anything still waiting goes when the panel closes.
  const flush = useRef(sendVolume);
  flush.current = sendVolume;
  useEffect(
    () => () => {
      for (const key of ["alertVolume", "effectVolume"] as const) if (pending.current[key] !== undefined) flush.current(key);
    },
    [],
  );

  const look = alertQueueLook(queue, connected, heldRelease);

  const volume = (key: VolumeKey, label: string, short = false): ReactElement => {
    const value = drafts[key] ?? audio?.[key] ?? 100;
    return (
      <label className="alert-volume">
        {short ? (
          <span className="muted alert-volume-name" title={label}>
            <Icon name={key === "alertVolume" ? "bell" : "zap"} size="sm" />
          </span>
        ) : (
          <span className="muted alert-volume-name">{label}</span>
        )}
        <Slider
          min={0}
          max={100}
          step={1}
          value={value}
          disabled={!audio || !connected}
          aria-label={`${label} volume`}
          aria-valuetext={`${value}%`}
          onChange={(event) => moveVolume(key, Number(event.currentTarget.value))}
          onPointerUp={() => sendVolume(key)}
          onKeyUp={() => sendVolume(key)}
        />
        <span className="num" aria-hidden="true">
          {value}
        </span>
      </label>
    );
  };

  async function toggleMute(): Promise<void> {
    await busyWhile("mute", "ShowSteward could not change alert sounds", async () => {
      setAudio(await bridge.request("alertAudio.set", { muted: !(audio?.muted ?? false) }));
    });
  }

  async function replay(jobId: string, label: string): Promise<void> {
    // A sound goes back in the queue (D-54): worded from the queue as it was when Replay was pressed.
    const done = replayedText(queue, jobId, label);
    await busyWhile(`replay:${jobId}`, "ShowSteward could not replay the alert", async () => {
      const result = await bridge.request("queues.replay", { jobId });
      if (result.ok) toaster.show({ kind: "done", title: done });
      else toaster.show({ kind: "problem", title: "ShowSteward could not replay the alert", text: result.reason });
    });
  }

  return { connected, queue, audio, look, busy, busyWhile, release, decide, replay, volume, toggleMute };

  /** "summary": Catch up in one; "play": Play them one by one (D-28). */
  async function release(mode: "summary" | "play"): Promise<void> {
    await busyWhile("release", "ShowSteward could not let the held alerts play", async () => {
      const result = await bridge.request("queues.release", { lane: "alerts", mode });
      // D-54: a catch-up drops the held sounds (the Core refunds them).
      const note = result.note ?? droppedSoundsText(result);
      toaster.show({ kind: "done", title: releasedText(result), ...(note ? { text: note } : {}) });
    });
  }

  async function decide(kind: "approve" | "reject", jobId: string, label: string): Promise<void> {
    await busyWhile(`${kind}:${jobId}`, kind === "approve" ? "ShowSteward could not accept the alert" : "ShowSteward could not reject the alert", async () => {
      const result = await bridge.request(kind === "approve" ? "queues.approve" : "queues.reject", { jobId });
      toaster.show(
        result.ok
          ? { kind: "done", title: kind === "approve" ? `${label} will play` : `${label} will not play` }
          : { kind: "problem", title: "That alert is no longer waiting" },
      );
    });
  }
}

/**
 * The strip's ways of getting narrower (UX-009), in order: the playing chip is cut shorter, the small "Alerts" label
 * goes, then Clear, Pause and Skip move into More, named as they were. Only then are the chips cut to fit.
 */
const STRIP_STEPS = 5;
const MOVES = { clear: 3, pause: 4, skip: 5 } as const;

/**
 * D-20's two rows (what plays and waits, Pause, Skip, Clear, the ⋯ menu with Hold; Mute alert
 * sounds and the two volumes), D-28's held strip, and the alerts waiting for your approval.
 * `title`: the first row's own heading (the Status panel's "Alerts"); without it the row starts
 * with the mock-up's small "Alerts" label, as in the Activity panel.
 *
 * UX-009: each row is one row at every width down to a 340 px panel. The first gives way as STRIP_STEPS says; the
 * second shortens the volumes' names to their icons.
 */
export function AlertQueueStrip({ model, title, children }: { model: AlertQueueModel; title?: ReactNode; children?: ReactNode }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { look, audio, busy, busyWhile, release, decide } = model;
  const strip = look.heldStrip;
  const lane = { lane: "alerts" as const };
  const row = useRef<HTMLDivElement>(null);
  const sounds = useRef<HTMLDivElement>(null);
  const step = useFitSteps(row, STRIP_STEPS, [look.playing, look.waitingLabel, look.paused, look.held, look.known, look.canSkip, look.canClear].join("|"));
  const shortSounds = useFitSteps(sounds, 1, "") > 0;
  const moved = (what: keyof typeof MOVES): boolean => step >= MOVES[what];
  // Lesson 168: a control that moves into More while it has the focus hands the focus to More.
  const moreButton = useRef<HTMLButtonElement>(null);
  const focused = useRef<keyof typeof MOVES | null>(null);
  useLayoutEffect(() => {
    const key = focused.current;
    if (key && step >= MOVES[key] && (document.activeElement === null || document.activeElement === document.body)) moreButton.current?.focus();
  }, [step]);
  const tracks = (key: keyof typeof MOVES) => ({ onFocus: () => (focused.current = key) });
  // The same for "Waiting, in turn": when the last waiting one plays, its count goes, open or not.
  const inWaiting = useRef(false);
  useLayoutEffect(() => {
    if (look.waitingLabel === null && inWaiting.current && (document.activeElement === null || document.activeElement === document.body)) {
      inWaiting.current = false;
      moreButton.current?.focus();
    }
  }, [look.waitingLabel]);

  const pause = (): void =>
    void busyWhile("pause", look.paused ? "ShowSteward could not resume alerts" : "ShowSteward could not pause alerts", () =>
      bridge.request(look.paused ? "queues.resume" : "queues.pause", lane),
    );
  const skip = (): void => {
    // What was playing and waiting when it was pressed, for the toast's words (D-54: "Skipped #airhorn").
    const playing = alertsLane(model.queue)?.running ?? [];
    void busyWhile("skip", "ShowSteward could not skip the alert", async () => {
      const result = await bridge.request("queues.skip", lane);
      toaster.show({ kind: "done", title: skippedText(result.skipped, playing) });
    });
  };
  const clear = (): void => {
    const before = queuedSplit(alertsLane(model.queue));
    void busyWhile("clear", "ShowSteward could not clear the waiting alerts", async () => {
      const result = await bridge.request("queues.clear", lane);
      toaster.show({ kind: "done", title: clearedText(result.cleared, before, result.kept) });
    });
  };
  /** D-54: one waiting sound out of the queue, by its job; the Core refunds what was paid for it. */
  const takeOut = (row: WaitingRow): void => {
    const what = row.takeOut;
    if (!what) return;
    void busyWhile(`takeout:${row.jobId}`, `ShowSteward could not take ${what.sound} out`, async () => {
      const result = await bridge.request("queues.skip", { lane: "alerts", jobId: row.jobId });
      const said = takenOutText(what, result.skipped);
      toaster.show({ kind: said.done ? "done" : "problem", title: said.title });
    });
  };

  // What moved into More, in the strip's order, named as on the strip.
  const movedItems: MenuItem[] = [
    ...(moved("pause")
      ? [
          {
            label: "Pause alerts",
            icon: "pause" as const,
            toggle: true,
            checked: look.paused,
            ...(look.known ? {} : { later: "Not connected" }),
            onSelect: pause,
          },
        ]
      : []),
    ...(moved("skip") ? [{ label: "Skip this alert", icon: "skip" as const, ...(look.canSkip ? {} : { later: "Nothing playing" }), onSelect: skip }] : []),
    ...(moved("clear") ? [{ label: "Clear waiting alerts", icon: "x" as const, ...(look.canClear ? {} : { later: "Nothing waiting" }), onSelect: clear }] : []),
  ];
  // Held by the panic button, or no queue yet: only what moved there (Hold and letting held alerts play wait).
  const ownItems = (): MenuItem[] =>
    !look.known || look.heldByPanic
      ? []
      : strip
        ? [
            ...(strip.canCatchUp
              ? [
                  {
                    label: "Catch up in one",
                    icon: "history" as const,
                    hint: strip.catchUpHint,
                    description: strip.catchUpDescription,
                    onSelect: () => void release("summary"),
                  },
                ]
              : []),
            { label: "Play them one by one", icon: "play" as const, hint: strip.oneByOneHint ?? undefined, onSelect: () => void release("play") },
            { label: "Keep holding", icon: "clock" as const, divider: true, onSelect: () => undefined },
          ]
        : [
            {
              label: "Hold alerts",
              icon: "clock" as const,
              description: "New alerts wait, nothing is lost. You choose how they play when you come back.",
              onSelect: () => void busyWhile("hold", "ShowSteward could not hold alerts", () => bridge.request("queues.hold", lane)),
            },
          ];
  const moreOff = (!look.known || look.heldByPanic) && movedItems.length === 0;

  return (
    <>
      <div
        ref={row}
        className={title ? "panel-head alert-queue-row" : "alert-queue-row alert-queue-strip-row"}
        role={title ? undefined : "group"}
        aria-label={title ? undefined : "Alerts"}
        data-fit-step={step}
        data-squeezed={step >= STRIP_STEPS ? "true" : undefined}
      >
        {title ?? (step < 2 && <span className="small muted alert-queue-label">Alerts</span>)}
        <span className="alert-queue-now" role="status">
          {look.playing && (
            <span className="chip accent" title={look.playing}>
              {look.playingSound && <Icon name="volume" size="sm" />}
              <span className="ellipsis">Playing: {look.playing}</span>
            </span>
          )}
          {look.paused && (
            <span className="chip warn">
              <Icon name="pause" size="sm" />
              Paused
            </span>
          )}
          {look.held && (
            <span className="chip warn" title={look.heldByPanic ? "Held by the panic button until Undo" : undefined}>
              <Icon name="clock" size="sm" />
              Held
            </span>
          )}
          {/* After Paused or Held, as D-28 and D-54 draw them: "Held, 8 waiting", "Paused, 4 held: 1 alert, 3 sounds". */}
          {look.waitingLabel && (
            <span
              className="alert-queue-waiting-wrap"
              onFocus={() => (inWaiting.current = true)}
              onBlur={(event) => {
                // Only a move elsewhere counts: a count that goes takes the focus with it and is handled above.
                const to = event.relatedTarget as Node | null;
                if (to && !event.currentTarget.contains(to)) inWaiting.current = false;
              }}
            >
              <WaitingButton look={look} busy={busy} onTakeOut={takeOut} />
            </span>
          )}
          {look.known && !look.playing && !look.waitingLabel && !look.paused && !look.held && <span className="muted small">Nothing playing</span>}
        </span>
        <span className="spacer" />
        {!moved("pause") && (
          <Button
            label="Pause alerts"
            icon="pause"
            iconOnly
            variant="ghost"
            size="sm"
            pressed={look.paused}
            title={look.paused ? "Alerts and sounds are paused. Press to let them play again" : "Pause alerts and sounds"}
            disabled={!look.known}
            busy={busy.has("pause")}
            onClick={pause}
            {...tracks("pause")}
          />
        )}
        {!moved("skip") && (
          <Button
            label="Skip this alert"
            icon="skip"
            iconOnly
            variant="ghost"
            size="sm"
            title="Skip this one"
            disabled={!look.canSkip}
            busy={busy.has("skip")}
            onClick={skip}
            {...tracks("skip")}
          />
        )}
        {!moved("clear") && (
          <Button
            label="Clear waiting alerts"
            icon="x"
            iconOnly
            variant="ghost"
            size="sm"
            title="Clear what is waiting"
            disabled={!look.canClear}
            busy={busy.has("clear")}
            onClick={clear}
            {...tracks("clear")}
          />
        )}
        <MenuButton
          label="More alert controls"
          heading={strip && look.known && !look.heldByPanic ? strip.menuHeading : "Alerts"}
          trigger={
            <button
              ref={moreButton}
              type="button"
              className="btn ghost icon sm"
              aria-label="More alert controls"
              title={look.heldByPanic ? "Held by the panic button until Undo" : "More alert controls"}
              disabled={moreOff}
            >
              <Icon name="more" size="sm" />
            </button>
          }
          items={() => {
            const own = ownItems();
            return [...movedItems, ...own.map((item, i) => (i === 0 && movedItems.length > 0 ? { ...item, divider: true } : item))];
          }}
        />
      </div>
      <div ref={sounds} className="alert-sounds-row small" role="group" aria-label="Alert sounds" data-short={shortSounds ? "true" : undefined}>
        <Button
          label="Mute alert sounds"
          icon="volumeoff"
          iconOnly
          variant="ghost"
          size="sm"
          pressed={audio?.muted ?? false}
          disabled={!audio || !model.connected}
          title={'Mute alert sounds (sounds set to "Play anyway" still play)'}
          busy={busy.has("mute")}
          onClick={() => void model.toggleMute()}
        />
        {model.volume("alertVolume", "Alert sounds", shortSounds)}
        {model.volume("effectVolume", "Effect sounds", shortSounds)}
      </div>
      {strip && (
        <div className="alert-held-strip" role="group" aria-label="Held alerts">
          <div className="alert-held-what">
            <Icon name="clock" size="sm" />
            <div className="grow">
              <b>{strip.title}</b>
              {strip.detail && <div className="small muted">{strip.detail}</div>}
              {strip.limitNote && <div className="small muted">{strip.limitNote}</div>}
            </div>
          </div>
          <div className="alert-held-actions">
            {strip.canCatchUp && (
              <Button
                label="Catch up in one"
                icon="history"
                size="sm"
                variant={strip.main === "catch-up" ? "primary" : undefined}
                busy={busy.has("release")}
                onClick={() => void release("summary")}
              />
            )}
            <Button
              label="Play them one by one"
              icon="play"
              size="sm"
              variant={strip.main === "one-by-one" ? "primary" : undefined}
              busy={busy.has("release")}
              onClick={() => void release("play")}
            />
            {strip.oneByOneTime && <span className="small dim">{strip.oneByOneTime}</span>}
          </div>
        </div>
      )}
      {children}
      {look.approvals.length > 0 && (
        // The notice that an alert is waiting sits above these, never on its own Accept and Reject (toast-place.ts).
        <ul className="alert-queue-list" aria-label="Waiting for your approval" data-toasts-above="">
          {look.approvals.map((item) => (
            <li key={item.jobId} className="alert-queue-item approval">
              <Icon name="flag" size="sm" />
              <span className="grow">
                <span className="muted">Waiting for you: </span>
                <b>{item.label}</b>
              </span>
              <Button
                label="Accept"
                size="sm"
                variant="primary"
                aria-label={`Accept ${item.label}`}
                busy={busy.has(`approve:${item.jobId}`)}
                onClick={() => void decide("approve", item.jobId, item.label)}
              />
              <Button
                label="Reject"
                size="sm"
                variant="ghost"
                aria-label={`Reject ${item.label}`}
                busy={busy.has(`reject:${item.jobId}`)}
                onClick={() => void decide("reject", item.jobId, item.label)}
              />
            </li>
          ))}
          {look.moreApprovals > 0 && <li className="alert-queue-item muted small">and {look.moreApprovals} more waiting for you</li>}
        </ul>
      )}
    </>
  );
}

/**
 * D-54: the count of what waits, which opens "Waiting, in turn": the one playing (▶), then each waiting one in
 * order, with Take out on a sound. A sound paid for with a reward says Take out refunds it.
 */
function WaitingButton({ look, busy, onTakeOut }: { look: AlertQueueLook; busy: ReadonlySet<string>; onTakeOut: (row: WaitingRow) => void }): ReactElement {
  // The Status panel and Activity can both have the strip in one window.
  const id = `alert-queue-waiting-${useId()}`;
  return (
    <Popover
      id={id}
      trigger={
        <>
          <span>{look.waitingLabel}</span>
          <Icon name="down" size="sm" />
        </>
      }
      triggerClass="chip alert-queue-waiting"
      triggerLabel={`${look.waitingLabel ?? ""}: show what is waiting`}
      label="Waiting, in turn"
      className="alert-waiting-pop"
      align="left"
    >
      {() => (
        <>
          <h4>Waiting, in turn</h4>
          <ol className="alert-waiting-list" aria-label="Waiting, in turn">
            {look.waiting.map((row) => (
              <li key={row.jobId} className={row.place === null ? "now" : undefined} data-job={row.jobId}>
                <span className="n" aria-label={row.place === null ? "Playing now" : `${row.place} in turn`}>
                  {row.place ?? "▶"}
                </span>
                <Icon name={row.icon} size="sm" />
                <span className="grow">
                  {row.bold ? <b>{row.name}</b> : row.name}
                  {row.who && <span className="s"> {row.who}</span>}
                </span>
                {row.note && <span className="s">{row.note}</span>}
                {row.takeOut && (
                  <Button
                    label={row.takeOut.title}
                    asWritten
                    icon="x"
                    iconOnly
                    variant="ghost"
                    size="sm"
                    title={row.takeOut.title}
                    disabled={!look.known}
                    busy={busy.has(`takeout:${row.jobId}`)}
                    onClick={() => onTakeOut(row)}
                  />
                )}
              </li>
            ))}
            {look.waiting.length === 0 && <li className="s">Nothing is waiting now.</li>}
          </ol>
          {look.moreWaiting > 0 && <p className="alert-waiting-more small muted">and {look.moreWaiting} more waiting</p>}
        </>
      )}
    </Popover>
  );
}
