/**
 * What a rule showed, hid or turned on in OBS "for a while" and couldn't put back, as OBS was away when its time was up or
 * when ShowSteward closed (./restores.ts). Read at the next start, and put back once OBS is there.
 *
 * About this PC only: never exported, and a set-up file or a backup never changes it.
 */
import { defineArea } from "../settings/index.js";

/** A source in a scene, or a filter on a source. */
export type PutBackThing =
  | { readonly kind: "item"; readonly sceneUuid: string; readonly sceneItemId: number }
  | { readonly kind: "filter"; readonly source: string; readonly filter: string };

export interface KeptPutBack {
  readonly what: PutBackThing;
  /** Showing or on (true), as it was before. */
  readonly to: boolean;
  /** When it was to be put back, or ShowSteward closed, in milliseconds since 1970. */
  readonly at: number;
}

/** At most this many are kept; more is a fault, and the oldest are dropped. */
const MAX_KEPT = 200;
/** OBS allows longer names, but the rules' own go no further. */
const MAX_NAME = 256;

const name = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= MAX_NAME;
const whole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

function thingOf(v: unknown): PutBackThing | null {
  const t = (v ?? {}) as Record<string, unknown>;
  if (t.kind === "item" && name(t.sceneUuid) && whole(t.sceneItemId)) return { kind: "item", sceneUuid: t.sceneUuid, sceneItemId: t.sceneItemId };
  if (t.kind === "filter" && name(t.source) && name(t.filter)) return { kind: "filter", source: t.source, filter: t.filter };
  return null;
}

function keptOf(v: unknown): KeptPutBack[] {
  const k = (v ?? {}) as Record<string, unknown>;
  const what = thingOf(k.what);
  return what && typeof k.to === "boolean" && whole(k.at) ? [{ what, to: k.to, at: k.at }] : [];
}

export const obsPutBackArea = defineArea<{ waiting: readonly KeptPutBack[] }>({
  name: "obs-put-back",
  version: 1,
  defaults: { waiting: [] },
  parse(data) {
    const { waiting } = (data ?? {}) as Record<string, unknown>;
    return { waiting: (Array.isArray(waiting) ? waiting : []).flatMap(keptOf).slice(-MAX_KEPT) };
  },
  // What waits to be put back is about this PC now: a set-up file or a backup never changes it.
  keepRunning: (_next, now) => now,
});
