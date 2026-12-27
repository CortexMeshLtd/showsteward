/**
 * The dashboard's compact mode (mock-up D-03): "a small always-on-top strip for single-monitor
 * streaming: status, the latest chat line, music and the most-used controls". The window process
 * makes the window small and keeps it on top (window/compact.ts); this draws what is in it:
 *
 *   the title bar    the wordmark and "Back to full dashboard"
 *   status           LIVE and the time since the stream started (or Offline), the viewers, OBS's state,
 *                    the next ad's countdown, Pause alerts (D-20's) and the panic button (D-36)
 *   panic            while it is on: since when, Undo and Drop everything held (D-38)
 *   chat             the newest lines, as many as fit, and a box to send a message
 *   counters         D-27's rows with − and +, for the counters with "Show in compact mode" on
 *   music            the track, Pause, Next and the Stream volume; "No music yet" (D-25's words) with none added
 *
 * Chat gets the room first (UX-011, mock-up dashboard-compact.html): it never has fewer than three lines while
 * anything else can give way. At the strip's own size the warning is a chip in the status row (in the OBS chip's
 * place) and the counters are chips beside the music on one row, the rest behind "N more"; in a taller strip
 * the warning has its own row under the status row and the counters are full rows.
 *
 * The viewer count and the next ad's countdown are the Core's (`streamStats.state`), shown only
 * once Twitch has said; they are left out rather than made up (compact-format.ts).
 *
 * Two things take a line of their own above all that, in place of the full dashboard's banners: the
 * background service not answering (nothing it last said is then shown as now), and test mode. The most
 * important stream warning is D-45's (warnings/compact-warning.tsx).
 *
 * Self-contained: it follows its topics itself. Give it the window's ChatStore (app.tsx follows chat
 * from the start) so the lines are there at once; without one it follows chat itself.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactElement, type RefObject } from "react";
import type { ChatPanelEntry, ChatStateMessage, CounterView, QueueState, TwitchAuthState } from "@showsteward/protocol";
import { Button, Icon, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { usePanelColour } from "../appearance.js";
import { useBridge, useTopic } from "../bridge.js";
import { useConnection } from "../connections/use-connection.js";
import { ExcludeButton } from "../music/exclude-button.js";
import { LevelRow } from "../music/levels.js";
import { Artwork } from "../music/shared.js";
import { ME_WORDS, parseSlash, startsWithMe } from "../chat/chat-commands.js";
import { composerLook, lineGround, lineMarks, lineNote, lineTime, noticeOf, notSentInRehearsal, sendFailureText } from "../chat/chat-format.js";
import { LineWords } from "../chat/chat-words.js";
import { RehearsalStripe, useRehearsing } from "../rehearsal/rehearsal-ui.js";
import { COMPOSER_PLACEHOLDER } from "../rehearsal/rehearsal-format.js";
import { ChatStore } from "../chat/chat-store.js";
import { useCounterChange, useCountersData } from "../counters/counters-data.js";
import { numberText } from "../counters/counters-format.js";
import { TEST_MODE_WORDS, useTestMode } from "../shell/test-menu.js";
import { alertQueueLook } from "../status/alert-queue-format.js";
import { CONNECTION_LOOK } from "../status/format.js";
import {
  CHAT_KEEPS_PX,
  chipsThatFit,
  compactAd,
  compactCounters,
  compactViewers,
  COUNTER_ROW_PX,
  counterForm,
  latestChatLines,
  liveChip,
  moreCounters,
  obsChip,
  rowsHeight,
  STRIP_GAP_PX,
} from "./compact-format.js";
import { leaveCompact } from "./compact-hook.js";
import { PlayButton, SkipButton, useMusicPlayer } from "./music-player.js";
import { PanicBar, PanicButton, usePanic } from "./panic-ui.js";
import { ShowsCompactRow } from "../shows/shows-panel.js";
import { CompactWarning, useTopWarning } from "../warnings/compact-warning.js";
import { Popover } from "../shell/popover.js";

const MAX_INPUT = 1500;
/** Chat commands (/timeout, /ban…) need the full chat's checks and dialogs. */
const COMMANDS_ELSEWHERE = "Chat commands such as /timeout work in the full dashboard's chat. Press Back to full dashboard to use them.";

