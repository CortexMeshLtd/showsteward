/**
 * Reading a Hue Bridge's rooms, zones, lights and scenes (CLIP v2) into what the page and the step need, and the
 * state of each light for putting it back. Read strictly: an entry without an id or a name is left out.
 */
import type { HueLight, HueLists, HueRoom } from "@showsteward/protocol";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max = 200): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The `data` of a CLIP v2 answer. */
export const dataOf = (json: unknown): Obj[] =>
  arr(obj(json)?.data)
    .map(obj)
    .filter((o): o is Obj => o !== null);

const nameOf = (o: Obj): string | null => str(obj(o.metadata)?.name, 100);
const refs = (v: unknown, rtype: string): string[] =>
  arr(v)
    .map(obj)
    .filter((r): r is Obj => r !== null && r.rtype === rtype)
    .map((r) => str(r.rid))
    .filter((id): id is string => id !== null);

/** How a light is now: on, brightness, and its colour as xy or as a white (mirek). */
export interface LightNow {
  on: boolean;
  brightness: number | null;
  xy: { x: number; y: number } | null;
  /** A white, when the light is showing one (`mirek_valid`). */
  mirek: number | null;
}

export function lightNowOf(o: Obj): LightNow {
  const xyObj = obj(obj(o.color)?.xy);
  const ct = obj(o.color_temperature);
  const x = num(xyObj?.x);
  const y = num(xyObj?.y);
  const mirekValid = ct?.mirek_valid === true;
  return {
    on: obj(o.on)?.on === true,
    brightness: num(obj(o.dimming)?.brightness),
    xy: x !== null && y !== null && !mirekValid ? { x, y } : null,
    mirek: mirekValid ? num(ct?.mirek) : null,
  };
}

/** What the page lists, and what only the step needs: each room's lights and each light's range of whites. */
export interface ReadLists {
  lists: HueLists;
  /** A light's warmest and coolest whites (mirek). */
  mirek: Map<string, { min: number; max: number }>;
}

/** The lists from the five answers: room, zone, light, scene, device. */
export function listsOf(answers: { room: unknown; zone: unknown; light: unknown; scene: unknown; device: unknown }): ReadLists {
  const deviceLights = new Map<string, string[]>();
  for (const d of dataOf(answers.device)) {
    const id = str(d.id);
    if (id) deviceLights.set(id, refs(d.services, "light"));
  }
  const lights: HueLight[] = [];
  const mirek = new Map<string, { min: number; max: number }>();
  for (const l of dataOf(answers.light)) {
    const id = str(l.id);
    const name = nameOf(l);
    if (!id || !name) continue;
    const ct = obj(l.color_temperature);
    const schema = obj(ct?.mirek_schema);
    const min = num(schema?.mirek_minimum);
    const max = num(schema?.mirek_maximum);
    if (ct) mirek.set(id, { min: min ?? 153, max: max ?? 500 });
    const signals = arr(obj(l.signaling)?.signal_values)
      .map((s) => str(s, 40))
      .filter((s): s is string => s !== null)
      .slice(0, 10);
    lights.push({ id, name, colour: obj(l.color) !== null, whites: ct !== null, signals });
  }
  const known = new Set(lights.map((l) => l.id));
  const group = (o: Obj, children: string[]): HueRoom | null => {
    const id = str(o.id);
    const name = nameOf(o);
    if (!id || !name) return null;
    return { id, name, groupedLight: refs(o.services, "grouped_light")[0] ?? null, lights: [...new Set(children.filter((c) => known.has(c)))].slice(0, 200) };
  };
  const rooms = dataOf(answers.room)
    .map((r) =>
      group(
        r,
        refs(r.children, "device").flatMap((d) => deviceLights.get(d) ?? []),
      ),
    )
    .filter((r): r is HueRoom => r !== null);
  const zones = dataOf(answers.zone)
    .map((z) => group(z, [...refs(z.children, "light"), ...refs(z.children, "device").flatMap((d) => deviceLights.get(d) ?? [])]))
    .filter((z): z is HueRoom => z !== null);
  const scenes = dataOf(answers.scene)
    .map((s) => {
      const id = str(s.id);
      const name = nameOf(s);
      const g = str(obj(s.group)?.rid);
      return id && name && g ? { id, name, group: g } : null;
    })
    .filter((s): s is { id: string; name: string; group: string } => s !== null);
  const byName = <T extends { name: string }>(a: T, b: T): number => a.name.localeCompare(b.name, "en-GB");
  return {
    lists: {
      rooms: rooms.slice(0, 200),
      zones: zones.slice(0, 200),
      lights: lights.sort(byName).slice(0, 500),
      scenes: scenes.sort(byName).slice(0, 1000),
    },
    mirek,
  };
}

/** A scene that a room or zone is showing now, and how it was started. */
export interface ActiveScene {
  id: string;
  action: "active" | "dynamic_palette";
  /** The lights it sets. */
  lights: Set<string>;
}

/** The scene `group` is showing, from a GET of /resource/scene; null when none is. */
export function activeSceneOf(scenes: unknown, group: string): ActiveScene | null {
  for (const s of dataOf(scenes)) {
    if (str(obj(s.group)?.rid) !== group) continue;
    const active = obj(s.status)?.active;
    if (active !== "static" && active !== "dynamic_palette") continue;
    const id = str(s.id);
    if (!id) continue;
    const lights = new Set(
      arr(s.actions)
        .map((a) => str(obj(obj(a)?.target)?.rid))
        .filter((r): r is string => r !== null),
    );
    return { id, action: active === "dynamic_palette" ? "dynamic_palette" : "active", lights };
  }
  return null;
}
