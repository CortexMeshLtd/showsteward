/**
 * Parts of the windows on a page of their own, for window-parts.int.test.ts: the parts whose fault
 * could only be seen with a keyboard, a pointer and a real page. The test opens it in a browser,
 * answers for the background service through `window.parts`, and uses it as a person would. Not part
 * of either window.
 */
import { useState, useSyncExternalStore, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import type { ActivityEntry, AppStatus, ChatPanelEntry, OverlayLayoutsState } from "@showsteward/protocol";
import { ToastProvider } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { BridgeContext, useTopic } from "../bridge.js";
import { ChatStore } from "../chat/chat-store.js";
import { ChatView } from "../chat/chat-view.js";
import { MenuButton } from "../commands/commands-ui.js";
import { ConnectionBanners } from "../connections/connection-banners.js";
import { AdsPopover } from "../dashboard/ads-popover.js";
import { CompactView } from "../dashboard/compact-view.js";
import { MakeVoiceScreen } from "../read-aloud/make-voice.js";
import { MusicPutBackDialog } from "../states/music-put-back.js";
import { Tips } from "../shell/guidance.js";
import { Popover } from "../shell/popover.js";
import { rovingKeys, rovingTab } from "../shell/roving-keys.js";
import { ShowsPanel } from "../shows/shows-panel.js";
import { CountersPanel } from "../status/counters-panel.js";
import { PollsDrafts } from "../status/polls-drafts.js";
import { PollsPanel } from "../status/polls-panel.js";
import { StreamInfoDialog } from "../status/stream-info-dialog.js";
import { StudioApp } from "../studio/studio-app.js";
import { LookSuggestion } from "../widget-looks/look-suggestion.js";
import type { LookPreviewProps } from "../widget-looks/look-preview.js";
import { ModViewParts } from "./modview-parts.js";

// ---------- the stand-in background service ----------
const topics = new Map<string, unknown>();
const listeners = new Map<string, Set<(payload: unknown) => void>>();
const connections = new Set<(state: ConnectionState) => void>();
let connection: ConnectionState = "connected";
const answers = new Map<string, unknown>();
/** Answers for one thing only, such as one layout, before the method's own answer. */
const answersFor: { method: string; param: string; is: unknown; value: unknown }[] = [];
const waiting = new Map<string, ((value: unknown) => void)[]>();
const calls: { method: string; params: unknown }[] = [];

/** The window process's side of the bridge: asked, it never answers; followed, it never calls. */
const silent = new Proxy({}, { get: (_, name) => (/^on[A-Z]/.test(String(name)) ? () => () => undefined : () => new Promise(() => undefined)) });
const bridge = {
  updates: silent,
  files: silent,
  packages: silent,
  themes: silent,
  music: silent,
  appPages: silent,
  // MV-18: which channels' windows were asked for, and Close all.
  modViewWindows: {
    open: (channel: string) => {
      calls.push({ method: "modViewWindows.open", params: channel });
      return Promise.resolve();
    },
    closeAll: () => {
      calls.push({ method: "modViewWindows.closeAll", params: null });
      return Promise.resolve();
    },
  },
  request: (method: string, params: unknown) => {
    calls.push({ method, params });
    const own = answersFor.findLast((a) => a.method === method && (params as Record<string, unknown>)[a.param] === a.is);
    if (own) return Promise.resolve(own.value);
    if (answers.has(method)) return Promise.resolve(answers.get(method));
    // Not answered yet: the test answers with parts.answer().
    return new Promise((resolve) => waiting.set(method, [...(waiting.get(method) ?? []), resolve]));
  },
  subscribe: (topic: string, take: (payload: unknown) => void) => {
    listeners.set(topic, (listeners.get(topic) ?? new Set()).add(take));
    if (topics.has(topic)) take(topics.get(topic));
    return () => listeners.get(topic)?.delete(take);
  },
  connectionState: () => Promise.resolve(connection),
  onConnectionChange: (take: (state: ConnectionState) => void) => {
    connections.add(take);
    return () => connections.delete(take);
  },
  windows: {
    open: () => Promise.resolve(),
    onRoute: () => () => undefined,
    compact: () => Promise.resolve(false),
    onCompactChange: () => () => undefined,
    setCompact: () => Promise.resolve(),
    openExtra: () => Promise.resolve(),
    extras: () => Promise.resolve([]),
    onExtrasChange: () => () => undefined,
    onSettle: () => () => undefined,
    setTextSize: () => undefined,
  },
} as unknown as ShowStewardBridge;

const subscribeConnection = (notify: () => void): (() => void) => bridge.onConnectionChange(notify);

// ---------- the parts ----------
const chat = new ChatStore();
const drafts = new PollsDrafts();
/** How often a chat line's words were read: once for each time a line is drawn. */
let reads = 0;
const chatLine = (n: number): ChatPanelEntry => {
  const entry = {
    key: `m:${n}`,
    messageIds: [String(n)],
    user: { id: String(n), login: `viewer${n}`, displayName: `viewer${n}`, roles: [] },
    at: n * 1000,
    fromShowSteward: false,
    typedInApp: false,
    status: "delivered",
    failure: null,
    deleted: false,
    test: false,
    display: null,
    text: "",
  };
  Object.defineProperty(entry, "text", {
    enumerable: true,
    get: () => {
      reads += 1;
      return `line ${n}`;
    },
  });
  return entry as unknown as ChatPanelEntry;
};

function Menus({ now }: { now: ConnectionState }): ReactElement {
  return (
    <>
      <Popover id="plain-popover" trigger="Open" triggerClass="btn" triggerLabel="Plain popover" label="Plain" className="menu">
        {(close) => (
          <button type="button" onClick={close}>
            Finish
          </button>
        )}
      </Popover>
      <MenuButton label="Plain menu" trigger={<button type="button">Plain menu</button>} items={() => [{ label: "Finish", onSelect: () => undefined }]} />
      <CountersPanel connection={now} />
      <PollsPanel connection={now} auth={null} drafts={drafts} />
    </>
  );
}

/** A radio group as the deck editor draws its icons and colours. */
function Row(): ReactElement {
  const [at, setAt] = useState(1);
  return (
    <div role="radiogroup" aria-label="Colour" onKeyDown={rovingKeys}>
      {["plain", "pink", "cyan"].map((name, i) => (
        <button key={name} type="button" role="radio" aria-checked={i === at} aria-label={name} tabIndex={rovingTab(i, at)} onClick={() => setAt(i)} />
      ))}
    </div>
  );
}

/** The connection cards under the top bar (X-01, X-02, X-05, X-13), as the dashboard gives them what it hears. */
function Banners({ now }: { now: ConnectionState }): ReactElement {
  return (
    <ConnectionBanners
      connection={now}
      auth={useTopic("twitch.auth")}
      live={useTopic("twitch.connection")}
      obs={useTopic("obs.state")}
      sources={useTopic("obs.sources")}
      status={appStatus}
      donations={useTopic("donations.state")}
    />
  );
}

/** The top bar's Advertisements button. */
function Ads(): ReactElement {
  return <AdsPopover stats={useTopic("streamStats.state")} live auth={useTopic("twitch.auth")} />;
}

/** S-O36 with something in the previews' places that only says what it was asked to draw. Not in either window. */
const AskedToDraw = ({ frame, sample, turn, label }: LookPreviewProps): ReactElement => (
  <p role="img" aria-label={label}>{`${frame ? `${frame.look} ${frame.hash.slice(0, 4)}` : "built-in"} ${sample} ${turn}`}</p>
);

const PARTS = {
  menus: (now) => <Menus now={now} />,
  chat: (now) => (
    <div style={{ height: 320, display: "flex" }}>
      <ChatView store={chat} connection={now} auth={null} state={null} feed={{ answer: null, busy: false, canAsk: false, load: () => Promise.resolve() }} />
    </div>
  ),
  polls: (now) => <PollsPanel connection={now} auth={null} drafts={drafts} />,
  voice: () => <MakeVoiceScreen />,
  compact: () => <CompactView chat={chat} />,
  shows: (now) => <ShowsPanel connection={now} />,
  stream: () => <StreamInfoDialog auth={null} onClose={() => undefined} />,
  banners: (now) => <Banners now={now} />,
  ads: () => <Ads />,
  "music-put-back": () => (
    <MusicPutBackDialog what={{ whole: true }} routing={null} layouts={{ state: layoutsGiven, settle: (asked) => asked }} onClose={() => undefined} />
  ),
  tips: () => <Tips onDone={() => calls.push({ method: "tips.done", params: null })} />,
  rows: () => <Row />,
  studio: () => <StudioApp bridge={bridge} />,
  // Decision record 64: the mod view on the dashboard (D-49 to D-53), with Activity's lines set by `modLines`.
  modview: () => <ModViewParts lines={modLines} />,
  suggestion: () => (
    <LookSuggestion
      id="sug-000000000001"
      Preview={AskedToDraw}
      openEditor={(look) => calls.push({ method: "suggestion.editor", params: look })}
      onClose={() => calls.push({ method: "suggestion.close", params: null })}
    />
  ),
  none: () => <></>,
} satisfies Record<string, (now: ConnectionState) => ReactElement>;

let show: (part: keyof typeof PARTS) => void = () => undefined;
function Page(): ReactElement {
  const [part, setPart] = useState<keyof typeof PARTS>("none");
  show = setPart;
  const now = useSyncExternalStore(subscribeConnection, () => connection);
  return (
    <>
      <input id="elsewhere" aria-label="Elsewhere" />
      <div id="part">{PARTS[part](now)}</div>
    </>
  );
}

/** What app.getStatus says, for the banners part. */
let appStatus: AppStatus | null = null;
/** The overlay layouts the music-put-back part is given. */
let layoutsGiven: OverlayLayoutsState | null = null;
/** The mod's lines in the modview part's Activity. */
let modLines: ActivityEntry[] = [];

const control = {
  modLines: (entries: ActivityEntry[]) => {
    modLines = entries;
  },
  appStatus: (status: AppStatus) => {
    appStatus = status;
  },
  layoutsGiven: (state: OverlayLayoutsState) => {
    layoutsGiven = state;
  },
  show: (part: keyof typeof PARTS) => show(part),
  topic: (name: string, payload: unknown) => {
    topics.set(name, payload);
    for (const take of listeners.get(name) ?? []) take(payload);
  },
  /** Answers every waiting request of a method, and each later one. */
  answer: (method: string, value: unknown) => {
    answers.set(method, value);
    for (const resolve of waiting.get(method) ?? []) resolve(value);
    waiting.delete(method);
  },
  /** Answers later requests of a method that ask about one thing: `answerFor("overlayLayout.get", "layout", "brb", …)`. */
  answerFor: (method: string, param: string, is: unknown, value: unknown) => answersFor.push({ method, param, is, value }),
  connection: (state: ConnectionState) => {
    connection = state;
    for (const take of connections) take(state);
  },
  calls: (method: string) => calls.filter((c) => c.method === method).map((c) => c.params),
  chatLines: (from: number, count: number) => chat.apply({ replace: false, entries: Array.from({ length: count }, (_, i) => chatLine(from + i)) }),
  /** A message AutoMod is holding. */
  heldLine: (n: number) =>
    chat.apply({
      replace: false,
      entries: [
        {
          ...chatLine(n),
          held: { state: "held", reason: { kind: "automod", category: "Swearing" }, by: null, byYou: false, answering: null, tried: null, failure: null },
        },
      ],
    }),
  /** Lines as the Core sends them, whatever they are. */
  chatEntries: (entries: ChatPanelEntry[]) => chat.apply({ replace: false, entries }),
  reads: () => reads,
};
export type PartsControl = typeof control;
(window as unknown as { parts: PartsControl }).parts = control;

createRoot(document.getElementById("root")!).render(
  <BridgeContext.Provider value={bridge}>
    <ToastProvider>
      <Page />
    </ToastProvider>
  </BridgeContext.Provider>,
);
