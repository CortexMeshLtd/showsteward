/**
 * S-A08 Effects and presets, as data: the movement presets' names and how they sit on a layer, the
 * commands that put them on, change and take them off, the layer's glow, the particle settings, and
 * the words for the flashing check. Pure, so it is tested alone. The Simple view's Entrance and Exit
 * (S-A05, editor-simple.ts) use the same names and the same commands, so the two never disagree.
 *
 *   A preset is keyframes made for you (presets.ts in the player): putting one on writes ordinary
 *   keyframes into the layer's tracks and records the use in `presets`, so it can still be changed
 *   in the timeline. Changing its length, feel or direction takes its keyframes off and makes them
 *   again; removing it takes them off.
 *
 *   Where each sits: an entrance from when the layer appears (or where it was), an exit up to when
 *   it goes (or from the "exit" marker), an emphasis after the entrance. They never overlap or touch,
 *   so taking one off never takes a keyframe another made.
 *
 *   Glow (`glowStyle`): the colour and reach of the layer's glow track, a theme colour or one of
 *   the streamer's own.
 *
 *   Particles: S-A08's settings map one to one onto a particle layer's fields.
 */
import {
  ANIMATION_LIMITS,
  EXIT_MARKER,
  PARTICLE_PRESETS,
  PRESETS_BY_KIND,
  THEME_COLOUR_INFO,
  resolveColour,
  type AnimationDocument,
  type AnimationLayer,
  type Colour,
  type ParticleLayer,
  type ParticlePreset,
  type PresetKind,
  type PresetName,
  type PresetUse,
  type ThemeColourRole,
  type VisualLayer,
} from "@showsteward/protocol";
import { applyPreset, DEFAULT_COUNTS, expandPreset, presetTracks, type FlashCheck, type RestState, type TrackFrame, type Vec } from "@showsteward/player";
import { spell, type IconName } from "@showsteward/ui";
import { addLayer, newParticleLayer, patchDocument, patchLayer } from "../editor-commands.js";
import { findLayer, findPlace, isVisual, layerRows, presetRest, updateLayer, withOneValue } from "../editor-model.js";
import type { CommandResult, EditorCommand } from "../editor-store.js";

// ---------- names ----------

export const KIND_WORDS: Readonly<Record<PresetKind, string>> = { entrance: "Entrance", emphasis: "Emphasis", exit: "Exit" };
export const PRESET_WORDS: Readonly<Record<PresetName, string>> = { pop: "Pop", slide: "Slide", fade: "Fade", bounce: "Bounce", shake: "Shake", glow: "Glow" };
/** S-A08's glyphs. */
export const PRESET_ICONS: Readonly<Record<PresetName, IconName>> = { pop: "expand", slide: "right", fade: "eye", bounce: "down", shake: "zap", glow: "sun" };
export const FEEL_WORDS: readonly { feel: PresetUse["feel"]; label: string }[] = [
  { feel: "springy", label: "Springy" },
  { feel: "smooth", label: "Smooth" },
  { feel: "sharp", label: "Sharp" },
];
export const FROM_WORDS: readonly { from: PresetUse["from"]; label: string }[] = [
  { from: "left", label: "Left" },
  { from: "right", label: "Right" },
  { from: "top", label: "Top" },
  { from: "centre", label: "Centre" },
];

/** How long a new preset of each kind lasts. */
export const DEFAULT_LENGTH: Readonly<Record<PresetKind, number>> = { entrance: 400, emphasis: 600, exit: 300 };
/** S-A08's "How long" slider. */
export const LENGTH_RANGE = { min: 100, max: 3000, step: 50 } as const;

/** "0.4 s", "0.25 s", "1.2 s". */
export const seconds = (ms: number): string => `${Number((ms / 1000).toFixed(2))} s`;

export const presetOf = (layer: AnimationLayer | null, kind: PresetKind): PresetUse | null =>
  layer && isVisual(layer) ? (layer.presets.find((p) => p.kind === kind) ?? null) : null;

/** "Pop · 0.4 s" (S-A05's Entrance and Exit buttons). */
export const presetLabel = (use: PresetUse): string => `${PRESET_WORDS[use.preset]} · ${(use.durationMs / 1000).toFixed(1)} s`;

