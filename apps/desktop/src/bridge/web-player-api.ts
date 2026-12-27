/**
 * The web player's panel through the bridge (S-M17): the page's `window.showsteward.webPlayer`. The
 * panel is the window process's own (web-player/), laid over the page where the page says; a page
 * names a site by its id and never gives an address. Sites, labels and the switch are the Core's
 * (`webPlayer.*` requests).
 *
 * Shared by the main process, the preload (types only) and the page (types only).
 */
import type { Placement } from "../web-player/guards.js";
import type { PanelState } from "../web-player/panel.js";

/** The Electron IPC channels. Fixed names; the preload repeats them (it cannot import). */
export const WEB_PLAYER_CHANNELS = {
  state: "showsteward:web-player-state",
  open: "showsteward:web-player-open",
  place: "showsteward:web-player-place",
  run: "showsteward:web-player-run",
  clear: "showsteward:web-player-clear",
  changed: "showsteward:web-player-changed",
} as const;

export const WEB_PANEL_ACTIONS = ["back", "reload", "browser", "focus"] as const;
export type WebPanelAction = (typeof WEB_PANEL_ACTIONS)[number];

export interface WebPanelState extends PanelState {
  /** The site open in the panel; null when none. */
  site: string | null;
}

export interface WebPlayerBridge {
  state(): Promise<WebPanelState>;
  /** Opens a site, unless it is the one that is open. */
  open(site: string): Promise<WebPanelState>;
  /** Where the panel goes over this page, and which part of it can be seen; null takes it off. It goes on playing. */
  place(placement: Placement | null): void;
  run(action: WebPanelAction): Promise<void>;
  /** "Clear this site's sign-in": signed out, with nothing of the site kept. */
  clearSignIn(site: string): Promise<void>;
  onChange(listener: (state: WebPanelState) => void): () => void;
}
