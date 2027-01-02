/**
 * The keys and dials on the Stream Deck: what each shows (faces.ts, from the connection's state)
 * and what a press, a release or a turn does. One `Deck` serves every ShowSteward action; the
 * Stream Deck app tells it which keys are showing (willAppear, willDisappear).
 *
 * - A press runs the action. A press that works on a press action shows the Stream Deck's tick;
 *   a refusal shows its warning triangle, and the reason is kept for the inspector ("Last press").
 * - An ad asks first: the first press turns the key amber with "Press again", the second press
 *   within 3 seconds runs it, as decks do (S-22's "asks before it acts").
 * - The panic button is held for a second, as on the dashboard: let go sooner and nothing happens.
 *   With "Click once" chosen in the Studio, one press sets it off.
 * - A hold (lower the music) runs on press and again on release, or when the key goes from the deck
 *   while it is held (the deck fell asleep, another page or profile). The release waits for the press's
 *   answer, so it can't overtake it, and is tried again if it fails.
 * - A toggle says how it should be after (the other way from what the key shows, or what a multi-action
 *   chose), so a press that arrives late or twice never turns it back.
 * - A volume dial changes the level as it turns, sending at most every 100 ms; pressing the stream
 *   volume dial mutes or unmutes the music, and pressing one of the mixer's mutes or unmutes its sound.
 */
import type { Action, DialAction, KeyAction, KeyDownEvent } from "@elgato/streamdeck";
import {
  mixerActionParts,
  mixerHeard,
  mixerSound,
  PANIC_HOLD_MS,
  remoteActionLit,
  remoteInputProblem,
  type RemoteActionCallInput,
  type RemoteActionInfo,
} from "@showsteward/protocol";
import type { Connection } from "./connection.js";
import { dialFace, dialIconSvg, dialLevel, hasLight, keyFace, keySvg, svgDataUrl, turnedLevel } from "./faces.js";
import { inspectorView } from "./inspector-view.js";
import { actionCall, actionInput, DEFAULT_DIAL_STEP, readKeySettings, type KeySettings } from "./settings.js";

/** The SDK's JSON object type (settings and messages), which it does not export by name. */
export type JsonObject = KeyDownEvent["payload"]["settings"];

export const ASK_AGAIN_MS = 3_000;
export const DIAL_SEND_MS = 100;
const DIAL_SETTLE_MS = 1_200;
const LET_GO_TRIES = 5;
export const LET_GO_AGAIN_MS = 1_000;

interface Entry {
  info: RemoteActionInfo;
  action: Action<JsonObject>;
  settings: KeySettings;
  /** What was last drawn, so an unchanged face is not sent again. */
  drawn: { state?: 0 | 1; image?: string; title?: string | null; feedback?: string };
  asking: ReturnType<typeof setTimeout> | null;
  /** A dial's level while it is turning, before ShowSteward has caught up. */
  pending: number | null;
  sendTimer: ReturnType<typeof setTimeout> | null;
  settleTimer: ReturnType<typeof setTimeout> | null;
  /** A hold that is down: its press, which the release waits for. */
  holding: Promise<void> | null;
  /** Held down to set the panic button off: runs when its second is up. */
  longPress: ReturnType<typeof setTimeout> | null;
  lastProblem: string | null;
}

export interface DeckDeps {
  connection: Connection;
  /** The Stream Deck's inspector: which key it shows now, and a way to send it a message. */
  inspector: { currentId(): string | undefined; send(message: JsonObject): Promise<void> };
  log(level: "info" | "warn", message: string): void;
}

export class Deck {
  #entries = new Map<string, Entry>();

  constructor(private readonly deps: DeckDeps) {}