/** The route of S-A08 opened on one kind: the inspector's Entrance and Exit buttons. */
export const effectsScreen = (kind: PresetKind): string => `effects/${kind}`;

/** The kind a route asks for (#animations/<id>/effects/exit), entrance if none. */
export function kindOfRoute(hash: string): PresetKind {
  const part = hash.replace(/^#/, "").split("/")[3];
  return part === "emphasis" || part === "exit" ? part : "entrance";
}

// ---------- what each preset does ----------

const REST = { position: [0, 0] as Vec, scale: [1, 1] as Vec, rotation: 0, opacity: 1 };
const made = (kind: PresetKind, preset: PresetName, from: PresetUse["from"] = "centre") => expandPreset(REST, { kind, preset, at: 0, durationMs: 400, from });

/** Whether "Comes from" changes this preset (asked of the player, so it never goes out of step). */
export const usesDirection = (kind: PresetKind, preset: PresetName): boolean =>
  JSON.stringify(made(kind, preset, "left")) !== JSON.stringify(made(kind, preset, "right"));

/** Why a preset cannot go on this layer, or null if it can. */
export function presetRefusal(doc: AnimationDocument, id: string, kind: PresetKind, preset: PresetName): string | null {
  const place = findPlace(doc, id);
  if (!place) return "That layer is not in this animation.";
  if (!isVisual(place.layer)) return "Sounds do not move. Choose a picture, text, shape or particles layer.";
  if (!(PRESETS_BY_KIND[kind] as readonly string[]).includes(preset)) return `${PRESET_WORDS[preset]} is not a ${kind} movement.`;
  // Slide and Bounce work on a layer its group places too: they move it from where the group puts it (the player's offset track).
  return null;
}

export const presetAllowed = (doc: AnimationDocument, id: string, kind: PresetKind, preset: PresetName): boolean =>
  presetRefusal(doc, id, kind, preset) === null;

// ---------- where a preset sits ----------

/** The time a kind may use on a layer: after the presets before it, before the ones after it. */
function room(doc: AnimationDocument, layer: VisualLayer, kind: PresetKind): { lo: number; hi: number } {
  const start = layer.start;
  const end = layer.end ?? doc.durationMs;
  const other = (k: PresetKind) => (k === kind ? null : presetOf(layer, k));
  const entrance = other("entrance");
  const emphasis = other("emphasis");
  const exit = other("exit");
  const after = (use: PresetUse | null) => (use ? use.at + use.durationMs + 1 : start);
  if (kind === "entrance") return { lo: start, hi: Math.min(end, ...[emphasis, exit].filter((u) => u !== null).map((u) => u.at - 1)) };
  if (kind === "emphasis") return { lo: Math.max(start, after(entrance)), hi: exit ? Math.min(end, exit.at - 1) : end };
  return { lo: Math.max(start, after(entrance), after(emphasis)), hi: end };
}

/** Shortest preset the format keeps. */
const MIN_MS = 50;

/**
 * When a preset of this kind starts and how long it lasts on this layer, wanting `wanted` ms; null
 * if there is no room. An existing one keeps its start (an exit that ran to the end keeps ending
 * there); a new exit starts at the "exit" marker if it fits there, else ends when the layer goes.
 */
export function presetSpan(doc: AnimationDocument, layer: VisualLayer, kind: PresetKind, wanted: number): { at: number; durationMs: number } | null {
  const { lo, hi } = room(doc, layer, kind);
  if (hi - lo < MIN_MS) return null;
  const want = Math.max(MIN_MS, Math.min(ANIMATION_LIMITS.maxDurationMs, Math.round(wanted)));
  const old = presetOf(layer, kind);
  const startAt = (at: number) => {
    const from = Math.max(lo, Math.min(at, hi - MIN_MS));
    return { at: from, durationMs: Math.min(want, hi - from) };
  };
  const endAt = () => {
    const durationMs = Math.min(want, hi - lo);
    return { at: hi - durationMs, durationMs };
  };
  if (kind !== "exit") return startAt(old?.at ?? lo);
  if (old) return old.at + old.durationMs >= hi ? endAt() : startAt(old.at);
  const marker = doc.markers.find((m) => m.name === EXIT_MARKER);
  return marker && marker.t >= lo && marker.t + want <= hi ? { at: marker.t, durationMs: want } : endAt();
}

/** The longest a preset of this kind can be on this layer (S-A08's "How long" slider ends there). */
export function longestPreset(doc: AnimationDocument, layer: VisualLayer, kind: PresetKind): number {
  return Math.min(LENGTH_RANGE.max, presetSpan(doc, layer, kind, ANIMATION_LIMITS.maxDurationMs)?.durationMs ?? 0);
}

/**
 * The layer without the keyframes a preset made (its tracks as they were before it), and without the
 * use. A property left with no keyframes keeps the value the preset left it at, as it was shown.
 */
export function withoutPreset<L extends VisualLayer>(layer: L, use: PresetUse): L {
  const names = presetTracks(layer, use);
  const end = use.at + use.durationMs;
  const tracks = { ...layer.tracks } as Record<string, TrackFrame<number | Vec>[] | undefined>;
  let out = layer;
  for (const name of names) {
    const kept = tracks[name]?.filter((f) => f.t < use.at || f.t > end);
    if (kept && kept.length > 0) tracks[name] = kept;
    else {
      const rest = presetRest(tracks[name], use);
      if (rest) out = withOneValue(out, name, rest.value);
      delete tracks[name];
    }
  }
  return { ...out, tracks, presets: layer.presets.filter((p) => p !== use) };
}

/** Where a preset leaves the layer at rest, from its own keyframes: what the one made in its place must keep. */
function restLeftBy(layer: VisualLayer, use: PresetUse): Partial<RestState> {
  return Object.fromEntries(
    presetTracks(layer, use).flatMap((name) => {
      const rest = presetRest(layer.tracks[name] as TrackFrame<number | Vec>[] | undefined, use);
      return rest ? [[name === "offset" ? "position" : name, rest.value]] : [];
    }),
  );
}

/** The settings S-A08 changes. */
export type PresetSettings = Pick<PresetUse, "durationMs" | "feel" | "from">;

export const defaultSettings = (kind: PresetKind): PresetSettings => ({ durationMs: DEFAULT_LENGTH[kind], feel: "smooth", from: "centre" });

/** The layer with `preset` as its `kind`, replacing the one it had; settings not given are kept from it. Null if there is no room. */
export function putPreset<L extends VisualLayer>(
  doc: AnimationDocument,
  layer: L,
  kind: PresetKind,
  preset: PresetName,
  settings: Partial<PresetSettings> = {},
): L | null {
  const old = presetOf(layer, kind);
  const base = old ? withoutPreset(layer, old) : layer;
  const keep = old ?? defaultSettings(kind);
  const span = presetSpan(doc, { ...base, presets: layer.presets }, kind, settings.durationMs ?? keep.durationMs);
  if (!span) return null;
  return applyPreset(
    base,
    {
      kind,
      preset,
      at: span.at,
      durationMs: span.durationMs,
      feel: settings.feel ?? keep.feel,
      from: settings.from ?? keep.from,
      distance: old?.distance ?? 120,
    },
    old ? restLeftBy(layer, old) : {},
  );
}

const idsKey = (ids: readonly string[]): string => [...ids].sort().join(",");

/** The visual layers among these ids, in order. */
const visualIds = (doc: AnimationDocument, ids: readonly string[]): string[] =>
  ids.filter((id, i) => {
    const layer = findLayer(doc, id);
    return ids.indexOf(id) === i && layer !== null && isVisual(layer);
  });

/** A change to movement: the next Play shows it (EditorCommand.replay). */
const replays = (command: EditorCommand): EditorCommand => ({ ...command, replay: true });

/**
 * S-A08's preset cards (and S-A05's Entrance and Exit): puts a preset on each layer, in place of the
 * one of that kind it had. Layers it cannot go on are left as they are. `settings` are used where a
 * layer had none of this kind (the choices made before picking).
 */
export function setPreset(
  ids: string | readonly string[],
  kind: PresetKind,
  preset: PresetName,
  settings: Partial<PresetSettings> = {},
  coalesce?: string,
): EditorCommand {
  const list = typeof ids === "string" ? [ids] : ids;
  return replays(
    patchDocument(
      `Change ${kind}`,
      (doc) => {
        let next = doc;
        for (const id of visualIds(doc, list)) {
          if (!presetAllowed(doc, id, kind, preset)) continue;
          next = updateLayer(next, id, (layer) => {
            if (!isVisual(layer)) return layer;
            const old = presetOf(layer, kind);
            if (old?.preset === preset) return layer;
            return putPreset(doc, layer, kind, preset, old ? {} : settings) ?? layer;
          });
        }
        return next === doc ? null : next;
      },
      coalesce,
    ),
  );
}

/** S-A08's How long, Feel and Comes from, for the preset of this kind on each layer. Slider drags coalesce. */
export function setPresetSettings(ids: readonly string[], kind: PresetKind, change: Partial<PresetSettings>): EditorCommand {
  const what = Object.keys(change).sort().join(",");
  return replays(
    patchDocument(
      `Change ${kind}`,
      (doc) => {
        let next = doc;
        for (const id of visualIds(doc, ids)) {
          next = updateLayer(next, id, (layer) => {
            const old = presetOf(layer, kind);
            if (!old || !isVisual(layer)) return layer;
            const same = (Object.keys(change) as (keyof PresetSettings)[]).every((k) => change[k] === old[k]);
            return same ? layer : (putPreset(doc, layer, kind, old.preset, change) ?? layer);
          });
        }
        return next === doc ? null : next;
      },
      `preset-settings:${kind}:${what}:${idsKey(ids)}`,
    ),
  );
}

/** Takes the preset of this kind, and the keyframes it made, off each layer. */
export function removePreset(ids: readonly string[], kind: PresetKind): EditorCommand {
  return replays(
    patchDocument(`Remove ${kind}`, (doc) => {
      let next = doc;
      for (const id of visualIds(doc, ids)) {
        next = updateLayer(next, id, (layer) => {
          const old = presetOf(layer, kind);
          return old && isVisual(layer) ? withoutPreset(layer, old) : layer;
        });
      }
      return next === doc ? null : next;
    }),
  );
}

// ---------- glow ----------

/** S-A08's glow colours: the theme's, then one of the streamer's own. */
export const GLOW_THEME_CHOICES: readonly { role: ThemeColourRole; label: string }[] = THEME_COLOUR_INFO.map((info) => ({
  role: info.role,
  label: `${info.label} (from your theme)`,
}));
export const GLOW_SIZE_RANGE = { min: 1, max: 200 } as const;

export function setGlowStyle(ids: readonly string[], change: { colour?: Colour; size?: number }): EditorCommand {
  const size = change.size === undefined ? undefined : Math.round(Math.min(GLOW_SIZE_RANGE.max, Math.max(GLOW_SIZE_RANGE.min, change.size)));
  return patchDocument(
    "Change glow",
    (doc) => {
      let next = doc;
      for (const id of visualIds(doc, ids)) {
        next = updateLayer(next, id, (layer) => {
          if (!isVisual(layer)) return layer;
          const style = { colour: change.colour ?? layer.glowStyle.colour, size: size ?? layer.glowStyle.size };
          return JSON.stringify(style) === JSON.stringify(layer.glowStyle) ? layer : { ...layer, glowStyle: style };
        });
      }
      return next === doc ? null : next;
    },
    `glow:${Object.keys(change).sort().join(",")}:${idsKey(ids)}`,
  );
}

// ---------- flashing ----------

export function setReduceFlashing(on: boolean): EditorCommand {
  return patchDocument(on ? "Turn on Reduce flashing" : "Turn off Reduce flashing", (doc) =>
    doc.reduceFlashing === on ? null : { ...doc, reduceFlashing: on },
  );
}

/** "Name", "Name and Card", "Name, Card and Frame". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

export interface FlashNote {
  readonly tone: "good" | "info" | "warn";
  readonly title: string;
  readonly text: string;
  /** Where to show it on the stage, ms. */
  readonly at: number | null;
}

