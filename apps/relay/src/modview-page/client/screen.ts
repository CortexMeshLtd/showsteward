/** What each area's screen gives the shell (render.ts): the phone's top bar, the body, and anything pinned below it. */
import type { Child } from "./dom.js";
import type { Ctl } from "./types.js";

export interface Top {
  title: string;
  sub: Child;
  /** Beside the title: a button (Shield), a chip. */
  extra?: Child;
  /** A Back arrow instead of the channel's avatar. */
  back?: (() => void) | undefined;
  /** The LIVE chip, when the channel is live (most screens; MV-06 and others). */
  live?: boolean;
}

export interface Screen {
  /** The phone's top bar; null for the channel's own (Home). */
  top(ctl: Ctl): Top | null;
  body(ctl: Ctl): Child;
  /** The phone's body without padding (chat, Activity). */
  flush?: (ctl: Ctl) => boolean;
  /** The computer's main area without padding (chat with its card). */
  flushWide?: boolean;
  /** Pinned under the body on a phone (chat's composer, an editor's Save). */
  foot?: (ctl: Ctl) => Child;
}
