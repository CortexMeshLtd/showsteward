/**
 * The rule editor's words for decision record 63's steps: Philips Hue lights ("hue.lights", S-17-lights) and
 * Home Assistant ("home-assistant.run", S-17-ha), in the group "Lights and other apps" of Add a step (also in a
 * command's, S-13-lights). Kept apart from rule-words.ts, which asks here first for these actions.
 *
 * The params are the protocol's hueStepSchema and haStepSchema; a step is read leniently here (an older or
 * unfinished one still has words), and the Core checks it strictly when it saves.
 */
import {
  HA_ACTION,
  haCanPutBack,
  haStepSchema,
  HUE_ACTION,
  hueStepSchema,
  LIGHT_SWATCHES,
  LIGHT_WHITES,
  type ActionNode,
  type HaStep,
  type HaTarget,
  type HueStep,
  type HueTarget,
  type PutBack,
} from "@showsteward/protocol";

type ActionStep = Extract<ActionNode, { type: "action" }>;

/** The actions this file has words for, in the menu's order. */
export const LIGHTS_ACTIONS: readonly string[] = [HUE_ACTION, HA_ACTION];
export const isLightsAction = (action: string): boolean => LIGHTS_ACTIONS.includes(action);

/** What each step is called: its block's title. */
export const LIGHTS_TITLES: Readonly<Record<string, string>> = { [HUE_ACTION]: "Philips Hue lights", [HA_ACTION]: "Home Assistant" };

/** Why a step can't be chosen in Add a step while its app isn't connected (S-17-lights, S-13-lights). */
export const HUE_NOT_CONNECTED = "Connect your Hue Bridge first, in Integrations.";
export const HA_NOT_CONNECTED = "Connect Home Assistant first, in Integrations.";

/** "Add a step"'s group, drawn after Counters. Web request and Run a program join it (decision record 63). */
export const LIGHTS_HEADING = "Lights and other apps";

export interface LightsMenuItem {
  action: string;
  label: string;
  unavailable?: string;
  isNew: boolean;
}

/**
 * The group's items this file knows, each greyed with its reason when its app isn't connected. `why`: null when
 * the app is connected, otherwise the reason (undefined: not known yet, which is not "connected").
 */
export function lightsMenuItems(installed: ReadonlySet<string>, why: { hue: string | null; ha: string | null }): LightsMenuItem[] {
  const item = (action: string, reason: string | null): LightsMenuItem[] =>
    installed.has(action) ? [{ action, label: LIGHTS_TITLES[action]!, isNew: true, ...(reason ? { unavailable: reason } : {}) }] : [];
  return [...item(HUE_ACTION, why.hue), ...item(HA_ACTION, why.ha)];
}

/** The step's params, read leniently: what can't be read takes the default. */
export function hueParams(params: Record<string, unknown>): HueStep {
  const read = hueStepSchema.safeParse(params);
  if (read.success) return read.data;
  const base = hueStepSchema.parse({});
  const parts = Object.fromEntries(Object.entries(params).filter(([key, value]) => hueStepSchema.safeParse({ [key]: value }).success));
  return { ...base, ...hueStepSchema.parse(parts) };
}

export function haParams(params: Record<string, unknown>): HaStep {
  const read = haStepSchema.safeParse(params);
  if (read.success) return read.data;
  const parts = Object.fromEntries(Object.entries(params).filter(([key, value]) => haStepSchema.safeParse({ [key]: value }).success));
  return haStepSchema.parse(parts);
}

/** "pink" for a drawn swatch or white, else the colour itself ("#12AB34"). */
export function colourName(hex: string): string {
  const known = [...LIGHT_SWATCHES, ...LIGHT_WHITES].find((s) => s.colour.toLowerCase() === hex.toLowerCase());
  return known ? known.name.toLowerCase() : hex.toUpperCase();
}

/** "0.4 seconds", "1 second", "at once". */
export function fadeWords(seconds: number): string {
  if (seconds <= 0) return "at once";
  const n = Math.round(seconds * 10) / 10;
  return `over ${n.toLocaleString("en-GB")} ${n === 1 ? "second" : "seconds"}`;
}

