/**
 * The streamer's own alert sets (S-A01 "Your sets", S-A15, S-A16), and deleting and renaming the
 * streamer's own animations without leaving anything playing one that is gone.
 */
export {
  AnimationSetsError,
  createAnimationSets,
  playsAnimation,
  withoutAnimation,
  type AnimationSets,
  type AnimationSetsDeps,
  type AnimationSetsErrorCode,
} from "./sets.js";