const errorText = (err: unknown): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : "The background service did not answer. Try again.";
};

/** The given store, or one of its own that follows chat while the strip shows. */
function useChatLines(given: ChatStore | undefined): ChatStore {
  const bridge = useBridge();
  const [own] = useState(() => (given ? null : new ChatStore()));
  useEffect(() => (own ? bridge.subscribe("chat.log", (change) => own.apply(change)) : undefined), [bridge, own]);
  const store = given ?? own!;
  useSyncExternalStore(store.subscribe, store.getVersion);
  return store;
}

/** Ticks once a second while `on`, for the LIVE timer. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

export function CompactView({ chat }: { chat?: ChatStore }): ReactElement {
  const connection = useConnection();
  const stream = useTopic("stream.live");
  const obs = useTopic("obs.state");
  const queue = useTopic("queues.state");
  const chatState = useTopic("chat.state");
  const auth = useTopic("twitch.auth");
  const shared = useTopic("chat.shared");
  const stats = useTopic("streamStats.state");
  const testMode = useTestMode(connection);
  const store = useChatLines(chat);
  const connected = connection === "connected";
  const panic = usePanic(connected);
  const now = useNow(connected && stream?.live === true);
  // The taskbar names the strip.
  useEffect(() => {
    const before = document.title;
    document.title = "ShowSteward · Compact";
    return () => {
      document.title = before;
    };
  }, []);

  const live = liveChip(stream, now, connected);
  const obsLook = obsChip(obs, connected);
  const onAir = connected && stream?.live === true;
  const viewers = compactViewers(stats, onAir);
  const ad = compactAd(stats, onAir, now);
  const lines = latestChatLines(store.lines, shared?.showOthers === false);
  const top = useTopWarning(connection, obs);
  const bridge = useBridge();
  const counterData = useCountersData(bridge, connection);
  const changeCounter = useCounterChange(bridge, counterData.put);
  const counters = compactCounters(counterData.list?.counters);
  const offline = connection !== "connected";
  const step = (id: string, op: "add" | "subtract"): void => void changeCounter({ id, op });

  // UX-011: chat gets the room first. Full rows for the counters and a row for the warning while chat keeps three lines;
  // otherwise chips. What the rows measured last is used to tell whether they fit again (compact-format.ts counterForm).
  const [form, setForm] = useState<"rows" | "chips">("chips");
  const body = useRef<HTMLDivElement>(null);
  const chatCard = useRef<HTMLDivElement>(null);
  const measured = useRef<{ key: string; rows: number | null; chips: number | null }>({ key: "", rows: null, chips: null });
  const count = counters.length;
  const hasTop = top !== null;
  const key = `${count}:${hasTop ? 1 : 0}`;
  useLayoutEffect(() => {
    const el = body.current;
    const chat = chatCard.current;
    if (!el || !chat) return;
    const check = (): void => {
      const now = el.getAttribute("data-form") === "rows" ? "rows" : "chips";
      const parts = [...el.querySelectorAll<HTMLElement>(now === "rows" ? ":scope > [data-rows-part]" : ":scope > [data-chips-part]")];
      const height = parts.reduce((sum, p) => sum + p.offsetHeight + STRIP_GAP_PX, 0);
      if (measured.current.key !== key) measured.current = { key, rows: null, chips: null };
      measured.current[now] = height;
      const over = Math.max(0, el.scrollHeight - el.clientHeight);
      const slack = chat.offsetHeight - CHAT_KEEPS_PX - over;
      const extra = (measured.current.rows ?? rowsHeight(count, hasTop)) - (measured.current.chips ?? COUNTER_ROW_PX + STRIP_GAP_PX);
      const next = counterForm(now, slack, extra);
      if (next !== now) setForm(next);
    };
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    watch.observe(chat);
    return () => watch.disconnect();
  }, [key, form, count, hasTop]);

  return (
    <>
      <header className="titlebar compact-bar">
        <span className="brand">ShowSteward</span>
        <span className="spacer" />
        <Button label="Back to full dashboard" title="Back to full dashboard" icon="expand" iconOnly variant="ghost" size="sm" onClick={leaveCompact} />
      </header>
      {/* D-47: the stripes, on every ShowSteward window while rehearsing. */}
      <RehearsalStripe />
      <div className="compact-body" id="compact" ref={body} data-form={form} data-stale={connection !== null && !connected ? "true" : undefined}>
        <h1 className="sr-only">Dashboard, compact</h1>
        <div className="compact-notes" role="status">
          {connection !== null && connection !== "connected" && (
            <p className={`small compact-note ${CONNECTION_LOOK[connection].tone}`} id="compact-connection" title={CONNECTION_LOOK[connection].text}>
              <Icon name={connection === "connecting" ? "wifi" : "alert"} size="sm" />
              <span className="truncate">{CONNECTION_LOOK[connection].title}</span>
            </p>
          )}
          {testMode && (
            <p className="small compact-note warn" id="compact-test-mode" title={TEST_MODE_WORDS}>
              <Icon name="flag" size="sm" />
              <span className="truncate">{TEST_MODE_WORDS}</span>
            </p>
          )}
        </div>
        <div className="row compact-status">
          {live &&
            (live.live ? (
              <span className="chip accent" id="compact-live" title={live.label}>
                <span className="dot live" aria-hidden="true" />
                {live.time ? <span className="num">{live.time}</span> : "LIVE"}
                <span className="sr-only">{live.time ? ` ${live.label}` : ""}</span>
              </span>
            ) : (
              <span className="chip" id="compact-live">
                <span className="dot" aria-hidden="true" />
                {live.label}
              </span>
            ))}
          {viewers && (
            <div className="stat" id="compact-viewers" title={viewers.title}>
              <b className="num">{viewers.value}</b>
              <span>{viewers.label}</span>
            </div>
          )}
          {/* At the strip's own size the warning takes the OBS chip's place, with its button (UX-011). */}
          {form === "chips" && top ? (
            <CompactWarning top={top} form="chip" />
          ) : (
            <span className={obsLook.tone === "neutral" ? "chip" : `chip ${obsLook.tone}`} id="compact-obs" title={obsLook.label}>
              <span className={obsLook.tone === "neutral" ? "dot" : `dot ${obsLook.tone}`} aria-hidden="true" />
              OBS
              <span className="sr-only">{obsLook.label.slice(3)}</span>
            </span>
          )}
          {ad && (
            <span className="chip" id="compact-ad" title={ad.label}>
              <Icon name="megaphone" size="sm" />
              <span className="num" aria-hidden="true">
                {ad.time}
              </span>
              <span className="sr-only">{ad.label}</span>
            </span>
          )}
          <span className="spacer" />
          <PauseAlerts queue={queue} connected={connected} />
          <PanicButton panic={panic} small />
        </div>
        {form === "rows" && top && (
          <div className="compact-warning-wrap" data-rows-part="">
            <CompactWarning top={top} form="row" />
          </div>
        )}
        <PanicBar panic={panic} compact />
        <ShowsCompactRow connection={connection} />
        <ChatLines lines={lines} card={chatCard} />
        <SendBox connection={connection} state={chatState} auth={auth} />
        {form === "rows" ? (
          <>
            {counters.length > 0 && (
              <ul className="compact-counters" aria-label="Counters" data-rows-part="">
                {counters.map((counter) => (
                  <CounterRow key={counter.id} counter={counter} offline={offline} onStep={(op) => step(counter.id, op)} />
                ))}
              </ul>
            )}
            <div className="compact-music-wrap" data-rows-part="">
              <CompactMusic connection={connection} inline={false} />
            </div>
          </>
        ) : (
          <CompactFoot counters={counters} offline={offline} onStep={step} connection={connection} />
        )}
      </div>
    </>
  );
}

