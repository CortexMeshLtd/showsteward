/**
 * Music's pages loaded when each is first opened: the settings' parts and Plex (setup/), the now
 * playing widget and the web player. Each takes `{ connection }`.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { ConnectionState } from "../../bridge/api.js";
import type { MusicPage } from "./music-format.js";

export type MusicPageComponent = ComponentType<{ connection: ConnectionState | null }>;
/** The pages of this part are in music-app.tsx; a new one added to MUSIC_PAGES must be in one or the other. */
export type LazyMusicPage = Extract<MusicPage, "plex" | "web" | "sources" | "settings" | "routing" | "connect-plex">;

export const LAZY_PAGES: Readonly<Record<LazyMusicPage, LazyExoticComponent<MusicPageComponent>>> = {
  plex: lazy(async () => ({ default: (await import("./setup/plex-page.js")).PlexPage })),
  "connect-plex": lazy(async () => ({ default: (await import("./setup/connect-plex.js")).ConnectPlex })),
  sources: lazy(async () => ({ default: (await import("./setup/sources-page.js")).SourcesPage })),
  settings: lazy(async () => ({ default: (await import("./setup/settings-page.js")).MusicSettingsPage })),
  routing: lazy(async () => ({ default: (await import("./setup/routing-page.js")).RoutingPage })),
  web: lazy(async () => ({ default: (await import("./web-player-page.js")).WebPlayerPage })),
};