/** "30 seconds", "1 minute". */
export function afterWords(p: Pick<PutBack, "after" | "unit">): string {
  const one = p.unit === "minutes" ? "minute" : "second";
  return `${p.after.toLocaleString("en-GB")} ${p.after === 1 ? one : `${one}s`}`;
}

const putBackLine = (p: PutBack, can = true): string => (can && p.on ? ` · put back after ${afterWords(p)}` : "");

/** The folded line of a Hue step: "Office: pink at 80%, over 0.4 seconds · put back after 30 seconds". */
export function hueStepLine(params: Record<string, unknown>): string {
  const s = hueParams(params);
  if (!s.target) return "No lights chosen yet";
  const where = `${s.target.name}: `;
  switch (s.do) {
    case "on":
      return `${where}turn on, ${fadeWords(s.fadeSeconds)}${putBackLine(s.putBack)}`;
    case "off":
      return `${where}turn off, ${fadeWords(s.fadeSeconds)}${putBackLine(s.putBack)}`;
    case "colour":
      return `${where}${colourName(s.colour)} at ${s.brightness}%, ${fadeWords(s.fadeSeconds)}${putBackLine(s.putBack)}`;
    case "scene":
      return s.scene ? `${where}the ${s.scene.name} scene${putBackLine(s.putBack)}` : `${where}no scene chosen yet`;
    case "flash":
      return `${where}${flashWords(s)}`;
  }
}