/**
 * D-03's music line: what is playing, Pause, Next, and how loud it is on stream. `inline`: beside the counter chips at the
 * strip's own size (UX-011): the track, Pause and Next, the title giving way first; Exclude and the volume are in the taller strip.
 */
function CompactMusic({ connection, inline }: { connection: ConnectionState | null; inline: boolean }): ReactElement {
  const player = useMusicPlayer(connection);
  const { state } = player;
  const NO_MUSIC_NOTE = "Add some from the full dashboard.";
  if (!state || (!state.hasMusic && !state.track))
    return (
      <div className={inline ? "row compact-music inline" : "row compact-music"} id="compact-music" title={inline ? NO_MUSIC_NOTE : undefined}>
        <div className="compact-art" aria-hidden="true">
          <Icon name="music" size="sm" />
        </div>
        <b className="grow truncate">No music yet</b>
        {!inline && <span className="small muted truncate">{NO_MUSIC_NOTE}</span>}
      </div>
    );
  const { track } = state;
  return (
    <div className={inline ? "row compact-music playing inline" : "row compact-music playing"} id="compact-music" data-toasts-above="">
      <Artwork src={track?.artwork} of={track?.album ?? track?.title ?? ""} tone={track ? undefined : "none"} size={inline ? 24 : 32} />
      <b className="grow truncate" data-track-title="" title={track?.artist ? `${track.title} by ${track.artist}` : undefined}>
        {track?.title ?? "Nothing playing"}
      </b>
      <PlayButton player={player} state={state} size="sm" />
      <SkipButton player={player} to="next" size="sm" />
      {!inline && <ExcludeButton state={state} connected={player.connected} icon oneMessage />}
      {!inline && <LevelRow levels={player.levels} output="stream" small />}
    </div>
  );
}