/** S-A08's banner under "Reduce flashing", from the player's flashing check. */
export function flashNote(check: FlashCheck, doc: AnimationDocument): FlashNote {
  const names = (ids: readonly string[]) => listWords(ids.map((id) => findLayer(doc, id)?.name ?? id));
  const strong = check.findings.find((f) => f.strong);
  if (strong) {
    const who = names(strong.layers);
    const fix = doc.reduceFlashing ? "Slow it down or make it smaller." : "Slow it down, make it smaller, or turn on Reduce flashing.";
    return {
      tone: "warn",
      title: `Strong flashing at ${seconds(strong.start)}`,
      text: `${who} ${strong.layers.length === 1 ? "flashes" : "flash"} about ${Math.round(strong.flashesPerSecond)} times a second over a large part of the screen${strong.kind === "red" ? ", in bright red" : ""}. ${fix}`,
      at: strong.start,
    };
  }
  const quick = check.findings[0];
  if (quick) {
    return {
      tone: "info",
      title: "No strong flashing found",
      text: `${names(quick.layers)} ${quick.layers.length === 1 ? "flashes" : "flash"} quickly at ${seconds(quick.start)}, but over a small area, which is fine. Checked each time you change something.`,
      at: quick.start,
    };
  }
  return {
    tone: "good",
    title: "No strong flashing found",
    text: "Checked each time you change something. We will warn you here if a change flashes more than three times a second.",
    at: null,
  };
}

