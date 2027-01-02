/**
 * What a widget type is and what it gets. Widget types (chat, animation stage, now playing, text,
 * image, ...) register a WidgetDefinition; the host creates, updates and removes instances from
 * the layout.
 */
import type { DrawnTheme, LookFrame, LookLists, PlayerTheme, Result } from "@showsteward/protocol";
import type { AudioGraph } from "../audio/audio-graph.js";
import type { EventHandler } from "../events/event-bus.js";
import type { FrameCallback } from "../frames/frame-loop.js";
import type { AlertCards } from "../looks/alert-cards.js";
import type { SoundsBoard } from "../sounds/board.js";
import type { Drawing } from "../looks/drawings.js";
import type { LookNow } from "../looks/look-now.js";
import type { ThemeKind } from "../themes/theme-html.js";
import type { RecentChatLine } from "./chat-history.js";

export type RawProps = Readonly<Record<string, unknown>>;

/**
 * Everything a widget instance may use. The container's hidden state, z-index, position and size are
 * the host's: a widget never writes them (it hides its own card, and asks `keepInFront`). Subscriptions made through it (frames, events, timers)
 * end by themselves when the widget is removed, so a widget cannot leave a loop running.
 */
export interface WidgetContext {
  readonly id: string;
  /** The widget's own container, already placed and sized on the canvas. */
  readonly element: HTMLElement;
  /** Wall-clock milliseconds since the Unix epoch. */
  now(): number;
  /** Milliseconds on a clock that never jumps, for timing how long something has played. */
  steady(): number;
  /** Ask for animation frames until the returned function is called. Ask only while animating. */
  frames(onFrame: FrameCallback): () => void;
  /** Feed events of one type, or "*" for all. */
  on(type: string, handler: EventHandler): () => void;
  /** A one-shot timer; the returned function cancels it. */
  later(run: () => void, ms: number): () => void;
  /** The chat lines the page has had lately, oldest first, for a chat box that has just arrived (decision record 47). */
  recentChat(): readonly RecentChatLine[];
  /** The page's audio graph, or null where the page has no audio (previews). */
  readonly audio: AudioGraph | null;
  /**
   * Where a sound from Sounds, its small alert and its video meet (decision record 66). A place a widget adds
   * ends when the widget is removed.
   */
  readonly sounds: SoundsBoard;
  /**
   * Keeps the widgets whose container `which` picks just in front of this one, however the layout
   * places them, until the returned function is called.
   */
  keepInFront(which: (container: HTMLElement) => boolean): () => void;
  /** What `lists()` or `shows()` answers has changed, or what the time makes of its settings has: it is drawn again. */
  listsChanged(): void;
  /** The theme it is drawn in now, for a colour that has to go with it. `shows` and `lists` are asked again when it changes. */
  theme(): DrawnTheme;
  /** An element of the widget's own, a video, for where the HTML it is drawn with has this value (`{video}`). Null takes it away. */
  place(name: string, element: HTMLElement | null): void;
  /** Only these numbers have changed, of what `shows` says: for one told on every frame, as a wheel's turn is. */
  varsChanged(vars: LookNow["vars"]): void;
  /** The same as the page was told of it. */
  playerTheme?(): PlayerTheme;
  /** Something small of its own (a name tag, a replay's frame) in a box it made, drawn by the theme's HTML and kept in the theme. Null, or left out, where nothing is drawn. */
  draw?(container: HTMLElement, kind: ThemeKind): Drawing | null;
  /**
   * What lays the streamer's own HTML for such a thing over the theme's (decision 96), in a box that stays: one is ready before
   * it is needed, and comes and goes with what `shows` says. `turned`: another HTML is on show than before (SmallCover.place).
   */
  cover?(container: HTMLElement, kind: ThemeKind, shows: () => LookNow | null, turned?: () => void): SmallCover | null;
  /** Draws alerts with looks of the streamer's own (decision 72). Null, or left out, on a page that can't: the built-in cards show. */
  readonly cards?: AlertCards | null;
  /** Note a problem in the page's status report; the widget carries on. */
  report(message: string): void;
}

/** WidgetContext.cover. */
export interface SmallCover {
  /** The HTML it has now; null for the theme's. */
  look(frame: LookFrame | null): void;
  /** What `shows` says has changed. */
  changed(): void;
  /** Puts an element in it. False: it isn't on show, or has no place for it. */
  place(name: string, element: HTMLElement | null): boolean;
  remove(): void;
}

export interface WidgetInstance<P> {
  /** New settings for the same instance. Without it the instance is re-created instead. */
  update?(props: P): void;
  unmount?(): void;
  /** Its box has another place or size (only for a widget that draws differently by where it is). */
  moved?(): void;
  /** The scene its page is in comes on stream. OBS keeps the page of every scene open, so it can have been there for hours. */
  comesOnAir?(): void;
  /** Something is on show or waiting to be (an alert, an animation), so the page should not reload now. */
  busy?(): boolean;
  /** The theme has changed, for one that draws in it by itself. */
  themed?(): void;
  /** What is on show now, for one with a list of its own (the chat's messages), in the order it is shown. */
  lists?(): LookLists;
  /**
   * All it says now, where its settings alone don't tell (../looks/values.ts). Null: it shows nothing. The theme's HTML, or
   * the streamer's, is all that ever draws it (decision 91).
   */
  shows?(): LookNow | null;
}

export interface WidgetDefinition<P = RawProps> {
  /** Lower-case word, as used in the layout's `type` field. */
  readonly type: string;
  /** Check and complete the layout's props. Without it the raw props are passed through. */
  props?(raw: RawProps): Result<P>;
  mount(context: WidgetContext, props: P): WidgetInstance<P>;
}

/** For a widget that is all in its settings: what it says is worked out from them (../looks/values.ts), and drawn again when they change. */
export const settingsOnly = (): WidgetInstance<unknown> => ({ update: () => undefined });
