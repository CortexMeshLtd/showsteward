/**
 * The End credits widget's page in Widgets (S-O24; O-26; decision record 58): which groups roll and in
 * what order, the first line, the last card, how fast, and going round again, with the real player as
 * the preview.
 *
 * A group moves by dragging its row, or with the arrow keys on its handle. Each move starts from the
 * order the last move made (lesson 48), not from what was last drawn, and a move that is not saved goes
 * back (the props come from the Core).
 */
import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import {
  END_CREDITS_GROUP_WORDS,
  END_CREDITS_HOLE,
  END_CREDITS_SAMPLE,
  END_CREDITS_SPEEDS,
  END_CREDITS_TEXT_LIMITS,
  endCreditsAutoSeconds,
  endCreditsSettings,
  endCreditsShown,
  type EndCreditsGroup,
  type EndCreditsOnStream,
  type EndCreditsSpeed,
  type NextStreamOnStream,
  type PlayerTheme,
  type PlayerWidget,
} from "@showsteward/protocol";
import { Button, Chip, Icon, SettingRow, Switch } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { NowPlayingStage } from "../music/now-playing-stage.js";
import { sampleNextStream, widgetPreviewState } from "./stream-widgets-format.js";
import type { LookParts } from "./look-parts.js";
import { TextRow, useHelp } from "./widget-rows.js";

const SPEED_WORDS: Readonly<Record<`${EndCreditsSpeed}`, string>> = { auto: "By itself", "30": "30 seconds", "60": "1 minute", "120": "2 minutes" };

/** "45 seconds", "1 minute 15 seconds", "2 minutes". */
export function secondsWords(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  const part = (n: number, one: string): string => (n === 0 ? "" : `${n} ${one}${n === 1 ? "" : "s"}`);
  return [part(m, "minute"), part(s, "second")].filter(Boolean).join(" ") || "0 seconds";
}

/** How often the page reads this stream's people again while it is open. */
const CREDITS_READ_MS = 30_000;

