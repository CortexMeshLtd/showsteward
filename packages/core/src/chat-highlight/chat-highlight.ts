/**
 * Chat highlight (O-11, S-O13, D-30; decision record 38): "Show on stream" on a chat message puts
 * it on a card in the overlay's chat highlight spot (a `chat-highlight` widget, one per overlay).
 *
 * - One at a time: a new one replaces the one showing. It stays until it is hidden, or until the
 *   spot's "Hide by itself" time runs out (off to start with).
 * - The message being shown goes into the spot's props as `message` when the overlay state is
 *   published (withHighlight), as counters' numbers do, so a page that loads or reconnects shows it
 *   at once. Only the public chat line goes there (decision record 24): toChatLine's shape.
 * - If the message is deleted, or its sender is timed out or banned, or chat is cleared, it hides
 *   at once.
 * - With no spot on the overlay, the first "Show on stream" adds one (above the chat box, or bottom
 *   left) and says where, so the streamer can move it in the layout editor.
 * - While viewers can't see the spot (it is hidden, or the whole overlay is), nothing is shown and the
 *   streamer is told why; a message showing when it is hidden is over, so it can't come up much later.
 * - Held in memory only: after a restart nothing is showing.
 */
import {
  CHAT_HIGHLIGHT_WIDGET,
  parseChatHighlightSettings,
  withLive,
  type ChatHighlightMessage,
  type ChatHighlightShowResult,
  type ChatHighlightState,
  type ChatLinePayload,
  type ChatPanelEntry,
  type PlayerState,
  type PlayerWidget,
  type StreamEvent,
} from "@showsteward/protocol";
import { CHAT_DELETION_EVENTS, triggerMessageId, type ChatLogUser } from "../chat/index.js";
import type { ChatPanelFeed } from "../chat-ipc/index.js";
import { showsTestTag, type ActionDefinition, type EventBus } from "../engine/index.js";
import { chatHighlightSpot, toChatLine, type Overlay } from "../overlay/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";

