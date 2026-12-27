/**
 * MV-18 (decision record 64): the windows a streamer mods other channels in, through the bridge. Opening, bringing
 * forward and closing a window is the window process's job (modview-window/host.ts), so these are channels of their
 * own, not contract methods; which windows are open reaches every page through `modView.state` (channels.open).
 *
 * The mod view page inside such a window has its own preload (modview-window/preload.cts) and its own two channels,
 * `session` and `call`, which only that window's page may use, for its own channel.
 *
 * Shared by the main process, the preloads (types only) and the page (types only).
 */

/** The Electron IPC channels. Fixed names; the preloads repeat them (they cannot import). */
export const MODVIEW_WINDOW_CHANNELS = {
  /** An app page: open a channel's window, or bring it forward. */
  open: "showsteward:modview-open",
  /** An app page: close every channel's window ("Close all"). */
  closeAll: "showsteward:modview-close-all",
  /** The mod view page: its session at the relay. */
  session: "showsteward:modview-session",
  /** The mod view page: what it does on Twitch, as this streamer, in its channel. */
  call: "showsteward:modview-call",
} as const;

export interface ModViewWindowsBridge {
  /**
   * D-53 Open or Prepare, MV-18's chip: opens the channel's window (signed in with this ShowSteward's own Twitch
   * sign-in), or brings it forward when it is open. Rejects with the Core's words when it can't be opened.
   */
  open(channel: string): Promise<void>;
  /** MV-18 "Close all". Closing a window ends nothing on the channel's side. */
  closeAll(): Promise<void>;
}
