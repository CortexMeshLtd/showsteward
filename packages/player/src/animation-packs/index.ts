/**
 * Built-in animations, as data (architecture section 5; decision record 15's groups). Every
 * built-in is made only from shapes, text, ShowSteward's own particle presets and its built-in
 * fonts, so no third-party file ships with it. Their ids, names, lengths, words and sounds are the
 * protocol's catalogue (BUILT_IN_ANIMATIONS), in the same order.
 */
import type { AnimationDocument } from "@showsteward/protocol";
import { createAnimationLibrary, type AnimationLibrary } from "../animation/library.js";
import { celebrationAnimations } from "./celebrations.js";
import { cleanAnimations } from "./clean.js";
import { commandAnimations } from "./commands.js";
import { cosyAnimations } from "./cosy.js";
import { marqueeAnimations, marqueeCatchUp, marqueeVariations } from "./marquee.js";
import { neonAnimations } from "./neon.js";
import { textAndTransitionAnimations } from "./text-and-transitions.js";

export { marqueeAnimations, MARQUEE_EVENTS, MARQUEE_LOOK } from "./marquee.js";
export { templateDocument, videoTemplateLength, type TemplateOptions } from "./templates.js";

let all: readonly AnimationDocument[] | null = null;
/** Every built-in animation document, in the catalogue's order (made on first use, then kept). */
export function builtInAnimations(): readonly AnimationDocument[] {
  if (!all) {
    const clean = cleanAnimations();
    const neon = neonAnimations();
    const cosy = cosyAnimations();
    all = [
      ...marqueeAnimations(),
      marqueeCatchUp(),
      ...marqueeVariations(),
      ...clean.own,
      ...clean.variations,
      ...neon.own,
      ...neon.variations,
      ...cosy.own,
      ...cosy.variations,
      ...celebrationAnimations(),
      ...commandAnimations(),
      ...textAndTransitionAnimations(),
    ];
  }
  return all;
}

let library: AnimationLibrary | null = null;
/** The built-ins as a library, made on first use. */
export function builtInLibrary(): AnimationLibrary {
  library ??= createAnimationLibrary(builtInAnimations());
  return library;
}