  appear(info: RemoteActionInfo, action: Action<JsonObject>, settings: unknown): void {
    const old = this.#entries.get(action.id);
    this.#entries.set(action.id, {
      info,
      action,
      settings: readKeySettings(settings),
      drawn: {},
      asking: null,
      pending: null,
      sendTimer: null,
      settleTimer: null,
      holding: null,
      longPress: null,
      lastProblem: old?.lastProblem ?? null,
    });
    void this.#draw(action.id);
  }

  disappear(id: string): void {
    const entry = this.#entries.get(id);
    if (!entry) return;
    for (const t of [entry.asking, entry.sendTimer, entry.settleTimer, entry.longPress]) if (t) clearTimeout(t);
    this.#entries.delete(id);
    // The Stream Deck says nothing about a key let go once it has gone from the deck.
    void this.#letGo(entry);
  }

  settingsChanged(info: RemoteActionInfo, action: Action<JsonObject>, settings: unknown): void {
    const entry = this.#entries.get(action.id);
    if (!entry) return this.appear(info, action, settings);
    entry.settings = readKeySettings(settings);
    entry.lastProblem = null;
    void this.#draw(action.id);
    void this.sendView(action.id);
  }

  /** Draws every key again (the state or the connection changed). */
  redrawAll(): void {
    for (const id of this.#entries.keys()) void this.#draw(id);
    const shown = this.deps.inspector.currentId();
    if (shown && this.#entries.has(shown)) void this.sendView(shown);
  }

  /** Time has gone by: the keys that count down are drawn again. */
  tick(): void {
    if (!this.deps.connection.state?.show) return;
    for (const [id, entry] of this.#entries) if (entry.info.group === "shows") void this.#draw(id);
  }

  /** Decision 68: a giveaway's time left and a winner's claim countdown go by the second. */
  tickGiveaways(): void {
    const running = this.deps.connection.state?.giveaway;
    if (!running || (running.endsAt === null && running.claimUntil === null)) return;
    for (const [id, entry] of this.#entries) if (entry.info.group === "giveaways") void this.#draw(id);
  }

  // ---------------------------------------------------------------- presses

  async keyDown(action: KeyAction<JsonObject>, payload: KeyDownEvent["payload"]): Promise<void> {
    const entry = this.#entries.get(action.id);
    if (!entry) return;
    const { info, settings } = entry;
    const { connection } = this.deps;

    if (info.holdFirst && connection.status.kind === "connected") {
      if (entry.longPress) return;
      // Held for nothing when it needs no hold: one click is enough, or it is on already.
      const { state } = connection;
      if (state?.panic?.press === "click" || (state && remoteActionLit(info.id, {}, state)))
        return this.#run(entry, actionCall(info, settings, { confirmed: true }));
      entry.longPress = setTimeout(() => {
        entry.longPress = null;
        void this.#draw(action.id);
        void this.#run(entry, actionCall(info, settings, { confirmed: true }));
      }, PANIC_HOLD_MS);
      return this.#draw(action.id);
    }

    // Ask first only when it could run: otherwise the press says why straight away.
    if (info.askFirst && (entry.asking || connection.status.kind === "connected")) {
      if (!entry.asking) {
        entry.asking = setTimeout(() => {
          entry.asking = null;
          void this.#draw(action.id);
        }, ASK_AGAIN_MS);
        return this.#draw(action.id);
      }
      clearTimeout(entry.asking);
      entry.asking = null;
      void this.#draw(action.id);
      return this.#run(entry, actionCall(info, settings, { confirmed: true }));
    }

    if (info.kind === "hold") {
      entry.holding = this.#run(entry, actionCall(info, settings, { down: true }));
      return entry.holding;
    }

    if (info.kind !== "toggle") return this.#run(entry, actionCall(info, settings));
    const lit = connection.state ? remoteActionLit(info.id, actionInput(info, settings), connection.state) : null;
    // A multi-action set to On or Off says which; not known and not set, ShowSteward flips it.
    const on = payload.isInMultiAction && payload.userDesiredState !== undefined ? payload.userDesiredState === 1 : lit === null ? undefined : !lit;
    return this.#run(entry, actionCall(info, settings, on === undefined ? {} : { on }));
  }

  async keyUp(action: KeyAction<JsonObject>): Promise<void> {
    const entry = this.#entries.get(action.id);
    if (!entry) return;
    if (entry.longPress) {
      clearTimeout(entry.longPress);
      entry.longPress = null;
      await this.#draw(action.id);
    }
    await this.#letGo(entry);
  }

  /** Ends a key's hold, if it has one. A lost connection needs nothing more: ShowSteward ends the holds of a deck that has gone. */
  async #letGo(entry: Entry): Promise<void> {
    const press = entry.holding;
    if (!press) return;
    entry.holding = null;
    await press;
    for (let tries = 0; tries < LET_GO_TRIES && !entry.holding; tries++) {
      const result = await this.deps.connection.run(actionCall(entry.info, entry.settings, { down: false }));
      if (result.ok || this.deps.connection.status.kind !== "connected") return;
      this.deps.log("warn", `${entry.info.id} could not be let go: ${result.reason}`);
      await new Promise((resolve) => setTimeout(resolve, LET_GO_AGAIN_MS));
    }
  }

  /** Turning a volume dial. */
  rotate(action: DialAction<JsonObject>, ticks: number): void {
    const entry = this.#entries.get(action.id);
    const state = this.deps.connection.state;
    const level = entry && state ? dialLevel(entry.info, entry.settings, state) : null;
    if (!entry || level === null) {
      void action.showAlert();
      return;
    }
    const current = entry.pending ?? level;
    entry.pending = turnedLevel(current, ticks, entry.settings.step ?? DEFAULT_DIAL_STEP);
    void this.#draw(action.id);
    if (entry.settleTimer) clearTimeout(entry.settleTimer);
    entry.settleTimer = null;
    if (entry.sendTimer) return;
    entry.sendTimer = setTimeout(() => {
      entry.sendTimer = null;
      const level = entry.pending;
      if (level === null) return;
      const call = { action: entry.info.id as RemoteActionCallInput["action"], input: { ...actionInput(entry.info, entry.settings), value: level } };
      void this.#run(entry, call, { quiet: true }).then(() => {
        // Keep showing the level turned to until ShowSteward's own state has had time to catch up.
        if (entry.settleTimer) clearTimeout(entry.settleTimer);
        entry.settleTimer = setTimeout(() => {
          entry.settleTimer = null;
          if (!entry.sendTimer) entry.pending = null;
          void this.#draw(action.id);
        }, DIAL_SETTLE_MS);
      });
    }, DIAL_SEND_MS);
  }

  /** Pressing (or tapping) a volume dial: the stream volume's mutes or unmutes the music, a mixer's its own sound. */
  async dialPush(action: DialAction<JsonObject>): Promise<void> {
    const entry = this.#entries.get(action.id);
    const mixer = entry && mixerActionParts(entry.info.id);
    if (mixer) {
      const target = entry.settings.target;
      const { state } = this.deps.connection;
      const sound = state ? mixerSound(state, target) : undefined;
      return this.#run(entry, {
        action: mixer.ears ? "mixer.ears-mute" : "mixer.mute",
        input: target ? { target } : {},
        ...(sound ? { on: !mixerHeard(sound, mixer.ears).muted } : {}),
      });
    }
    if (entry?.info.id !== "music.stream-volume") return;
    const music = this.deps.connection.state?.music;
    await this.#run(entry, { action: "music.mute", input: {}, ...(music ? { on: music.streamVolume > 0 } : {}) });
  }

  async #run(entry: Entry, call: Parameters<Connection["run"]>[0], options: { quiet?: boolean } = {}): Promise<void> {
    const { action, info } = entry;
    // The button's own action is checked first, so a button with a missing setting says which.
    const problem = call.action === info.id ? remoteInputProblem(info, call.input ?? {}) : null;
    // A sound that isn't chosen yet says so itself; what else a slider lacks is the level to set.
    const reason = problem && info.kind === "slider" && (!info.target || call.input?.target) ? "Choose the volume this key sets, in its settings." : problem;
    const result = reason ? ({ ok: false, reason } as const) : await this.deps.connection.run(call);
    if (!this.#entries.has(action.id)) return;
    if (result.ok) {
      entry.lastProblem = null;
      if (!options.quiet && action.isKey() && info.kind === "press") void action.showOk();
    } else {
      entry.lastProblem = result.reason;
      this.deps.log("warn", `${info.id}: ${result.reason}`);
      if (action.isKey() || action.isDial()) void action.showAlert();
    }
    if (this.deps.inspector.currentId() === action.id) void this.sendView(action.id);
  }

  // ---------------------------------------------------------------- drawing

  async #draw(id: string): Promise<void> {
    const entry = this.#entries.get(id);
    if (!entry) return;
    const { connection } = this.deps;
    const ctx = {
      connection: connection.status.kind,
      state: connection.state,
      choices: connection.known,
      asking: entry.asking !== null,
      held: entry.longPress !== null,
      now: Date.now(),
    };
    const { action, drawn } = entry;
    try {
      if (action.isDial()) {
        const face = dialFace(entry.info, entry.settings, ctx, entry.pending);
        const feedback = {
          ...(face.title === null ? {} : { title: face.title }),
          icon: svgDataUrl(dialIconSvg(face.glyph, face.look)),
          value: face.value,
          indicator: { value: face.level ?? 0, range: { min: 0, max: 100 } },
        };
        const key = JSON.stringify(feedback);
        if (key !== drawn.feedback) {
          drawn.feedback = key;
          await action.setFeedback(feedback);
        }
        return;
      }
      if (!action.isKey()) return;
      const face = keyFace(entry.info, entry.settings, ctx);
      if (hasLight(entry.info) && face.state !== drawn.state) {
        drawn.state = face.state;
        await action.setState(face.state);
      }
      const image = svgDataUrl(keySvg(face.art));
      if (image !== drawn.image) {
        drawn.image = image;
        await action.setImage(image);
      }
      if (face.title !== drawn.title && !(face.title === null && drawn.title === undefined)) {
        drawn.title = face.title;
        await action.setTitle(face.title ?? undefined);
      }
    } catch (err) {
      this.deps.log("warn", `could not draw ${entry.info.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ---------------------------------------------------------------- the inspector

  /** Sends the inspector the view of the key it is showing. */
  async sendView(id: string): Promise<void> {
    const entry = this.#entries.get(id);
    if (!entry || this.deps.inspector.currentId() !== id) return;
    const choices = await this.deps.connection.choices();
    if (this.deps.inspector.currentId() !== id) return;
    const view = inspectorView(entry.info, this.deps.connection.status, choices, entry.lastProblem);
    await this.deps.inspector.send(view as unknown as JsonObject).catch(() => undefined);
  }
}
