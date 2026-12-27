/**
 * S-A03's Fonts tab lists, after the font files, the fonts on this computer that the streamer's own
 * animations are written in ("Segoe UI · On this computer · not included when you share"). They are
 * not files in the media library, so they are found by reading those animations (`animations.list`,
 * then `animations.get` for each), each time the tab is opened.
 */
import { useEffect, useState } from "react";
import type { AnimationDocument } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../../../bridge/api.js";
import { systemFontsUsed } from "./media-format.js";

export type SystemFont = ReturnType<typeof systemFontsUsed>[number];

/** Animations read at once. */
const AT_ONCE = 8;

async function readSystemFonts(bridge: ShowStewardBridge): Promise<SystemFont[]> {
  const list = await bridge.request("animations.list", {});
  const own = list.animations.filter((a) => !a.builtIn);
  const docs: AnimationDocument[] = [];
  for (let i = 0; i < own.length; i += AT_ONCE) {
    const batch = await Promise.all(own.slice(i, i + AT_ONCE).map((a) => bridge.request("animations.get", { id: a.id }).catch(() => null)));
    for (const doc of batch) if (doc) docs.push(doc);
  }
  return systemFontsUsed(docs);
}

/** The system fonts the streamer's own animations use; null until read (or while `active` is false and they never were). */
export function useSystemFonts(bridge: ShowStewardBridge, active: boolean): SystemFont[] | null {
  const [fonts, setFonts] = useState<SystemFont[] | null>(null);
  useEffect(() => {
    if (!active) return;
    let current = true;
    readSystemFonts(bridge).then(
      (found) => current && setFonts(found),
      () => current && setFonts((f) => f ?? []),
    );
    return () => {
      current = false;
    };
  }, [bridge, active]);
  return fonts;
}
