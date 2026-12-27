/**
 * Media in the editor and the asset browser (mock-ups S-A03, S-A05, S-A07): the routes between
 * them, which files a picker offers for a layer, the layer a file becomes, and the words of S-A03's
 * Fonts tab. Pure, so it is tested alone.
 */
import {
  ANIMATION_TEMPLATES,
  BUILT_IN_FONTS,
  type AnimationDocument,
  type AnimationEntry,
  type AnimationLayerInput,
  type Asset,
  type AssetKind,
  type FontFaceRef,
} from "@showsteward/protocol";

// ---------- routes ----------

/** S-A07 "Browse assets": the asset browser, remembering the animation it was opened from. */
export const browseAssetsHref = (id: string): string => `#animations/assets/for/${encodeURIComponent(id)}`;

/** The animation the asset browser was opened from (#animations/assets/for/<id>), or null. */
export function assetsForOf(hash: string): string | null {
  const match = /^#animations\/assets\/for\/([^/]+)$/.exec(hash);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
}

/** An animation in the editor: its Simple view, or the Timeline view (S-A02's Blank, and a layer just added). */
export const editorHref = (id: string, view: "simple" | "timeline" = "simple"): string =>
  `#animations/${encodeURIComponent(id)}${view === "timeline" ? "/timeline" : ""}`;

/** Where "Create and open" goes for a template: S-A02's Blank opens straight in the Timeline view. */
export function templateOpensAt(key: string, id: string): string {
  const template = ANIMATION_TEMPLATES.find((t) => t.key === key);
  return editorHref(id, template?.opensIn === "timeline" ? "timeline" : "simple");
}

// ---------- choosing a file for a layer ----------

/** The asset picker's list for a layer kind (S-A07 Image, Video, Sound); null for a kind it cannot offer. */
export function pickerKindOf(kind: AssetKind): "image" | "video" | "sound" | null {
  if (kind === "image" || kind === "animated-image") return "image";
  if (kind === "video" || kind === "sound") return kind;
  return null;
}

/** The streamer's own animations, newest change first: the only ones a file can be added to (built-ins cannot be changed). */
export function ownAnimations(entries: readonly AnimationEntry[]): AnimationEntry[] {
  return entries.filter((e) => !e.builtIn).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

// ---------- fonts (S-A03's Fonts tab) ----------

/** A font family name the document accepts: letters, digits, spaces, "-" and "_", up to 64. */
export function fontFamilyName(name: string): string {
  const base = name
    .replace(/\.(ttf|otf|woff2?)$/i, "")
    .replace(/[^A-Za-z0-9 _-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 64)
    .trim();
  return base || "My font";
}

/** The face a text layer uses for a font file: a built-in font by its id (and whether it is the italic file), or the file itself. */
export function fontFaceOf(asset: Pick<Asset, "id" | "name" | "origin">): { face: FontFaceRef; italic: boolean } {
  for (const font of BUILT_IN_FONTS) {
    if (font.asset === asset.id) return { face: { kind: "built-in", id: font.id as "bungee" | "nunito" }, italic: false };
    if (font.italicAsset === asset.id) return { face: { kind: "built-in", id: font.id as "bungee" | "nunito" }, italic: true };
  }
  return { face: { kind: "asset", asset: asset.id, family: fontFamilyName(asset.name) }, italic: false };
}

/** S-A03's line under a font: where it comes from, its format and size; a font on this computer cannot go with a shared animation (S-A13). */
export function fontLine(font: { origin: "built-in" | "mine" | "system"; format?: string; size?: string }): string {
  if (font.origin === "system") return "On this computer · not included when you share";
  return [font.origin === "built-in" ? "Built-in" : "Mine", font.format, font.size].filter(Boolean).join(" · ");
}

/** The text S-A03 shows each font in. */
export const FONT_SAMPLE = "mossy_owl just followed";

/** The system fonts the streamer's own animations use, with the animations that use each, by name. */
export function systemFontsUsed(
  docs: readonly Pick<AnimationDocument, "id" | "name" | "layers">[],
): { family: string; uses: { id: string; name: string }[] }[] {
  const found = new Map<string, Map<string, string>>();
  const visit = (layers: AnimationDocument["layers"], doc: Pick<AnimationDocument, "id" | "name">): void => {
    for (const layer of layers) {
      if (layer.type === "group") visit(layer.children, doc);
      else if (layer.type === "text" && layer.font.face.kind === "system") {
        const uses = found.get(layer.font.face.family) ?? new Map<string, string>();
        uses.set(doc.id, doc.name);
        found.set(layer.font.face.family, uses);
      }
    }
  };
  for (const doc of docs) visit(doc.layers, doc);
  return [...found.entries()]
    .map(([family, uses]) => ({ family, uses: [...uses.entries()].map(([id, name]) => ({ id, name })) }))
    .sort((a, b) => a.family.localeCompare(b.family));
}

// ---------- the layer a file becomes ----------

/** A font becomes a text layer written in it (S-A03 "Add to an animation" on a font), centred, with {user}. */
export function fontTextLayer(doc: Pick<AnimationDocument, "stage">, font: { face: FontFaceRef; italic: boolean; name: string }): AnimationLayerInput {
  return {
    type: "text",
    id: "text",
    name: font.name.slice(0, 80) || "Text",
    x: doc.stage.width / 2,
    y: doc.stage.height / 2,
    width: Math.round(doc.stage.width * 0.6),
    height: 160,
    text: "{user}",
    font: { face: font.face, size: 96, weight: font.face.kind === "built-in" && font.face.id === "bungee" ? 400 : 700, italic: font.italic },
  };
}

/** The name a new animation made round a file starts with: "channel-logo.png" becomes "channel-logo". */
export function animationNameFor(fileName: string): string {
  const base = fileName.replace(/\.[A-Za-z0-9]{2,5}$/, "").trim();
  return (base || "My animation").slice(0, 80);
}
