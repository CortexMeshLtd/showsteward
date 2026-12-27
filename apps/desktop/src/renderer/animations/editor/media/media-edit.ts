/**
 * S-A03 "Add to an animation": puts a file into one of the streamer's own animations as a new layer
 * (in front of the others, as S-A07's "Add a layer" does), or makes a new animation round it from
 * S-A02's Blank. Uses the editor's own commands and the player's templates, so it is loaded on
 * demand: the asset browser does not carry the player until a file is added.
 */
import { TEMPLATE_STAGES, type AnimationDocument, type AnimationLayerInput, type Asset } from "@showsteward/protocol";
import { templateDocument, videoTemplateLength } from "@showsteward/player";
import { addLayer, newAssetLayer } from "../editor-commands.js";
import { fontFaceOf, fontTextLayer } from "./media-format.js";

/** What can be added: a file in the media library, or a font on this computer that an animation already uses. */
export type AddedThing = { kind: "asset"; asset: Asset } | { kind: "system-font"; family: string };

/** The layer a file becomes in this document. */
export function layerFor(doc: AnimationDocument, thing: AddedThing): AnimationLayerInput {
  if (thing.kind === "system-font") return fontTextLayer(doc, { face: { kind: "system", family: thing.family }, italic: false, name: thing.family });
  const { asset } = thing;
  if (asset.kind === "font") return fontTextLayer(doc, { ...fontFaceOf(asset), name: asset.name.replace(/\.(ttf|otf|woff2?)$/i, "") });
  return newAssetLayer(doc, asset);
}

/** The document with the file added in front; null when it has no room (40 layers). */
export function withLayer(doc: AnimationDocument, thing: AddedThing): AnimationDocument | null {
  const result = addLayer(layerFor(doc, thing), null).run(doc);
  if (!result) return null;
  return "doc" in result ? result.doc : result;
}

/** A new animation (S-A02's Blank, 1920 × 1080) with only this file in it; a video's animation is as long as the video. */
export function newAnimationWith(thing: AddedThing, options: { id: string; name: string }): AnimationDocument {
  const blank = templateDocument("blank", { id: options.id, name: options.name, stage: TEMPLATE_STAGES[0] });
  const video = thing.kind === "asset" && thing.asset.kind === "video" ? thing.asset.durationMs : null;
  const doc = video ? { ...blank, durationMs: videoTemplateLength(video) } : blank;
  return withLayer(doc, thing) ?? doc;
}