/** This stream's people from the Core (recaps): the rehearsal's pretend ones while one runs; null before the first stream. */
function useCreditsNow(): EndCreditsOnStream | null {
  const bridge = useBridge();
  const [credits, setCredits] = useState<EndCreditsOnStream | null>(null);
  useEffect(() => {
    let live = true;
    const read = (): void =>
      void bridge.request("recaps.credits", {}).then(
        (result) => live && setCredits(result.credits),
        () => undefined,
      );
    read();
    const timer = setInterval(read, CREDITS_READ_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [bridge]);
  return credits;
}

/** The order with `group` moved to place `to` (counted from 0, kept within the list). */
export function moveGroup(order: readonly EndCreditsGroup[], group: EndCreditsGroup, to: number): EndCreditsGroup[] {
  const next = order.filter((g) => g !== group);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, group);
  return next;
}

export function EndCreditsWidgetPage({
  widget,
  theme,
  themeName,
  credits,
  look,
  note,
  disabled,
  save,
}: {
  widget: PlayerWidget;
  theme: PlayerTheme;
  themeName: string;
  /** This stream's people, once there has been a stream; null shows the made-up ones. Left out, the page asks the Core. */
  credits?: EndCreditsOnStream | null;
  look: LookParts | null;
  /** Under the preview: which layout these settings are for. */
  note?: ReactNode;
  disabled: boolean;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
}): ReactElement {
  const settings = endCreditsSettings(widget.props);
  const schedule = useTopic("schedule.state");
  const zone = schedule?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const own = schedule?.next ?? null;
  const next: NextStreamOnStream = own
    ? {
        startsAt: own.startsAt,
        title: own.title,
        category: own.category?.name ?? "",
        zone,
        holidayUntil: schedule?.holiday?.now ? schedule.holiday.until : null,
      }
    : sampleNextStream(Date.now(), zone);
  const fromCore = useCreditsNow();
  const real = credits === undefined ? fromCore : credits;
  const people = real ?? END_CREDITS_SAMPLE;
  const [run, setRun] = useState(0);
  const names = endCreditsShown(people, settings).reduce((n, g) => n + g.entries.length, 0);

  return (
    <div className="ovs-split">
      <div className="col ovs-credits-settings">
        <GroupList settings={settings} disabled={disabled} save={save} />
        <div className="card ovs-settings">
          <TextRow
            title="First line"
            uses="first"
            help=""
            value={settings.firstLine}
            max={END_CREDITS_TEXT_LIMITS.firstLine}
            disabled={disabled}
            onCommit={(to) => void save({ firstLine: to.trim() })}
          />
          <TextRow
            title="Last card"
            uses="last"
            help={
              <>
                <code>{END_CREDITS_HOLE}</code> says when you are on next
              </>
            }
            value={settings.lastCard}
            max={END_CREDITS_TEXT_LIMITS.lastCard}
            disabled={disabled}
            onCommit={(to) => void save({ lastCard: to.trim() })}
          />
          <SpeedRow
            value={settings.speed}
            help={`By itself is ${secondsWords(endCreditsAutoSeconds(names))} for this many names`}
            disabled={disabled}
            onChange={(speed) => void save({ speed })}
          />
          <SettingRow
            toggles
            title="Go round again"
            control={(names) => <Switch {...names} on={settings.loop} disabled={disabled} onChange={(on) => void save({ loop: on })} />}
          />
        </div>
        {look?.card}
      </div>
      {look?.preview ?? (
        <div className="col ovs-live">
          <div className="row">
            <h2 className="ovs-cap">Live preview</h2>
            <Chip tone="accent">
              <>{themeName}</>
            </Chip>
            <span className="grow" />
            <Button label="From the top" icon="play" variant="ghost" size="sm" onClick={() => setRun((n) => n + 1)} />
          </div>
          <NowPlayingStage state={widgetPreviewState(widget, theme, { credits: people, next, run })} label={`${themeName} preview of the end credits`} />
          {!real && (
            <div className="card small muted ovs-credits-note">Uses made-up names until you have streamed. A rehearsal fills it with pretend people.</div>
          )}
          {note}
        </div>
      )}
    </div>
  );
}

function SpeedRow({
  value,
  help,
  disabled,
  onChange,
}: {
  value: EndCreditsSpeed;
  help: string;
  disabled: boolean;
  onChange: (speed: EndCreditsSpeed) => void;
}): ReactElement {
  return (
    <SettingRow
      title="How fast"
      text={useHelp(help, "speed")}
      control={(names) => (
        <select
          {...names}
          className="select ovs-credits-speed"
          value={String(value)}
          disabled={disabled}
          onChange={(e) => {
            const picked = END_CREDITS_SPEEDS.find((s) => String(s) === e.currentTarget.value);
            if (picked !== undefined) onChange(picked);
          }}
        >
          {END_CREDITS_SPEEDS.map((s) => (
            <option key={s} value={String(s)}>
              {SPEED_WORDS[`${s}`]}
            </option>
          ))}
        </select>
      )}
    />
  );
}

/** "Who is in it, in this order": the eight groups, each with a handle and a switch. */
function GroupList({
  settings,
  disabled,
  save,
}: {
  settings: { order: readonly EndCreditsGroup[]; groups: readonly EndCreditsGroup[] };
  disabled: boolean;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
}): ReactElement {
  const id = useId();
  const unused = useHelp(undefined, "groups");
  /** The order the last move made, while the Core has not answered with it (lesson 48). */
  const [moved, setMoved] = useState<{ from: readonly EndCreditsGroup[]; order: readonly EndCreditsGroup[] } | null>(null);
  const latest = useRef(moved);
  const orderNow = (): readonly EndCreditsGroup[] => (latest.current?.from === settings.order ? latest.current.order : settings.order);
  const order = moved?.from === settings.order ? moved.order : settings.order;
  const dragging = useRef<EndCreditsGroup | null>(null);
  const [over, setOver] = useState<EndCreditsGroup | null>(null);
  const [said, setSaid] = useState("");

  const move = (group: EndCreditsGroup, to: number): void => {
    const now = orderNow();
    const next = moveGroup(now, group, to);
    if (next.every((g, i) => g === now[i])) return;
    const mine = { from: settings.order, order: next };
    latest.current = mine;
    setMoved(mine);
    setSaid(`${END_CREDITS_GROUP_WORDS[group].title} moved to place ${next.indexOf(group) + 1} of ${next.length}.`);
    void save({ order: next }).then((saved) => {
      if (saved || latest.current !== mine) return;
      latest.current = null;
      setMoved(null);
    });
  };
  const onKey = (group: EndCreditsGroup) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    move(group, orderNow().indexOf(group) + (e.key === "ArrowUp" ? -1 : 1));
  };
  const drop = (onto: EndCreditsGroup) => (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    const from = dragging.current;
    dragging.current = null;
    setOver(null);
    if (from === null || from === onto) return;
    move(from, orderNow().indexOf(onto));
  };
  const toggle = (group: EndCreditsGroup, on: boolean): void => {
    void save({ groups: orderNow().filter((g) => (g === group ? on : settings.groups.includes(g))) });
  };

  return (
    <div className="card ovs-credits-groups">
      <h2 className="ovs-cap" id={`${id}-t`}>
        Who is in it, in this order
      </h2>
      {unused && <p className="small muted">{unused}</p>}
      <p id={`${id}-k`} className="sr-only">
        Drag a group, or use the up and down arrow keys on its handle, to move it.
      </p>
      <div role="list" aria-labelledby={`${id}-t`}>
        {order.map((group) => {
          const words = END_CREDITS_GROUP_WORDS[group];
          return (
            <div
              key={group}
              role="listitem"
              className={`setting ovs-credits-group${over === group ? " is-over" : ""}`}
              data-group={group}
              onDragOver={(e) => {
                if (dragging.current === null) return;
                e.preventDefault();
                setOver(group);
              }}
              onDragLeave={() => setOver((o) => (o === group ? null : o))}
              onDrop={drop(group)}
            >
              <button
                type="button"
                className="ovs-credits-grip hit"
                aria-label={`Move ${words.title}`}
                aria-describedby={`${id}-k`}
                draggable={!disabled}
                disabled={disabled}
                onDragStart={(e) => {
                  dragging.current = group;
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={() => {
                  dragging.current = null;
                  setOver(null);
                }}
                onKeyDown={onKey(group)}
              >
                <Icon name="grip" size="sm" />
              </button>
              <div className="grow">
                <b id={`${id}-${group}`}>{words.title}</b>
                {words.detail && <span id={`${id}-${group}-h`}>{words.detail}</span>}
              </div>
              <Switch
                aria-labelledby={`${id}-${group}`}
                {...(words.detail ? { "aria-describedby": `${id}-${group}-h` } : {})}
                on={settings.groups.includes(group)}
                disabled={disabled}
                onChange={(on) => toggle(group, on)}
              />
            </div>
          );
        })}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
    </div>
  );
}
