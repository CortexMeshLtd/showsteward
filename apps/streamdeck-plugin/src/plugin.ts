/**
 * The ShowSteward Stream Deck plugin (roadmap 11.4): the Stream Deck app runs this file
 * (bin/plugin.js in the .sdPlugin folder) on its own Node.js, through Elgato's official SDK.
 *
 * It registers one Stream Deck action for each deck action in the shared action list, connects to
 * ShowSteward's Remote API on this PC by itself (connection.ts, endpoint.ts), and keeps
 * the keys and dials showing ShowSteward's state (deck.ts). It talks only to 127.0.0.1.
 */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import streamDeck, {
  SingletonAction,
  type DialDownEvent,
  type DialRotateEvent,
  type DidReceiveSettingsEvent,
  type KeyDownEvent,
  type KeyUpEvent,
  type PropertyInspectorDidAppearEvent,
  type SendToPluginEvent,
  type TouchTapEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";
import { localAppText, type RemoteActionInfo, type RemoteHttp, type RemoteSocket } from "@showsteward/protocol";
import { Connection } from "./connection.js";
import { Deck, type JsonObject } from "./deck.js";
import { readConnection } from "./endpoint.js";
import { hardwareReport } from "./hardware.js";
import { actionUuid, PLUGIN_VERSION, pluginActions } from "./manifest.js";

/** Whether a process is running. EPERM: it is, but belongs to someone else. */
const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** HTTP through Node's own fetch: no Origin header, so the Remote API treats it as an app on this PC. */
const http: RemoteHttp = async ({ method, url, headers, body, timeoutMs }) => {
  const response = await fetch(url, { method, headers, ...(body === undefined ? {} : { body }), signal: AbortSignal.timeout(timeoutMs) });
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }
  return { status: response.status, body: parsed };
};

const log = (level: "info" | "warn", message: string): void => void streamDeck.logger[level](message);

const connection = new Connection({
  find: () => readConnection({ env: process.env, platform: process.platform, home: homedir(), readFile: (file) => readFile(file, "utf8"), isRunning }),
  app: localAppText({ id: "stream-deck", version: PLUGIN_VERSION }),
  http,
  // Node 24's WebSocket; the key goes as a subprotocol (the client does that).
  socket: (url, protocols) => new WebSocket(url, protocols) as unknown as RemoteSocket,
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
});

const deck = new Deck({
  connection,
  inspector: {
    currentId: () => streamDeck.ui.action?.id,
    send: (message) => streamDeck.ui.sendToPropertyInspector(message),
  },
  log,
});

/** One Stream Deck action: the same behaviour for every ShowSteward action, told which it is. */
class ShowStewardAction extends SingletonAction<JsonObject> {
  override readonly manifestId: string;

  constructor(private readonly info: RemoteActionInfo) {
    super();
    this.manifestId = actionUuid(info.id);
  }

  override onWillAppear(ev: WillAppearEvent<JsonObject>): void {
    deck.appear(this.info, ev.action, ev.payload.settings);
    hardwareSoon();
  }

  override onWillDisappear(ev: WillDisappearEvent<JsonObject>): void {
    deck.disappear(ev.action.id);
    hardwareSoon();
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<JsonObject>): void {
    deck.settingsChanged(this.info, ev.action, ev.payload.settings);
  }

  override async onKeyDown(ev: KeyDownEvent<JsonObject>): Promise<void> {
    await deck.keyDown(ev.action, ev.payload);
  }

  override async onKeyUp(ev: KeyUpEvent<JsonObject>): Promise<void> {
    await deck.keyUp(ev.action);
  }

  override onDialRotate(ev: DialRotateEvent<JsonObject>): void {
    deck.rotate(ev.action, ev.payload.ticks);
  }

  override async onDialDown(ev: DialDownEvent<JsonObject>): Promise<void> {
    await deck.dialPush(ev.action);
  }

  override async onTouchTap(ev: TouchTapEvent<JsonObject>): Promise<void> {
    await deck.dialPush(ev.action);
  }

  override async onPropertyInspectorDidAppear(ev: PropertyInspectorDidAppearEvent<JsonObject>): Promise<void> {
    await deck.sendView(ev.action.id);
  }

  override async onSendToPlugin(ev: SendToPluginEvent<JsonObject, JsonObject>): Promise<void> {
    const payload = ev.payload as { type?: unknown } | null;
    if (payload && typeof payload === "object" && payload.type === "view") await deck.sendView(ev.action.id);
  }
}

for (const info of pluginActions()) streamDeck.actions.registerAction(new ShowStewardAction(info));

/** S-21: the Stream Decks plugged in and the ShowSteward keys each shows, sent when that changes. */
const reportHardware = (): void => {
  const devices = [...streamDeck.devices].map((d) => ({ id: d.id, type: d.type, isConnected: d.isConnected, keys: [...d.actions].length }));
  void connection.hardware(hardwareReport(devices));
};
let hardwareTimer: ReturnType<typeof setTimeout> | null = null;
/** At most one report each half second, however often the state changes. */
const hardwareSoon = (): void => {
  if (hardwareTimer) return;
  hardwareTimer = setTimeout(() => {
    hardwareTimer = null;
    reportHardware();
  }, 500);
};
streamDeck.devices.onDeviceDidConnect(hardwareSoon);
streamDeck.devices.onDeviceDidDisconnect(hardwareSoon);
streamDeck.devices.onDeviceDidChange(hardwareSoon);

connection.onChange(() => {
  deck.redrawAll();
  // A connection just made is told what is plugged in; one that knows already isn't sent it again.
  hardwareSoon();
});
setInterval(() => deck.tick(), 5_000);
setInterval(() => deck.tickGiveaways(), 1_000);

await streamDeck.connect();
connection.start();
// Version 0.1 kept a pasted key in the plugin's settings: it isn't used any more, so it goes.
await streamDeck.settings.setGlobalSettings({});
