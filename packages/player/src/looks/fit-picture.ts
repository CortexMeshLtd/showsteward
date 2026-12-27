/** A track's cover made small enough for a look's frame, which takes nothing over LOOK_PICTURE_LIMITS. */
import { LOOK_PICTURE_LIMITS } from "@showsteward/protocol";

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
