/**
 * The fonts an animation's CSS names, on the page it is drawn on: ShowSteward's own by their family's name ("Bungee",
 * "Nunito"). A theme's come with its style (../looks/page-look.ts), and a file of the streamer's own is in the CSS itself.
 */
import { BUILT_IN_FONTS } from "@showsteward/protocol";
import type { AssetResolver } from "./assets.js";

const asked = new WeakMap<Document, Set<string>>();

/** Each is fetched only when there are words in it to draw. */
export function addNamedFonts(doc: Document, css: string, address: AssetResolver): void {
  const { FontFace } = (doc.defaultView ?? {}) as Partial<typeof globalThis>;
  if (!FontFace) return;
  let known = asked.get(doc);
  if (!known) asked.set(doc, (known = new Set()));
  for (const { id, family, asset, italicAsset, weightRange } of BUILT_IN_FONTS) {
    if (known.has(id) || !new RegExp(`\\b${family}\\b`, "i").test(css)) continue;
    known.add(id);
    for (const [file, style] of [
      [asset, "normal"],
      [italicAsset, "italic"],
    ] as const) {
      const url = file === null ? null : address(file);
      if (url === null) continue;
      doc.fonts.add(new FontFace(family, `url("${url}")`, { weight: weightRange.join(" "), style }));
    }
  }
}

/** Those the words that are laid out now wait for: whether all of them came. Null: they wait for none. */
export function fontsComing(doc: Document): Promise<boolean> | null {
  const coming = [...doc.fonts].filter((font) => font.status === "loading");
  return coming.length === 0 ? null : Promise.allSettled(coming.map((font) => font.loaded)).then((all) => all.every((one) => one.status === "fulfilled"));
}
