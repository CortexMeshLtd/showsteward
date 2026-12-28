/**
 * Built-in animations, as data (architecture section 5; decision record 15's groups). Every
 * built-in is made only from shapes, text, ShowSteward's own particle presets and its built-in
 * fonts, so no third-party file ships with it. Their ids, names, lengths, words and sounds are the
 * protocol's catalogue (BUILT_IN_ANIMATIONS), in the same order.
 */
import { OVERLAY_THEME_IDS, type AnimationDocument, type OverlayThemeId } from "@showsteward/protocol";
import { createAnimationLibrary, type AnimationLibrary } from "../animation/library.js";
import { celebrationAnimations } from "./celebrations.js";
import { cleanAnimations } from "./clean.js";
import { commandAnimations } from "./commands.js";
import { cosyAnimations } from "./cosy.js";
import { marqueeAnimations, marqueeCatchUp, marqueeVariations } from "./marquee.js";
import { neonAnimations } from "./neon.js";
import { textAndTransitionAnimations } from "./text-and-transitions.js";
import { themeSet, type SetDocuments } from "./theme-set.js";

export { marqueeAnimations, MARQUEE_EVENTS, MARQUEE_LOOK } from "./marquee.js";
export { templateDocument, videoTemplateLength, type TemplateOptions } from "./templates.js";

/** The sets with cards and particles of their own; any other theme's is made from its facts. */
const SETS: Partial<Record<OverlayThemeId, () => SetDocuments>> = {
  marquee: () => ({ own: [...marqueeAnimations(), marqueeCatchUp()], variations: marqueeVariations() }),
  clean: cleanAnimations,
  neon: neonAnimations,
  cosy: cosyAnimations,
};

let all: readonly AnimationDocument[] | null = null;
/** Every built-in animation document, in the catalogue's order (made on first use, then kept). */
export function builtInAnimations(): readonly AnimationDocument[] {
  if (!all) {
    const sets = OVERLAY_THEME_IDS.map((id) => SETS[id]?.() ?? themeSet(id));
    all = [
      ...sets.flatMap(({ own, variations }) => [...own, ...variations]),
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
