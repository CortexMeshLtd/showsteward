import type { NowPlayingAt, NowPlayingOnStream } from "@showsteward/protocol";
import type { LookNow } from "../look-now.js";

export const nowPlayingNow = (
  playing: NowPlayingOnStream,
  textSize: number,
  { side, edge, leaving }: NowPlayingAt & { readonly leaving: boolean },
): LookNow => ({
  texts: { title: playing.title, artist: playing.artist, requested: playing.requested, cover: "" },
  pieces: { cover: playing.art && playing.artwork ? [{ text: "", picture: playing.artwork, cover: true }] : [] },
  vars: {},
  classes: [
    ...(leaving ? ["leaving"] : []),
    ...(playing.art ? ["artwork"] : []),
    ...(playing.test ? ["test"] : []),
    ...(side === "left" ? ["at-left"] : side === "right" ? ["at-right"] : []),
    ...(edge === "top" ? ["at-top"] : []),
  ],
  newness: playing.id,
  size: textSize === 100 ? null : textSize / 100,
  align: side === "centre" ? "center" : side,
  part: "now-playing",
});
