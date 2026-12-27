/**
 * What the rules can use from Home Assistant (S-54 "What your rules can use"): areas, lights, scenes, scripts, every
 * entity (for Any action's target) and the actions with their details, read with the WebSocket API. Only what the
 * Home Assistant user can see. The area list is open to any signed-in user, not only an admin (research 19); it is
 * still read so that a refusal lists lights one by one instead of failing.
 */
import type { HaAction, HaEntity, HaField, HaLists } from "@showsteward/protocol";
import { LIGHTS_LIMITS } from "@showsteward/protocol";
import { HaRefusal, type HaLink } from "./ws-link.js";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const byName = <T extends { name: string }>(a: T, b: T): number => a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" });

const COLOUR_MODES = new Set(["hs", "xy", "rgb", "rgbw", "rgbww"]);

/** ShowSteward's own put-back snapshots (home-assistant.ts): never offered as a scene or a target. */
export const PUT_BACK_PREFIX = "scene.showsteward_putback_";

/** The lists, which lights are in each area (for putting an area back), and every entity (for Any action). */
export interface ReadLists {
  lists: HaLists;
  areaLights: Map<string, string[]>;
  services: Obj;
  entities: HaEntity[];
  /** ShowSteward's put-back snapshots Home Assistant still has: a restart or a reload of scenes loses them. */
  snapshots: Set<string>;
}

/** A command Home Assistant may refuse: null instead of failing the whole read. */
async function maybe<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (err) {
    if (err instanceof HaRefusal) return null;
    throw err;
  }
}

export async function readLists(link: HaLink): Promise<ReadLists> {
  const states = await link.call<unknown>({ type: "get_states" });
  const services = obj(await link.call<unknown>({ type: "get_services" })) ?? {};
  const registry = obj(await maybe(link.call<unknown>({ type: "config/entity_registry/list_for_display" })));
  const devices = await maybe(link.call<unknown>({ type: "config/device_registry/list" }));
  const areasRead = await maybe(link.call<unknown>({ type: "config/area_registry/list" }));

  const deviceArea = new Map<string, string>();
  if (Array.isArray(devices))
    for (const d of devices) {
      const o = obj(d);
      if (o && str(o.id) && str(o.area_id)) deviceArea.set(str(o.id), str(o.area_id));
    }
  const entityArea = new Map<string, string>();
  if (registry && Array.isArray(registry.entities))
    for (const e of registry.entities) {
      const o = obj(e);
      const id = o ? str(o.ei) : "";
      if (!id) continue;
      const area = str(o!.ai) || deviceArea.get(str(o!.di)) || "";
      if (area) entityArea.set(id, area);
    }

  const lights: HaLists["lights"] = [];
  const scenes: HaLists["scenes"] = [];
  const scripts: HaLists["scripts"] = [];
  const entities: HaEntity[] = [];
  const snapshots = new Set<string>();
  for (const s of Array.isArray(states) ? states : []) {
    const o = obj(s);
    const id = o ? str(o.entity_id) : "";
    if (!id || id.length > LIGHTS_LIMITS.id) continue;
    if (id.startsWith(PUT_BACK_PREFIX)) {
      snapshots.add(id);
      continue;
    }
    const domain = id.slice(0, id.indexOf("."));
    if (!/^[a-z0-9_]+$/.test(domain)) continue;
    const attributes = obj(o!.attributes) ?? {};
    const name = cut(str(attributes.friendly_name) || id, LIGHTS_LIMITS.name);
    entities.push({ id, name, domain });
    if (id.startsWith("light.")) {
      const modes = Array.isArray(attributes.supported_color_modes) ? attributes.supported_color_modes.map(str) : [];
      lights.push({ id, name, area: entityArea.get(id) ?? null, colour: modes.some((m) => COLOUR_MODES.has(m)) });
    } else if (id.startsWith("scene.")) scenes.push({ id, name });
    else if (id.startsWith("script.")) scripts.push({ id, name });
  }

  lights.sort(byName);
  const areaLights = new Map<string, string[]>();
  for (const light of lights) if (light.area) areaLights.set(light.area, [...(areaLights.get(light.area) ?? []), light.id]);
  let areas: HaLists["areas"] = null;
  if (Array.isArray(areasRead)) {
    areas = [];
    for (const a of areasRead) {
      const o = obj(a);
      const id = o ? str(o.area_id) : "";
      if (!id || id.length > LIGHTS_LIMITS.id) continue;
      areas.push({ id, name: cut(str(o!.name) || id, LIGHTS_LIMITS.name), lights: areaLights.get(id)?.length ?? 0 });
    }
    areas.sort(byName);
  }

  let actions = 0;
  for (const domain of Object.values(services)) actions += Object.keys(obj(domain) ?? {}).length;

  return {
    lists: {
      areas: areas?.slice(0, 500) ?? null,
      lights: lights.slice(0, 2000),
      scenes: scenes.sort(byName).slice(0, 2000),
      scripts: scripts.sort(byName).slice(0, 2000),
      actions,
    },
    areaLights,
    services,
    entities: entities.sort(byName).slice(0, 10_000),
    snapshots,
  };
}

