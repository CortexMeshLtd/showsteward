/** A font file of the media library, or one that comes with ShowSteward, shown in the window as it is on stream. */
import { builtInFont, type FontFaceRef } from "@showsteward/protocol";

/** A font file's family name for the document, from its name in the media library: "BlockyCraft.ttf" -> "BlockyCraft". */
export function assetFamily(name: string): string {
  const base = name.replace(/\.(ttf|otf|woff2?)$/i, "");
  const clean = base
    .replace(/[^A-Za-z0-9 _-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 64)
    .trim();
  return clean === "" ? "My font" : clean;
}

const loaded = new Set<string>();

/** Loads a built-in or own font's file into this window under the name the player uses, so `fontFamilies(face)` shows it. */
export function loadFace(face: FontFaceRef): void {
  if (face.kind === "system" || typeof FontFace === "undefined") return;
  const font = face.kind === "built-in" ? builtInFont(face.id) : null;
  const asset = face.kind === "asset" ? face.asset : font?.asset;
  if (!asset || loaded.has(asset)) return;
  loaded.add(asset);
  const alias = face.kind === "asset" ? `ss-font-${face.asset}` : `ss-builtin-${face.id}`;
  const [low, high] = font?.weightRange ?? [400, 400];
  const descriptors = font ? { weight: low === high ? String(low) : `${low} ${high}`, style: "normal" } : {};
  const loading = new FontFace(alias, `url("/assets/${encodeURIComponent(asset)}")`, descriptors);
  document.fonts.add(loading);
  loading.load().catch(() => {
    // The name in the menu is then shown in the next font in its list, and the file is asked for
    // again the next time the menu shows it.
    loaded.delete(asset);
    document.fonts.delete(loading);
  });
}
