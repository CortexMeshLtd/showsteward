/** A track's cover made small enough for a look's frame, which takes nothing over LOOK_PICTURE_LIMITS. */
import { LOOK_PICTURE_LIMITS } from "@showsteward/protocol";
import type { OwnPicture } from "./pictures.js";

/** More than this, in px along a side, isn't read at all: a small file can hold a huge picture. */
const MOST_PX = 8_192;

export async function fitPicture(win: Window, picture: Blob): Promise<Blob | null> {
  const address = URL.createObjectURL(picture);
  try {
    // Its size is known before any of it is drawn.
    const img = win.document.createElement("img");
    await new Promise<void>((done, not) => {
      img.addEventListener("load", () => done());
      img.addEventListener("error", () => not(new Error("not a picture")));
      img.src = address;
    });
    const { naturalWidth: width, naturalHeight: height } = img;
    const { px, bytes } = LOOK_PICTURE_LIMITS;
    if (width === 0 || height === 0 || Math.max(width, height) > MOST_PX) return null;
    if (Math.max(width, height) <= px && picture.size <= bytes) return picture;
    const scale = Math.min(1, px / Math.max(width, height));
    const canvas = win.document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    // As a WebP, which keeps what is see-through.
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/webp", 0.9));
    return small && small.size <= bytes ? small : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** An SVG is drawn at this many times its own size, so it stays sharp where the HTML makes it bigger. */
const SVG_DENSITY = 3;
const SVG_MOST_PX = 4_096;

/** The image widget's own file for a look's frame: as it is, or for an SVG, which a frame is never given, a picture of it. */
export async function readOwnPicture(win: Window, file: Blob): Promise<OwnPicture | null> {
  if (file.type !== "image/svg+xml") return { blob: file };
  const address = URL.createObjectURL(file);
  try {
    const img = win.document.createElement("img");
    img.src = address;
    await img.decode();
    const { naturalWidth: width, naturalHeight: height } = img;
    if (width === 0 || height === 0) return null;
    const density = Math.min(SVG_DENSITY, SVG_MOST_PX / Math.max(width, height));
    const canvas = win.document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * density));
    canvas.height = Math.max(1, Math.round(height * density));
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    return blob && { blob, density };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(address);
  }
}
