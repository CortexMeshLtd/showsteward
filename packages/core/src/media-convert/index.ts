/**
 * Converting files on import (roadmap 7.2; S-A04, S-A14): an LGPL build of FFmpeg, shipped beside
 * the app, turns files OBS cannot play well into ones it can (VP9 WebM with alpha, OGG Opus, PNG),
 * scales videos larger than 1080p, and re-saves a shared animation's files. The asset store asks
 * the converter about each file it copies in (ImportConverter), through a gate that runs one
 * conversion at a time and holds videos while live when asked (gate.ts); the import queue shows the
 * streamer's files as jobs with progress and cancel.
 */
export { convertArgs, inputArgs, MAX_ALLOC_BYTES, MAX_PIXELS, type ConvertSpec, type TargetFormat } from "./args.js";
export { detectContainer, type Container } from "./container.js";
export { createMediaConverter, MISSING_REASON, timeoutFor, type ConverterStatus, type MediaConverter, type MediaConverterDeps } from "./converter.js";
export { createConversionGate, type ConversionGate, type ConversionGateDeps } from "./gate.js";
export { createImportHandlers, mediaImportArea, type ImportMethod } from "./handlers.js";
export { addedMessage, createImportQueue, type ImportJobInput, type ImportQueue, type ImportQueueDeps } from "./import-queue.js";
export { defaultFfmpegDir, ffmpegIn, type FfmpegPaths } from "./locate.js";
export {
  describeConversion,
  firstLook,
  fitTo1080p,
  planConversion,
  sizeName,
  sizeWords,
  type ConversionFamily,
  type ConversionPlan,
  type PlanResult,
} from "./plan.js";
export { parseProbe, parseRate, probeArgs, type Probed, type ProbedAudio, type ProbedVideo } from "./probe.js";
export { childEnvironment, createNodeProcessRunner, type ProcessRunner, type RunOptions, type RunResult } from "./process.js";
export { createProgressTracker, type ProgressTracker } from "./progress.js";