export interface ChatHighlightDeps {
  overlay: Pick<Overlay, "state" | "subscribe" | "addWidget" | "find" | "notOnStream">;
  chatPanel: Pick<ChatPanelFeed, "find">;
  bus: Pick<EventBus, "subscribe">;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

export interface ChatHighlight {
  /** Follows chat deletions and the overlay's spot. Returns a function that stops it. */
  start(): () => void;
  /** Shows a chat message from the chat panel on stream. Never throws. */
  show(messageId: string): Promise<ChatHighlightShowResult>;
  /** Hides what is showing; false when nothing was. */
  hide(): boolean;
  state(): ChatHighlightState;
  /** Called after every change: what shows, when it hides, whether there is a spot. */
  subscribe(listener: (state: ChatHighlightState) => void): () => void;
  /** The overlay state with the message being shown put into the spot's props. */
  withHighlight(state: PlayerState): PlayerState;
  /** "Show a chat message on stream" (S-17). */
  readonly showAction: ActionDefinition<Record<string, never>>;
  /** "Hide chat highlight" (S-O13, for rules, hotkeys and deck buttons). */
  readonly hideAction: ActionDefinition<Record<string, never>>;
}

interface Showing {
  entry: ChatPanelEntry;
  line: ChatLinePayload;
  shownAt: number;
  hideAt: number | null;
  test: boolean;
}

const spotOf = (state: PlayerState): PlayerWidget | undefined => state.layout.widgets.find((w) => w.type === CHAT_HIGHLIGHT_WIDGET);
/** Viewers can see the spot: it is there, and neither it nor the overlay is hidden. */
const seenIn = (state: PlayerState): boolean => state.hidden !== true && spotOf(state)?.visible === true;

/** The spot's "Hide by itself" time in seconds, or null when it stays until hidden. */
function autoHideOf(spot: PlayerWidget | undefined): number | null {
  if (!spot) return null;
  const settings = parseChatHighlightSettings(spot.props);
  return settings.ok && settings.value.autoHide ? settings.value.autoHideSeconds : null;
}

const nameOf = (entry: ChatPanelEntry): string => entry.user?.displayName || entry.user?.login || "their";

/** A test run's line when the rule did not start from a chat message. */
const SAMPLE: { user: ChatLogUser; text: string } = {
  user: { id: "test-viewer", login: "mossy_owl", displayName: "mossy_owl", roles: ["subscriber"] },
  text: "This is how a chat message looks on stream",
};

export function createChatHighlight(deps: ChatHighlightDeps): ChatHighlight {
  const { overlay, chatPanel } = deps;
  const log = deps.logger.child("chat-highlight");
  const listeners = new Set<(state: ChatHighlightState) => void>();
  let showing: Showing | null = null;
  let cancelTimer: (() => void) | null = null;
  // Read in start(): the overlay's settings are not open yet while the Core is being put together.
  let lastAutoHide: number | null = null;
  let lastHasSpot = false;
  let lastLayout: string | undefined;

  const now = (): number => deps.clock.now().getTime();

  function state(): ChatHighlightState {
    const hasSpot = spotOf(overlay.state()) !== undefined;
    return {
      current: showing ? { entry: showing.entry, shownAt: showing.shownAt, hideAt: showing.hideAt, test: showing.test } : null,
      hasSpot,
    };
  }

  function notify(): void {
    const next = state();
    for (const listener of [...listeners]) {
      try {
        listener(next);
      } catch (err) {
        log.error("a chat highlight listener failed", { error: err });
      }
    }
  }

  function arm(): void {
    cancelTimer?.();
    cancelTimer = null;
    if (!showing || showing.hideAt === null) return;
    const shown = showing;
    cancelTimer = deps.schedule(
      () => {
        if (showing === shown) hideNow("hid by itself");
      },
      Math.max(0, shown.hideAt! - now()),
    );
  }

  function hideNow(why: string): boolean {
    if (!showing) return false;
    showing = null;
    cancelTimer?.();
    cancelTimer = null;
    log.info("chat highlight hidden", { why });
    notify();
    return true;
  }

  function put(entry: ChatPanelEntry, line: ChatLinePayload, test: boolean): void {
    const seconds = autoHideOf(spotOf(overlay.state()));
    const at = now();
    showing = { entry, line, shownAt: at, hideAt: seconds === null ? null : at + seconds * 1000, test };
    arm();
    notify();
  }

  /** Adds the spot when the layout showing has none, with the settings of another layout's. Null when it had one; the place words when added. */
  async function ensureSpot(): Promise<string | null> {
    const current = overlay.state();
    if (spotOf(current)) return null;
    const { box, where } = chatHighlightSpot(current.layout);
    await overlay.addWidget({
      type: CHAT_HIGHLIGHT_WIDGET,
      ...box,
      visible: true,
      props: overlay.find((w) => w.type === CHAT_HIGHLIGHT_WIDGET)?.widget.props ?? {},
    });
    log.info("added a chat highlight spot", { where });
    return where;
  }

  /** Why viewers would not see a message put on stream now, spot or no spot; null when they would. A missing spot is added. */
  const unseen = (): string | null => overlay.notOnStream("sounds") ?? (spotOf(overlay.state()) ? overlay.notOnStream(CHAT_HIGHLIGHT_WIDGET) : null);

  const lineOf = (entry: ChatPanelEntry, messageId: string): ChatLinePayload | null =>
    toChatLine({ messageId, user: entry.user, text: entry.text, display: entry.display });

  async function show(messageId: string): Promise<ChatHighlightShowResult> {
    const entry = chatPanel.find(messageId);
    if (!entry) return { ok: false, reason: "That message is no longer in the chat panel." };
    if (entry.deleted) return { ok: false, reason: "That message was deleted." };
    if (entry.held && entry.held.state !== "allowed") return { ok: false, reason: "AutoMod is holding that message, so it is not in chat." };
    if (entry.status === "failed" || entry.status === "pending") return { ok: false, reason: "That message is not in chat yet." };
    const line = lineOf(entry, messageId);
    if (!line) return { ok: false, reason: "That message has nothing to show." };
    const before = unseen();
    if (before) return { ok: false, reason: before };
    let where: string | null;
    try {
      where = await ensureSpot();
    } catch (err) {
      log.warn("could not add a chat highlight spot", { error: err });
      return { ok: false, reason: "The overlay could not be changed. Try again." };
    }
    const after = unseen();
    if (after) return { ok: false, reason: after };
    put(entry, line, entry.test);
    return { ok: true, done: `Showing ${nameOf(entry)}'s message on stream`, placed: where !== null, where };
  }

  /** A rule's test run: the trigger's line (or a sample), marked as a test when `tag` says so (a replay is not). */
  async function showTest(event: StreamEvent, tag: boolean): Promise<void> {
    const p = (event.payload ?? {}) as {
      messageId?: unknown;
      user?: Partial<ChatLogUser>;
      text?: unknown;
      command?: unknown;
      argsText?: unknown;
    };
    const u = p.user;
    const user: ChatLogUser =
      u && typeof u.id === "string" && typeof u.login === "string"
        ? { id: u.id, login: u.login, displayName: typeof u.displayName === "string" ? u.displayName : u.login, roles: Array.isArray(u.roles) ? u.roles : [] }
        : SAMPLE.user;
    // A command's event has its words apart; on stream they are the whole message, as the viewer typed it.
    const typed = typeof p.command === "string" && typeof p.argsText === "string" && p.argsText !== "" ? `!${p.command} ${p.argsText}` : p.text;
    const text = typeof typed === "string" && typed.trim() !== "" ? typed : SAMPLE.text;
    const id = typeof p.messageId === "string" && p.messageId ? p.messageId.slice(0, 64) : `test-${now()}`;
    const entry: ChatPanelEntry = {
      key: `t:${id}`,
      messageIds: [id],
      user,
      text,
      at: now(),
      fromShowSteward: false,
      typedInApp: false,
      status: "delivered",
      failure: null,
      deleted: false,
      test: true,
      display: null,
    };
    const line = lineOf(entry, id);
    if (!line) throw new Error("There was no chat message to show.");
    const before = unseen();
    if (before) throw new Error(before);
    await ensureSpot();
    const after = unseen();
    if (after) throw new Error(after);
    put(entry, line, tag);
  }

  function onDeletion(event: StreamEvent): void {
    if (!showing) return;
    const p = (event.payload ?? {}) as { messageId?: unknown; userId?: unknown; user?: { id?: unknown } };
    if (event.type === CHAT_DELETION_EVENTS.cleared) hideNow("chat cleared");
    else if (event.type === CHAT_DELETION_EVENTS.messageDeleted && typeof p.messageId === "string" && showing.entry.messageIds.includes(p.messageId))
      hideNow("message deleted");
    else if (event.type === CHAT_DELETION_EVENTS.userCleared && showing.line.userId === (p.userId ?? p.user?.id)) hideNow("sender timed out or banned");
  }

  /** The spot was added, removed, shown, hidden or its settings changed, or the scene changed to a layout with its own spot, or none. */
  function onOverlay(next: PlayerState): void {
    const spot = spotOf(next);
    const hasSpot = spot !== undefined;
    const autoHide = autoHideOf(spot);
    const spotChanged = hasSpot !== lastHasSpot;
    // Another layout's spot may have another time: that is for the next message, not the one showing.
    const timeChanged = autoHide !== lastAutoHide && next.layout.id === lastLayout;
    lastLayout = next.layout.id;
    lastHasSpot = hasSpot;
    lastAutoHide = autoHide;
    if (showing && !seenIn(next)) {
      hideNow(hasSpot ? "spot or overlay hidden" : "spot removed");
      return;
    }
    if (showing && timeChanged) {
      // A new "Hide by itself" time counts from now, so turning it on does not hide at once.
      showing = { ...showing, hideAt: autoHide === null ? null : now() + autoHide * 1000 };
      arm();
      notify();
      return;
    }
    if (spotChanged) notify();
  }

  const showAction: ActionDefinition<Record<string, never>> = {
    name: "chat.highlight.show",
    label: "Show a chat message on stream",
    outsideEffects: true,
    parse: () => ({}),
    async run(_params, context) {
      if (context.test) {
        const tag = showsTestTag(context);
        await showTest(context.event, tag);
        context.note(tag ? "Test run: shown on the overlay, marked as a test" : "Replay: shown on the overlay again");
        return;
      }
      const id = triggerMessageId(context.event);
      if (!id) throw new Error("Only a chat message or command can start a rule that shows the message on stream.");
      const result = await show(id);
      if (!result.ok) throw new Error(result.reason);
      context.note(result.placed ? `${result.done}. Added a chat highlight spot ${result.where ?? ""}`.trim() : result.done);
    },
  };

  const hideAction: ActionDefinition<Record<string, never>> = {
    name: "chat.highlight.hide",
    label: "Hide chat highlight",
    outsideEffects: true,
    parse: () => ({}),
    run(_params, context) {
      if (context.test) {
        context.note(showing ? "Test run: would hide the chat highlight" : "Test run: nothing is showing");
        return;
      }
      context.note(hideNow("hidden by a rule") ? "Hid the chat highlight" : "Nothing was showing");
    },
  };

  return {
    start() {
      lastHasSpot = spotOf(overlay.state()) !== undefined;
      lastLayout = overlay.state().layout.id;
      lastAutoHide = autoHideOf(spotOf(overlay.state()));
      const stops = [
        deps.bus.subscribe(onDeletion, { types: [CHAT_DELETION_EVENTS.messageDeleted, CHAT_DELETION_EVENTS.userCleared, CHAT_DELETION_EVENTS.cleared] }),
        overlay.subscribe(onOverlay),
      ];
      return () => {
        for (const stop of stops.splice(0)) stop();
        cancelTimer?.();
        cancelTimer = null;
      };
    },
    show,
    hide: () => hideNow("hidden"),
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    withHighlight(playerState) {
      const message: ChatHighlightMessage | null = showing ? { ...showing.line, ...(showing.test ? { test: true } : {}) } : null;
      return withLive(playerState, CHAT_HIGHLIGHT_WIDGET, () => (message ? { message } : null));
    },
    showAction,
    hideAction,
  };
}