/** A chip's − and + appear when it is pointed at or has the focus; this much room is kept for them on the row. */
const CHIP_BUTTONS_PX = 48;
/** The gap between things on the chips' row (compact.css .compact-foot). */
const FOOT_GAP_PX = 6;
/** The track's title keeps up to this much of the row, so a counter goes into "N more" before the title goes. */
const TITLE_KEEPS_PX = 110;

/**
 * UX-011's one row at the strip's own size: the counters shown in compact mode as chips (name and number), as many as fit,
 * then "N more", which opens the rest as rows; and the music beside them. The chips are measured in a copy nobody sees.
 */
function CompactFoot({
  counters,
  offline,
  onStep,
  connection,
}: {
  counters: readonly CounterView[];
  offline: boolean;
  onStep: (id: string, op: "add" | "subtract") => void;
  connection: ConnectionState | null;
}): ReactElement {
  const foot = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(counters.length);
  const drawn = counters.map((c) => `${c.id}:${c.name}:${c.value}`).join("|");
  useLayoutEffect(() => {
    const el = foot.current;
    const copy = ghost.current;
    if (!el || !copy) return;
    const measure = (): void => {
      const widths = [...copy.querySelectorAll<HTMLElement>("[data-chip]")].map((c) => c.offsetWidth);
      const moreWidth = copy.querySelector<HTMLElement>("[data-more]")?.offsetWidth ?? 0;
      const music = el.querySelector<HTMLElement>(".compact-music");
      const title = music?.querySelector<HTMLElement>(".grow");
      const titleKeeps = Math.min(title?.scrollWidth ?? 0, TITLE_KEEPS_PX);
      const musicFixed = music ? music.offsetWidth - (title?.offsetWidth ?? 0) + titleKeeps + FOOT_GAP_PX : 0;
      setFit(chipsThatFit(widths, el.clientWidth, musicFixed + (widths.length > 0 ? CHIP_BUTTONS_PX : 0), moreWidth, FOOT_GAP_PX));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [drawn]);
  const shown = counters.slice(0, fit);
  const rest = counters.slice(fit);
  const more = moreCounters(rest.length);
  return (
    <div className="row compact-foot" data-chips-part="" ref={foot}>
      {counters.length > 0 && (
        <ul className="compact-chips" aria-label="Counters">
          {shown.map((counter) => (
            <CounterChip key={counter.id} counter={counter} offline={offline} onStep={(op) => onStep(counter.id, op)} />
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <Popover
          id="compact-more-counters"
          trigger={more.label}
          triggerClass="chip compact-more"
          triggerLabel={more.spoken}
          label="More counters"
          className="compact-more-pop"
        >
          {() => (
            <ul className="compact-counters" aria-label="More counters">
              {rest.map((counter) => (
                <CounterRow key={counter.id} counter={counter} offline={offline} onStep={(op) => onStep(counter.id, op)} />
              ))}
            </ul>
          )}
        </Popover>
      )}
      <span className="spacer" />
      <CompactMusic connection={connection} inline />
      <div className="compact-chips-copy" ref={ghost} aria-hidden="true">
        {counters.map((counter) => (
          <span key={counter.id} className="chip compact-chip" data-chip="">
            <span className="compact-chip-name">{counter.name}</span>
            <b className="num compact-count">{numberText(counter.value)}</b>
          </span>
        ))}
        <span className="chip compact-more" data-more="">
          {moreCounters(counters.length).label}
        </span>
      </div>
    </div>
  );
}

/** A counter as a chip: its name and number; − and + when pointed at or focused (mock-up dashboard-compact.html). */
function CounterChip({ counter, offline, onStep }: { counter: CounterView; offline: boolean; onStep: (op: "add" | "subtract") => void }): ReactElement {
  const s = numberText(counter.step);
  return (
    <li className="chip compact-counter compact-chip" title={counter.name}>
      <span className="compact-chip-name">{counter.name}</span>
      <Button
        label={`Take ${s} away from ${counter.name}`}
        asWritten
        title={`Take ${s} away`}
        icon="min"
        iconOnly
        variant="ghost"
        size="sm"
        disabled={offline || counter.value <= counter.min}
        onClick={() => onStep("subtract")}
      />
      <b className="num compact-count" aria-live="polite">
        {numberText(counter.value)}
      </b>
      <Button
        label={`Add ${s} to ${counter.name}`}
        asWritten
        title={`Add ${s}`}
        icon="plus"
        iconOnly
        variant="ghost"
        size="sm"
        disabled={offline}
        onClick={() => onStep("add")}
      />
    </li>
  );
}

/** D-20's Pause alerts: alerts stop for a moment and carry on in order when pressed again. */
function PauseAlerts({ queue, connected }: { queue: QueueState | null; connected: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const look = alertQueueLook(queue, connected);
  const toggle = async (): Promise<void> => {
    setBusy(true);
    try {
      await bridge.request(look.paused ? "queues.resume" : "queues.pause", { lane: "alerts" });
    } catch (err) {
      toaster.show({
        kind: "problem",
        title: look.paused ? "ShowSteward could not resume alerts" : "ShowSteward could not pause alerts",
        text: errorText(err),
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      label="Pause alerts"
      icon="pause"
      iconOnly
      variant="ghost"
      size="sm"
      pressed={look.paused}
      title={look.paused ? "Alerts are paused. Press to let them play again" : "Pause alerts"}
      disabled={!look.known}
      busy={busy}
      onClick={() => void toggle()}
    />
  );
}

/** The newest chat lines, newest at the bottom; the card shows as many as fit. */
function ChatLines({ lines, card }: { lines: readonly ChatPanelEntry[]; card: RefObject<HTMLDivElement | null> }): ReactElement {
  const background = usePanelColour();
  return (
    <div className="card compact-chat" role="log" aria-label="Latest chat" id="compact-chat" ref={card}>
      {lines.length === 0 ? (
        <p className="small muted compact-chat-empty">No chat yet.</p>
      ) : (
        lines.map((entry) => <CompactLine key={entry.key} entry={entry} background={background} />)
      )}
    </div>
  );
}

function CompactLine({ entry, background }: { entry: ChatPanelEntry; background: string }): ReactElement {
  const time = (
    <time className="chat-time num" dateTime={new Date(entry.at).toISOString()}>
      {lineTime(entry.at)}
    </time>
  );
  const notice = noticeOf(entry);
  if (notice !== null)
    return (
      <div className="chat-line sys" data-key={entry.key}>
        {time}
        <div className="chat-body">{notice}</div>
      </div>
    );
  const note = lineNote(entry);
  const marks = lineMarks(entry);
  const className = [
    "chat-line",
    entry.fromShowSteward && !entry.typedInApp && "auto",
    entry.deleted && "deleted",
    entry.status === "failed" && "failed",
    entry.test && "test",
    ...marks,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={className} data-key={entry.key} data-announce={entry.display?.announcement?.colour}>
      {time}
      <div className="chat-body">
        {/* The Chat panel's own drawing, Twitch's emote, badge and cheermote pictures included. */}
        <LineWords entry={entry} background={lineGround(marks, background)} />
        {notSentInRehearsal(entry) && <span className="chip reh-not-sent">not sent</span>}
        {note && <span className={note.tone === "bad" ? "chat-note bad" : "chat-note"}>{note.text}</span>}
      </div>
    </div>
  );
}

/** D-03's message box: sends from the streamer's own account, as the Chat panel's does. */
function SendBox({
  connection,
  state,
  auth,
}: {
  connection: ConnectionState | null;
  state: ChatStateMessage | null;
  auth: TwitchAuthState | null;
}): ReactElement {
  const bridge = useBridge();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState("");
  const rehearsing = useRehearsing();
  const look = composerLook(connection ?? "connecting", state, auth, rehearsing);
  // While the background service is gone, the strip's own line says so; the box points at it.
  const lost = connection !== null && connection !== "connected";
  const why = lost ? "" : look.canSend ? failure || (startsWithMe(draft) ? ME_WORDS : "") : (look.reason ?? "");

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !look.canSend || sending) return;
    if (parseSlash(text).kind !== "message") {
      setFailure(startsWithMe(text) ? ME_WORDS : COMMANDS_ELSEWHERE);
      return;
    }
    setSending(true);
    setFailure("");
    setDraft("");
    let problem: string | null;
    try {
      problem = sendFailureText(await bridge.request("chat.send", { text }));
    } catch {
      problem = "Your message was not sent because ShowSteward's background service did not answer. Try again.";
    }
    setSending(false);
    if (problem) {
      setFailure(problem);
      // Give the words back so they can be sent again, unless something new is being typed.
      setDraft((now) => (now === "" ? text : now));
    }
  };

  return (
    <>
      <form className="row compact-send" onSubmit={(event) => void submit(event)}>
        <input
          className="input"
          id="compact-message"
          placeholder={rehearsing ? COMPOSER_PLACEHOLDER : "Send a message"}
          aria-label="Send a message"
          maxLength={MAX_INPUT}
          value={draft}
          disabled={!look.canSend}
          aria-describedby={lost ? "compact-connection" : why ? "compact-send-why" : undefined}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
            if (failure) setFailure("");
          }}
        />
        <Button label="Chat" variant="primary" type="submit" disabled={!look.canSend} busy={sending} />
      </form>
      {why && (
        <p className="small muted compact-why truncate" id="compact-send-why" title={why} role={failure ? "alert" : undefined}>
          {why}
        </p>
      )}
    </>
  );
}

/** D-27 in compact mode: a row with − and + for a counter with "Show in compact mode" on (a taller strip, and "N more"). */
function CounterRow({ counter, offline, onStep }: { counter: CounterView; offline: boolean; onStep: (op: "add" | "subtract") => void }): ReactElement {
  const s = numberText(counter.step);
  return (
    <li className="row compact-counter">
      <Icon name="hash" size="sm" className="dim" />
      <b className="grow truncate">{counter.name}</b>
      <Button
        label={`Take ${s} away from ${counter.name}`}
        asWritten
        title={`Take ${s} away`}
        icon="min"
        iconOnly
        variant="ghost"
        size="sm"
        disabled={offline || counter.value <= counter.min}
        onClick={() => onStep("subtract")}
      />
      <b className="num compact-count" aria-live="polite">
        {numberText(counter.value)}
      </b>
      <Button
        label={`Add ${s} to ${counter.name}`}
        asWritten
        title={`Add ${s}`}
        icon="plus"
        iconOnly
        variant="ghost"
        size="sm"
        disabled={offline}
        onClick={() => onStep("add")}
      />
    </li>
  );
}
