/**
 * LIGHT5-3: the lights a step is to put back later, kept on disk as well as in memory, so a put back that falls while
 * the bridge or Home Assistant isn't answering, or while ShowSteward is closed or has crashed, is done when they
 * answer again. Each module writes its own half and reads it once when it starts.
 *
 * About this PC only: never exported, and a set-up file or a backup never changes it.
 */
import { LIGHTS_LIMITS } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** A Hue light as it was before a step, as `restoreBody` sends it back. */
export interface KeptHueLight {
  id: string;
  on: boolean;
  brightness: number | null;
  xy: { x: number; y: number } | null;
  mirek: number | null;
}

export interface KeptHuePutBack {
  /** When it is due, in milliseconds since 1970. */
  due: number;
  lights: KeptHueLight[];
  /** The room's scene that was showing, turned on again for the lights it covers. */
  scene: { id: string; action: "active" | "dynamic_palette"; lights: string[] } | null;
}

export interface KeptHaPutBack {
  due: number;
  /** Home Assistant's snapshot scenes ("scene.showsteward_putback_…"), turned on and then deleted. */
  scenes: string[];
  entities: string[];
}

export interface LightsPutBack {
  hue: KeptHuePutBack[];
  homeAssistant: KeptHaPutBack[];
}

export const LIGHTS_PUT_BACK_DEFAULTS: LightsPutBack = { hue: [], homeAssistant: [] };

/** At most this many waiting of each kind are kept; more is a fault, and the oldest are dropped. */
const MAX_KEPT = 200;
/** One older than this is dropped unread: whatever it would put back has long been changed by hand. */
export const PUT_BACK_STALE_MS = 24 * 60 * 60 * 1000;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const id = (v: unknown): string | null => (typeof v === "string" && v.length > 0 && v.length <= LIGHTS_LIMITS.id ? v : null);
const hueId = (v: unknown): string | null => {
  const s = id(v);
  return s !== null && /^[A-Za-z0-9-]+$/.test(s) ? s : null;
};
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const time = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const ids = (v: unknown, of: (x: unknown) => string | null): string[] =>
  list(v)
    .map(of)
    .filter((x): x is string => x !== null)
    .slice(0, MAX_KEPT);

function hueLightOf(v: unknown): KeptHueLight | null {
  const l = obj(v);
  const lightId = hueId(l?.id);
  if (!l || lightId === null) return null;
  const xy = obj(l.xy);
  const x = num(xy?.x);
  const y = num(xy?.y);
  return { id: lightId, on: l.on === true, brightness: num(l.brightness), xy: x !== null && y !== null ? { x, y } : null, mirek: num(l.mirek) };
}

function hueOf(v: unknown): KeptHuePutBack | null {
  const p = obj(v);
  const due = time(p?.due);
  if (!p || due === null) return null;
  const lights = list(p.lights)
    .map(hueLightOf)
    .filter((l): l is KeptHueLight => l !== null)
    .slice(0, MAX_KEPT);
  const s = obj(p.scene);
  const sceneId = hueId(s?.id);
  const scene =
    s && sceneId
      ? { id: sceneId, action: s.action === "dynamic_palette" ? ("dynamic_palette" as const) : ("active" as const), lights: ids(s.lights, hueId) }
      : null;
  return lights.length > 0 || scene ? { due, lights, scene } : null;
}

function haOf(v: unknown): KeptHaPutBack | null {
  const p = obj(v);
  const due = time(p?.due);
  if (!p || due === null) return null;
  const scenes = ids(p.scenes, (x) => {
    const s = id(x);
    return s !== null && /^scene\.showsteward_putback_[a-z0-9_]+$/.test(s) ? s : null;
  });
  return scenes.length > 0 ? { due, scenes, entities: ids(p.entities, id) } : null;
}

export const lightsPutBackArea = defineArea<LightsPutBack>({
  name: "lights-put-back",
  version: 1,
  defaults: LIGHTS_PUT_BACK_DEFAULTS,
  parse(data) {
    const d = obj(data);
    if (!d) throw new Error("lights-put-back settings must be an object");
    return {
      hue: list(d.hue)
        .map(hueOf)
        .filter((p): p is KeptHuePutBack => p !== null)
        .slice(-MAX_KEPT),
      homeAssistant: list(d.homeAssistant)
        .map(haOf)
        .filter((p): p is KeptHaPutBack => p !== null)
        .slice(-MAX_KEPT),
    };
  },
  // What waits to be put back is about this PC now: a set-up file or a backup never changes it.
  keepRunning: (_next, now) => now,
});