// ---------- particles ----------

/** S-A08's four first, then V1's three. */
export const PARTICLE_ORDER: readonly ParticlePreset[] = [
  "confetti",
  "sparks",
  "hearts",
  "snow",
  ...PARTICLE_PRESETS.filter((p) => !["confetti", "sparks", "hearts", "snow"].includes(p)),
];
export const PARTICLE_WORDS: Readonly<Record<ParticlePreset, string>> = {
  confetti: "Confetti",
  sparks: "Sparks",
  hearts: "Hearts",
  snow: "Snow",
  fireworks: "Fireworks",
  streamers: "Streamers",
  finale: "Finale",
};
/** The names a particle layer is given for its preset; a layer with one of these is renamed with its preset. */
const particleNames = (preset: ParticlePreset): readonly string[] => (preset === "sparks" ? ["Sparks", "Sparkles"] : [PARTICLE_WORDS[preset]]);

export const LEVELS = {
  size: [
    { value: "small", label: "Small" },
    { value: "medium", label: "Medium" },
    { value: "large", label: "Large" },
  ],
  speed: [
    { value: "slow", label: "Slow" },
    { value: "medium", label: "Medium" },
    { value: "fast", label: "Fast" },
  ],
  spread: [
    { value: "narrow", label: "Narrow" },
    { value: "medium", label: "Medium" },
    { value: "wide", label: "Wide" },
  ],
} as const;

