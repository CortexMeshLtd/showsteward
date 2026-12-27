/**
 * The media asset store (roadmap 7.2): the streamer's own pictures, videos and sounds, copied into
 * the data folder's media directory after their content is checked, and the built-in files that
 * ship with ShowSteward, each with its credits and licence. The overlay server serves both at
 * /assets/<id> (see overlay-server). Windows reach it through the `assets.*` methods (assets-ipc).
 */
export {
  assetsArea,
  AssetsError,
  cleanName,
  createAssetStore,
  IMPORT_CANCELLED,
  importWarnings,
  limitProblem,
  storedFileProblem,
  USER_ASSET_ID,
  type AssetImportInput,
  type AssetStore,
  type AssetStoreDeps,
  type AssetUsageSource,
  type AssetUseOf,
  type ConversionOptions,
  type ConversionProgress,
  type ImportConverter,
  type ImportDecision,
  type PlannedConversion,
  type PreparedImport,
  type PrepareResult,
  type ResolvedAsset,
  type SoundFileInfo,
} from "./store.js";
export { BUILT_IN_ASSETS, BUILT_IN_LICENCE_FILES, defaultBuiltInAssetsDir, type BuiltInAssetEntry } from "./built-in.js";
export { made, STARTER_SOUNDS, starterAssetId, type StarterSound } from "./starter-sounds.js";
export { bufferSource, sniffMedia, UNKNOWN_FILE, type ByteSource, type MediaFacts, type Sniffed } from "./sniff.js";
export { checkSvg, svgSize } from "./svg.js";
export { overlayAssetUsage } from "./overlay-usage.js";
export { assetsIn, ruleAssetUsage, showAssetUsage } from "./rule-usage.js";
