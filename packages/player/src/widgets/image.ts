/**
 * The image widget (O-07): a picture from the media library, on the look's card with an optional
 * label under it, or on its own (frame off), for a logo or a sticker.
 *
 * The file comes from the asset store, as animations' pictures do (/assets/<id>). A picture that
 * will not load, or no picture chosen, shows nothing rather than a broken image. The theme's HTML says where it goes, or the
 * streamer's own (decision 96), as {picture}.
 *
 * Props:
 *   asset   the picture's asset id in the media library; "" or absent shows nothing
 *   label   text under the picture, up to 60 characters, default none
 *   frame   on the look's card (default true), or the picture alone
 *   align   "left", "center" (default) or "right"
 *   sample  the Studio's previews only: a made-up picture where none is chosen. The Core never sends it
 *   look    "marquee" (default), "clean", "neon" or "cosy"
 */
import { assetIdSchema, fail, ok, type LookPiece, type Result } from "@showsteward/protocol";
import { pageAssets } from "../animation/assets.js";
import { SAMPLE_PICTURE } from "../looks/drawings.js";
import type { LookNow } from "../looks/look-now.js";
import { parseCardProps, type CardProps } from "./card.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface ImageProps extends CardProps {
  readonly asset: string;
  readonly frame: boolean;
  readonly sample: LookPiece | null;
}

/** Nothing stands in for either: a picture with no words isn't there at all. */
const SAMPLE: LookPiece = { text: "", picture: SAMPLE_PICTURE, alone: true };
function pictureOf(asset: string): LookPiece | null {
  const picture = pageAssets(asset);
  return picture === null ? null : { text: "", picture, alone: true, own: true };
}

export function parseImageProps(raw: RawProps): Result<ImageProps> {
  const card = parseCardProps(raw, { label: "", align: "center" });
  if (!card.ok) return card;
  const asset = raw.asset ?? "";
  if (typeof asset !== "string" || (asset !== "" && !assetIdSchema.safeParse(asset).success)) return fail("asset must be a picture in the media library");
  const frame = raw.frame ?? true;
  if (typeof frame !== "boolean") return fail("frame must be true or false");
  return ok({ ...card.value, asset, frame, sample: raw.sample === true ? SAMPLE : null });
}

export function imageNow({ asset, sample, label, frame, align }: ImageProps, failed = false): LookNow | null {
  const picture = asset === "" ? sample : failed ? null : pictureOf(asset);
  if (!picture) return null;
  return { texts: { label }, pieces: { picture: [picture] }, vars: {}, classes: frame ? ["framed"] : [], newness: null, size: null, align };
}

function mountImage(ctx: WidgetContext, first: ImageProps) {
  let props = first;
  const probe = ctx.element.ownerDocument.createElement("img");
  let failed = false;
  /** The picture that was last tried (src reads back as a whole address). */
  let tried = "";
  probe.addEventListener("error", () => {
    failed = true;
    ctx.listsChanged();
  });

  const update = (p: ImageProps): void => {
    props = p;
    if (p.asset === tried) return;
    tried = p.asset;
    failed = false;
    if (p.asset !== "") probe.src = pageAssets(p.asset) ?? "";
  };
  update(first);
  return { update, shows: () => imageNow(props, failed) };
}

export const image: WidgetDefinition<ImageProps> = {
  type: "image",
  props: parseImageProps,
  mount: mountImage,
};
