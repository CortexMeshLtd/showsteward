/**
 * The built-in animations (decision 92; decision record 15's groups): the alerts of every theme (alerts.ts), and the base
 * ones, each a file of HTML and CSS in the folder of its group. Their ids, names, lengths, words and sounds are the protocol's
 * catalogue (BUILT_IN_ANIMATIONS), in the same order. No third-party picture, video or sound is in any of them.
 */
import { OVERLAY_THEME_IDS, type AnimationDocument } from "@showsteward/protocol";
import { createAnimationLibrary, type AnimationLibrary } from "../animation/library.js";
import { alertDocuments } from "./alerts.js";
import { baseDocuments } from "./base.js";
import { CELEBRATIONS } from "./celebrations/index.js";
import { COMMAND_REACTIONS } from "./command-reactions/index.js";
import { TEXT_AND_TRANSITIONS } from "./text-and-transitions/index.js";

export { templateDocument, videoTemplateLength, type TemplateOptions } from "./templates.js";

let all: readonly AnimationDocument[] | null = null;
/** Every built-in animation document, in the catalogue's order (made on first use, then kept). */
export function builtInAnimations(): readonly AnimationDocument[] {
  all ??= [...OVERLAY_THEME_IDS.flatMap(alertDocuments), ...[CELEBRATIONS, COMMAND_REACTIONS, TEXT_AND_TRANSITIONS].flatMap(baseDocuments)];
  return all;
}

let library: AnimationLibrary | null = null;
/** The built-ins as a library, made on first use. */
export function builtInLibrary(): AnimationLibrary {
  library ??= createAnimationLibrary(builtInAnimations());
  return library;
}