export const PARTICLE_FROM_WORDS: readonly { from: ParticleLayer["from"]; label: string }[] = [
  { from: "top", label: "Top" },
  { from: "bottom", label: "Bottom" },
  { from: "centre", label: "Centre" },
  { from: "corners", label: "Corners" },
];

/** Where pieces can start, for each preset (the player's particles.ts): confetti from anywhere, hearts fall or rise, the rest as they were made. */
export const PARTICLE_FROM: Readonly<Record<ParticlePreset, readonly ParticleLayer["from"][]>> = {
  confetti: ["top", "bottom", "centre", "corners"],
  hearts: ["top", "bottom"],
  sparks: [],
  snow: [],
  fireworks: [],
  streamers: [],
  finale: [],
};

export const PARTY_COLOURS = ["#ff5fa8", "#6fd8ee", "#f2b84b", "#5fd38d"] as const;

export const particleLayers = (doc: AnimationDocument): ParticleLayer[] => layerRows(doc).flatMap((r) => (r.layer.type === "particles" ? [r.layer] : []));

/** The particle layer S-A08 shows: the one asked for, else the selected one, else the first. */
export function particleTarget(doc: AnimationDocument, selection: readonly string[], wanted: string | null): ParticleLayer | null {
  const layers = particleLayers(doc);
  return layers.find((l) => l.id === wanted) ?? [...layers].reverse().find((l) => selection.includes(l.id)) ?? layers[0] ?? null;
}