const title = (id: string): string => id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function fieldOf(key: string, raw: Obj): HaField {
  const selector = obj(raw.selector) ?? {};
  const kindKey = Object.keys(selector)[0] ?? "";
  const options = obj(selector[kindKey]) ?? {};
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  let kind: HaField["kind"] = "other";
  let list: HaField["options"] = [];
  if (kindKey === "number") kind = "number";
  else if (kindKey === "boolean") kind = "boolean";
  else if (kindKey === "text") kind = "text";
  else if (kindKey === "select" && Array.isArray(options.options)) {
    kind = "select";
    list = options.options
      .map((o) => {
        if (typeof o === "string") return { value: cut(o, 200), label: cut(o, 200) };
        const p = obj(o);
        return p && typeof p.value === "string" ? { value: cut(p.value, 200), label: cut(str(p.label) || p.value, 200) } : null;
      })
      .filter((o): o is { value: string; label: string } => o !== null)
      .slice(0, 200);
  }
  return {
    key: cut(key, 100),
    name: cut(str(raw.name) || title(key), 200),
    description: cut(str(raw.description), 400),
    required: raw.required === true,
    kind,
    min: kind === "number" ? num(options.min) : null,
    max: kind === "number" ? num(options.max) : null,
    unit: kind === "number" && str(options.unit_of_measurement) ? cut(str(options.unit_of_measurement), 20) : null,
    options: list,
  };
}

/** Every action, sorted by name: "Fan: Turn on" (fan.turn_on), with the details it takes. */
export function actionsOf(services: Obj): HaAction[] {
  const out: HaAction[] = [];
  for (const [domain, list] of Object.entries(services)) {
    for (const [service, about] of Object.entries(obj(list) ?? {})) {
      const a = obj(about) ?? {};
      const fields: HaField[] = [];
      for (const [key, raw] of Object.entries(obj(a.fields) ?? {})) {
        const f = obj(raw);
        if (!f) continue;
        // A group of advanced fields holds its own fields.
        const inner = obj(f.fields);
        if (inner) {
          for (const [k, r] of Object.entries(inner)) {
            const o = obj(r);
            if (o) fields.push(fieldOf(k, o));
          }
        } else fields.push(fieldOf(key, f));
      }
      out.push({
        id: cut(`${domain}.${service}`, 200),
        name: cut(`${title(domain)}: ${str(a.name) || title(service)}`, 300),
        description: cut(str(a.description), 400),
        target: obj(a.target) !== null,
        fields: fields.slice(0, 100),
      });
    }
  }
  return out.sort(byName).slice(0, 5000);
}
