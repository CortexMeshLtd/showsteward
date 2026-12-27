/**
 * The music pages the other parts write, each loaded when it is first opened: the set-up pages
 * (setup/), the now-playing display and the web player. Each takes `{ connection }`.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { ConnectionState } from "../../bridge/api.js";
import type { MusicPage } from "./music-format.js";

export type MusicPageComponent = ComponentType<{ connection: ConnectionState | null }>;
/** The pages of this part are in music-app.tsx; a new one added to MUSIC_PAGES must be in one or the other. */
export type LazyMusicPage = Extract<MusicPage, "plex" | "web" | "sources" | "display" | "settings" | "routing" | "connect-plex">;

export const LAZY_PAGES: Readonly<Record<LazyMusicPage, LazyExoticComponent<MusicPageComponent>>> = {
  plex: lazy(async () => ({ default: (await import("./setup/plex-page.js")).PlexPage })),
  "connect-plex": lazy(async () => ({ default: (await import("./setup/connect-plex.js")).ConnectPlex })),
  sources: lazy(async () => ({ default: (await import("./setup/sources-page.js")).SourcesPage })),
  settings: lazy(async () => ({ default: (await import("./setup/settings-page.js")).MusicSettingsPage })),
  routing: lazy(async () => ({ default: (await import("./setup/routing-page.js")).RoutingPage })),
  display: lazy(async () => ({ default: (await import("./display-page.js")).DisplayPage })),
  web: lazy(async () => ({ default: (await import("./web-player-page.js")).WebPlayerPage })),
};