const particle = (id: string, change: (layer: ParticleLayer) => ParticleLayer, name: string, coalesce?: string): EditorCommand =>
  patchLayer(name, id, (layer) => (layer.type === "particles" ? change(layer) : layer), coalesce);

/** A preset card: the layer becomes that preset, with the number of pieces it was made for. */
export function setParticlePreset(id: string, preset: ParticlePreset): EditorCommand {
  return particle(
    id,
    (layer) => {
      if (layer.preset === preset) return layer;
      const renamed = particleNames(layer.preset).includes(layer.name) ? PARTICLE_WORDS[preset] : layer.name;
      const from = PARTICLE_FROM[preset].includes(layer.from) || PARTICLE_FROM[preset].length === 0 ? layer.from : "top";
      return { ...layer, preset, name: renamed, count: DEFAULT_COUNTS[preset], from };
    },
    "Change particles",
  );
}

export type ParticleSettings = Partial<Pick<ParticleLayer, "count" | "size" | "speed" | "spread" | "from">>;

export function setParticleSettings(id: string, change: ParticleSettings): EditorCommand {
  const count = change.count === undefined ? undefined : Math.round(Math.min(ANIMATION_LIMITS.maxParticles, Math.max(1, change.count)));
  const clean: ParticleSettings = count === undefined ? change : { ...change, count };
  return particle(
    id,
    (layer) => ((Object.keys(clean) as (keyof ParticleSettings)[]).every((k) => clean[k] === layer[k]) ? layer : { ...layer, ...clean }),
    "Change particles",
    `particles:${Object.keys(clean).sort().join(",")}:${id}`,
  );
}

export function setParticleColour(id: string, index: number, colour: string): EditorCommand {
  return particle(
    id,
    (layer) => {
      if (index < 0 || index >= layer.colours.length || resolveColour(layer.colours[index]!) === colour) return layer;
      return { ...layer, colours: layer.colours.map((c, i) => (i === index ? colour : c)) };
    },
    spell("Change particle colour"),
    `particle-colour:${index}:${id}`,
  );
}

/** "+": another colour (one the layer does not have yet), up to eight. */
export function addParticleColour(id: string): EditorCommand {
  return particle(
    id,
    (layer) => {
      if (layer.colours.length >= ANIMATION_LIMITS.maxColours) return layer;
      const have = new Set(layer.colours.map((c) => resolveColour(c).slice(0, 7)));
      const colour = [...PARTY_COLOURS, "#ffffff", "#a78bfa", "#ff8a5b", "#ffd27a"].find((c) => !have.has(c)) ?? "#ffffff";
      return { ...layer, colours: [...layer.colours, colour] };
    },
    spell("Add particle colour"),
  );
}

export function removeParticleColour(id: string, index: number): EditorCommand {
  return particle(
    id,
    (layer) =>
      layer.colours.length <= 1 || index < 0 || index >= layer.colours.length ? layer : { ...layer, colours: layer.colours.filter((_, i) => i !== index) },
    spell("Remove particle colour"),
  );
}

/** "Add another": a particle layer over the whole stage, in front of `near`; the selection stays as it was. */
export function addParticles(preset: ParticlePreset, near: string | null): EditorCommand {
  return {
    name: "Add particles layer",
    run: (doc): CommandResult | null => {
      const add = addLayer(
        { ...newParticleLayer(doc), id: "particles", name: PARTICLE_WORDS[preset], preset, count: DEFAULT_COUNTS[preset] } as Parameters<typeof addLayer>[0],
        near,
      );
      const out = add.run(doc);
      if (!out) return null;
      return { doc: "layers" in out ? out : out.doc };
    },
  };
}

/** The id of the particle layer `addParticles` made: the one in `after` that `before` did not have. */
export const addedParticleId = (before: AnimationDocument, after: AnimationDocument): string | null => {
  const had = new Set(particleLayers(before).map((l) => l.id));
  return particleLayers(after).find((l) => !had.has(l.id))?.id ?? null;
};
