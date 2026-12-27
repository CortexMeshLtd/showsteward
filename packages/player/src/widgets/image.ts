/**
 * The image widget (O-07): a picture from the media library, on the look's card with an optional
 * label under it, or on its own (frame off), for a logo or a sticker.
 *
 * The file comes from the asset store, as animations' pictures do (/assets/<id>). A picture that
 * will not load, or no picture chosen, shows nothing rather than a broken image.
 *
 * Props:
 *   asset   the picture's asset id in the media library; "" or absent shows nothing
 *   label   text under the picture, up to 60 characters, default none
 *   frame   on the look's card (default true), or the picture alone
 *   align   "left", "center" (default) or "right"
 *   look    "marquee" (default), "clean", "neon" or "cosy"
 */
import { assetIdSchema, fail, ok, type Result } from "@showsteward/protocol";
import { pageAssets } from "../animation/render.js";
import { buildCard, parseCardProps, type CardProps } from "./card.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface ImageProps extends CardProps {
  readonly asset: string;
  readonly frame: boolean;
}

export function parseImageProps(raw: RawProps): Result<ImageProps> {
  const card = parseCardProps(raw, { label: "", align: "center" });
  if (!card.ok) return card;
  const asset = raw.asset ?? "";
  if (typeof asset !== "string" || (asset !== "" && !assetIdSchema.safeParse(asset).success)) return fail("asset must be a picture in the media library");
  const frame = raw.frame ?? true;
  if (typeof frame !== "boolean") return fail("frame must be true or false");
  return ok({ ...card.value, asset, frame });
}

function mountImage(ctx: WidgetContext, first: ImageProps) {
  const doc = ctx.element.ownerDocument;
  const parts = buildCard(ctx.element, "image");
  const img = doc.createElement("img");
  img.className = "ss-image__img";
  img.alt = "";
  img.decoding = "async";
  img.draggable = false;
  // The label sits under the picture.
  parts.card.prepend(img);
  let failed = false;
  /** The asset the picture was last asked for (img.src reads back as a whole address). */
  let shown = "";
  img.addEventListener("error", () => {
    failed = true;
    parts.card.hidden = true;
  });

  const show = (p: ImageProps) => {
    parts.show(p);
    ctx.element.dataset.frame = p.frame ? "on" : "off";
    if (p.asset !== shown) {
      shown = p.asset;
      failed = false;
      if (p.asset !== "") img.src = pageAssets(p.asset) ?? "";
    }
    parts.card.hidden = p.asset === "" || failed;
  };
  show(first);
  return { update: show };
}

export const image: WidgetDefinition<ImageProps> = {
  type: "image",
  props: parseImageProps,
  mount: mountImage,
};
