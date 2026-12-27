/**
 * ShowSteward's own sources in OBS (task 3.3, first part): the "ShowSteward Overlay" browser
 * source, created, repaired, placed in the scenes the streamer chose, and removed, over the OBS
 * module's connection (../obs). Also the guided click for switching on OBS's WebSocket server (3.2).
 */
export {
  BROWSER_SOURCE_KIND,
  createObsSources,
  MIX_SOURCE,
  MUSIC_SOURCE,
  OVERLAY_SOURCE_NAME,
  stretchOnTop,
  type Canvas,
  type EnsureOptions,
  type EnsureResult,
  type ManagedSource,
  type ObsSources,
  type ObsSourcesDeps,
  type ObsSourcesPlan,
  type OverlaySourceSeen,
  type OverlayOnAir,
  type OverlaySourceStatus,
  type RemoveResult,
  type SceneOutcome,
  type ScenePresence,
  type SceneResult,
  type SourceMemory,
  type SourceOutcome,
} from "./sources.js";
export {
  AUDIO_TRACKS,
  MAX_REMEMBERED_SOURCES,
  obsSourcesArea,
  settingsMonitoringMemory,
  settingsMusicSourceMemory,
  settingsMusicVodMemory,
  settingsSceneMemory,
  settingsSourceMemory,
  type MusicSourceMemory,
  type MusicVodMemory,
  type ObsSourcesSettings,
  type SceneMemory,
} from "./area.js";
export { createSourceKeeper, oldAddress, type SourceKeeper, type SourceKeeperDeps } from "./keeper.js";
export { createPageWatch, PAGE_AWAY_MS, type PageWatch, type PageWatchDeps } from "./page-watch.js";
export { inputsIn, notConnectedWords, quote, sceneItemsOf, scenesIn, str } from "./reading.js";
export { webSocketServerGuide, type WebSocketServerGuide } from "./websocket-guide.js";
export { createOverlayOnAirCheck, OVERLAY_ON_AIR_CHECK, type OverlayOnAirCheck, type OverlayOnAirCheckDeps } from "./on-air.js";
export { createViewSources, viewAddress, type ViewScene, type ViewSources, type ViewSourcesDeps, type ViewsObsReport } from "./views.js";
// Intermission V1's browser sources (decision record 59; W-27, W-25).
export {
  boxOfTransform,
  createV1Sources,
  V1_PORT,
  v1PageOf,
  type SceneItemRef,
  type V1ObsRead,
  type V1SourceItem,
  type V1Sources,
  type V1SourcesDeps,
} from "./v1-sources.js";
// Decision 61: a browser source for each overlay layout.
export {
  createLayoutSources,
  holdingsOf,
  layoutsIn,
  overlayAddressOf,
  placeIn,
  type DirectItem,
  type LayoutSources,
  type LayoutSourcesDeps,
  type MadeMemory,
  type ObsOverlayRead,
  type OverlayAddress as LayoutSourceAddress,
  type OverlayInput,
  type PutResult,
  type ReadItem,
  type SceneHolding,
  type ScenePlan,
  type ScenePut,
  type SourceLayout,
  type SwapDone,
  type SwapScene,
} from "./layout-sources.js";
