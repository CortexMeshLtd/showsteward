/**
 * The animation library (S-A01): the streamer's own animation documents, one file each, and what
 * every animation is used by. The IPC side is ../animations-ipc.
 */
export {
  AnimationLibraryError,
  createAnimationLibrary,
  soundOf,
  type AnimationLibrary,
  type AnimationLibraryDeps,
  type AnimationLibraryErrorCode,
  type ProfileAnimationUse,
} from "./library.js";