function flashWords(s: HueStep): string {
  const time = `for ${s.flash.seconds} ${s.flash.seconds === 1 ? "second" : "seconds"}`;
  const [first = "#ff5ca8", second = first] = s.flash.colours;
  switch (s.flash.how) {
    case "blink":
      return `blink ${time}`;
    case "blink-colour":
      return `blink ${colourName(first)} ${time}`;
    case "swap":
      return `swap ${colourName(first)} and ${colourName(second)} ${time}`;
    case "breathe":
      return "breathe once";
  }
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** "the office lights", or one light by its name. */
function hueWhich(target: HueTarget | HaTarget): string {
  return target.kind === "light" ? lowerFirst(target.name) : `the ${lowerFirst(target.name)} lights`;
}

/** A Hue step in "In plain words": "make the office lights pink at 80% and put them back after 30 seconds". */
export function huePlainWords(params: Record<string, unknown>): string {
  const s = hueParams(params);
  if (!s.target) return "change your Hue lights";
  const which = hueWhich(s.target);
  const back = s.putBack.on ? ` and put them back after ${afterWords(s.putBack)}` : "";
  switch (s.do) {
    case "on":
      return `turn on ${which}${back}`;
    case "off":
      return `turn off ${which}${back}`;
    case "colour":
      return `make ${which} ${colourName(s.colour)} at ${s.brightness}%${back}`;
    case "scene":
      return `set ${which} to the Hue scene “${s.scene?.name ?? ""}”${back}`;
    case "flash": {
      const [first = "#ff5ca8", second = first] = s.flash.colours;
      switch (s.flash.how) {
        case "blink":
          return `blink ${which}`;
        case "blink-colour":
          return `blink ${which} ${colourName(first)}`;
        case "swap":
          return `swap ${which} between ${colourName(first)} and ${colourName(second)}`;
        case "breathe":
          return `make ${which} breathe once`;
      }
    }
  }
}

/** "Fan: Turn on, 60%": an action's name and the first details it is given. */
function actionWords(s: HaStep): string {
  const name = s.action?.name || s.action?.id || "";
  const details = Object.entries(s.data)
    .filter(([, v]) => typeof v === "number" || (typeof v === "string" && v !== ""))
    .slice(0, 2)
    .map(([k, v]) => (typeof v === "number" && /percent|_pct$/.test(k) ? `${v}%` : String(v)));
  return [name, ...details].join(", ");
}

/** The folded line of a Home Assistant step: "Desk fan: Fan: Turn on, 60% · put back after 2 minutes". */
export function haStepLine(params: Record<string, unknown>): string {
  const s = haParams(params);
  const can = haCanPutBack(s);
  switch (s.what) {
    case "lights": {
      if (!s.target) return "No area or light chosen yet";
      const where = `${s.target.name}: `;
      switch (s.do) {
        case "flash":
          return `${where}a ${s.flash} flash`;
        case "on":
          return `${where}turn on, ${fadeWords(s.fadeSeconds)}${putBackLine(s.putBack, can)}`;
        case "off":
          return `${where}turn off, ${fadeWords(s.fadeSeconds)}${putBackLine(s.putBack, can)}`;
        case "colour":
          return `${where}${colourName(s.colour)} at ${s.brightness}%, ${fadeWords(s.fadeSeconds)}${putBackLine(s.putBack, can)}`;
      }
      break;
    }
    case "scene":
      return s.scene ? `Turn on the scene “${s.scene.name}” · ${fadeWords(s.fadeSeconds)}` : "No scene chosen yet";
    case "script":
      return s.script ? `The script ${s.script.name}` : "No script chosen yet";
    case "action": {
      if (!s.action) return "No action chosen yet";
      const who = s.targets.map((t) => t.name || t.id).join(", ");
      return `${who ? `${who}: ` : ""}${actionWords(s)}${putBackLine(s.putBack, can)}`;
    }
  }
  return "";
}

/** A Home Assistant step in "In plain words". */
export function haPlainWords(params: Record<string, unknown>): string {
  const s = haParams(params);
  const putBack = (them: boolean): string => (haCanPutBack(s) && s.putBack.on ? ` and put ${them ? "them" : "it"} back after ${afterWords(s.putBack)}` : "");
  switch (s.what) {
    case "lights": {
      if (!s.target) return "change your Home Assistant lights";
      const which = hueWhich(s.target);
      const back = putBack(s.target.kind === "area");
      switch (s.do) {
        case "flash":
          return `flash ${which}`;
        case "on":
          return `turn on ${which}${back}`;
        case "off":
          return `turn off ${which}${back}`;
        case "colour":
          return `make ${which} ${colourName(s.colour)} at ${s.brightness}%${back}`;
      }
      break;
    }
    case "scene":
      return `turn on the Home Assistant scene “${s.scene?.name ?? ""}”`;
    case "script":
      return `run the Home Assistant script “${s.script?.name ?? ""}”`;
    case "action":
      return `run the Home Assistant action “${s.action?.name || s.action?.id || ""}”${putBack(false)}`;
  }
  return "use Home Assistant";
}

/** A step's title. Null for other actions. */
export function lightsStepTitle(node: ActionStep): string | null {
  return LIGHTS_TITLES[node.action] ?? null;
}

/** A step's line under its title; undefined for other actions. */
export function lightsStepDetail(node: ActionStep): string | undefined {
  if (node.action === HUE_ACTION) return hueStepLine(node.params);
  if (node.action === HA_ACTION) return haStepLine(node.params);
  return undefined;
}

/** The step in "In plain words"; undefined for other actions. */
export function lightsPlainWords(node: ActionNode): string | undefined {
  if (node.type !== "action") return undefined;
  if (node.action === HUE_ACTION) return huePlainWords(node.params);
  if (node.action === HA_ACTION) return haPlainWords(node.params);
  return undefined;
}

/** What a new step starts with: the first room, or area or light, the app lists. */
export function lightsNewParams(action: string, start: { hueTarget?: HueTarget | null; haTarget?: HaTarget | null }): Record<string, unknown> | undefined {
  if (action === HUE_ACTION) return { ...hueStepSchema.parse({}), target: start.hueTarget ?? null };
  if (action === HA_ACTION) return { ...haStepSchema.parse({}), what: "lights", target: start.haTarget ?? null };
  return undefined;
}

/** What is missing before the step can run, or null. */
export function lightsActionGap(node: ActionStep): string | null {
  if (node.action === HUE_ACTION) {
    const s = hueParams(node.params);
    if (!s.target) return "Choose the lights.";
    if (s.do === "scene" && s.target.kind === "light") return "A Hue scene is for a room or a zone.";
    if (s.do === "scene" && !s.scene) return "Choose the Hue scene.";
    return null;
  }
  if (node.action === HA_ACTION) {
    const s = haParams(node.params);
    switch (s.what) {
      case "lights":
        return s.target ? null : "Choose an area or a light.";
      case "scene":
        return s.scene ? null : "Choose the scene.";
      case "script":
        return s.script ? null : "Choose the script.";
      case "action":
        return s.action ? null : "Choose the action.";
    }
  }
  return null;
}
