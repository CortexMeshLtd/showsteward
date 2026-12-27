/**
 * Building in OBS (decision record 20, roadmap 3.7; S-05 "Made by ShowSteward", S-26): ShowSteward makes
 * scenes and sources in OBS on request, places, sizes and orders them, and sets the transition. The
 * `obsBuild.*` methods do it and the `obsBuilt.*` methods list and remove what was made.
 *
 * - Everything ShowSteward makes is recorded (settings area "obs-built") with who asked for it, listed on
 *   S-05 and removed there in one step, or with one Undo on S-26.
 * - The streamer's own scenes are changed only when the caller says the streamer allowed it
 *   (`ownScenes`); their own sources are never changed, only shown in a scene ShowSteward made
 *   (`kind: "existing"`).
 * - A webcam, microphone, screen, window or game is chosen from OBS's own list for that kind of source
 *   (GetInputPropertiesListPropertyItems). With more than one to choose from and none named, the
 *   source is left hidden and the answer lists them: ShowSteward does not guess.
 *
 * Requests used (obs-websocket 5.x, protocol.md): GetVersion, GetVideoSettings, GetSceneList,
 * GetSceneCollectionList, GetInputKindList, GetInputList, GetInputDefaultSettings, CreateScene,
 * RemoveScene, CreateInput, RemoveInput, CreateSceneItem, RemoveSceneItem, GetSceneItemList,
 * SetSceneItemTransform, SetSceneItemIndex, SetSceneItemEnabled, SetInputSettings, GetInputSettings,
 * GetInputPropertiesListPropertyItems, GetSceneTransitionList, GetCurrentSceneTransition,
 * SetCurrentSceneTransition, SetCurrentSceneTransitionDuration.
 */
import { z } from "zod";

const text = (max: number) => z.string().max(max);
const obsName = z.string().trim().min(1).max(256);

/** What a source in a build can be. "existing": a source already in OBS, shown in a scene ShowSteward made. */
export const OBS_BUILD_KINDS = [
  "text",
  "image",
  "media",
  "colour",
  "browser",
  "webcam",
  "microphone",
  "screen",
  "window",
  "game",
  "existing",
  "overlay",
  "music",
] as const;
export type ObsBuildKind = (typeof OBS_BUILD_KINDS)[number];

/** Kinds whose device, screen or window is picked from OBS's own list. */
export const OBS_DEVICE_KINDS = ["webcam", "microphone", "screen", "window", "game"] as const;
export type ObsDeviceKind = (typeof OBS_DEVICE_KINDS)[number];
export const isDeviceKind = (kind: ObsBuildKind): kind is ObsDeviceKind => (OBS_DEVICE_KINDS as readonly string[]).includes(kind);

/** "webcam", "screen capture": how a kind is named in sentences. */
export const OBS_KIND_WORDS: Readonly<Record<ObsBuildKind, string>> = {
  text: "text",
  image: "picture",
  media: "video",
  colour: "colour",
  browser: "web page",
  webcam: "webcam",
  microphone: "microphone",
  screen: "screen capture",
  window: "window capture",
  game: "game capture",
  existing: "source",
  overlay: "overlay",
  music: "music",
};

export const OBS_BUILD_LIMITS = {
  scenes: 20,
  sourcesPerScene: 30,
  text: 500,
  path: 1000,
  url: 2000,
  /** Builds kept in the list (the oldest go first). */
  builds: 200,
  /** Items in one of OBS's lists (devices, windows). */
  devices: 200,
} as const;

/** OBS's transition duration limits (SetCurrentSceneTransitionDuration: 50 to 20000 ms). */
export const OBS_TRANSITION_MS = { min: 50, max: 20_000 } as const;

const coordinate = z.number().min(-16_384).max(16_384);
const extent = z.number().min(1).max(16_384);

/** Where a source sits, in canvas pixels from the top left. Width and height are the box it fits in, keeping its shape. */
export const obsPlaceSchema = z.object({
  x: coordinate.optional(),
  y: coordinate.optional(),
  width: extent.optional(),
  height: extent.optional(),
});
export type ObsPlace = z.output<typeof obsPlaceSchema>;

const hexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a colour such as "#1e2a44"');

/** One source to put in a scene. Sources are listed bottom first: the first is at the back. */
export const obsBuildSourceSchema = z.object({
  kind: z.enum(OBS_BUILD_KINDS),
  /** Its name in OBS; ShowSteward picks one when not given, and adds a number when the name is taken. */
  name: obsName.optional(),
  /** text: the words. */
  text: z.string().min(1).max(OBS_BUILD_LIMITS.text).optional(),
  /** text: the font size in pixels. */
  size: z.number().int().min(8).max(512).optional(),
  /** text (Windows) and colour: "#rrggbb". */
  colour: hexColour.optional(),
  /** image and media: the full path of a file on this computer. */
  file: z.string().min(1).max(OBS_BUILD_LIMITS.path).optional(),
  /** media: play it again and again. */
  loop: z.boolean().optional(),
  /** browser: the web address. */
  url: z
    .url({ protocol: /^https?$/ })
    .max(OBS_BUILD_LIMITS.url)
    .optional(),
  /** webcam, microphone, screen, window, game: the name or value of one of OBS's devices (obsBuild.devices). */
  device: z.string().min(1).max(OBS_BUILD_LIMITS.path).optional(),
  /** existing: the name of the source in OBS. */
  source: obsName.optional(),
  /** overlay: the layout, by name or id; left out, the default layout. */
  layout: z.string().min(1).max(64).optional(),
  place: obsPlaceSchema.optional(),
  /** Put it in hidden (its eye off). */
  hidden: z.boolean().optional(),
});
export type ObsBuildSource = z.output<typeof obsBuildSourceSchema>;

/** What each kind needs, in the words a refusal uses; null when it is complete. */
export function obsSourceProblem(s: ObsBuildSource): string | null {
  switch (s.kind) {
    case "text":
      return s.text ? null : "A text source needs its words (text).";
    case "image":
    case "media":
      return s.file ? null : `A ${OBS_KIND_WORDS[s.kind]} needs the full path of its file (file).`;
    case "browser":
      return s.url ? null : "A web page needs its address (url).";
    case "existing":
      return s.source ? null : "Name the source in OBS to show (source).";
    default:
      return null;
  }
}

export const obsBuildSceneSchema = z.object({
  /** A new scene's name; or a scene ShowSteward made, which gets the sources too; or one of the streamer's (only with `ownScenes`). */
  name: obsName,
  sources: z.array(obsBuildSourceSchema).max(OBS_BUILD_LIMITS.sourcesPerScene),
});
export type ObsBuildScene = z.output<typeof obsBuildSceneSchema>;

export const obsTransitionChoiceSchema = z.object({
  /** A transition's name from obsBuild.info. */
  name: obsName,
  durationMs: z.number().int().min(OBS_TRANSITION_MS.min).max(OBS_TRANSITION_MS.max).optional(),
});

export const obsBuildParamsSchema = z.object({
  /** Who asked for it, as S-05 and S-26 name them: "Claude Desktop", "The setup wizard". */
  by: z.string().trim().min(1).max(80),
  scenes: z.array(obsBuildSceneSchema).min(1).max(OBS_BUILD_LIMITS.scenes),
  transition: obsTransitionChoiceSchema.optional(),
  /** The streamer allowed sources to be added to scenes of their own. Without it such a build is refused. */
  ownScenes: z.boolean().optional(),
});
export type ObsBuildParams = z.output<typeof obsBuildParamsSchema>;

/** One of OBS's choices for a device, screen or window: what it shows, and what is saved. */
export const obsDeviceSchema = z.object({ name: text(500), value: z.union([text(2000), z.number()]) });
export type ObsDevice = z.output<typeof obsDeviceSchema>;

/** What a build would do that needs the streamer's yes, worked out before anything changes. */
export const obsBuildCheckSchema = z.object({
  /** Problems that stop it; nothing is changed while there are any. */
  problems: z.array(text(500)).max(100),
  /** The streamer's own scenes it would add to. */
  ownScenes: z.array(text(256)).max(OBS_BUILD_LIMITS.scenes),
  /** Files and web addresses it would put on stream. */
  shows: z.array(text(OBS_BUILD_LIMITS.url)).max(OBS_BUILD_LIMITS.scenes * OBS_BUILD_LIMITS.sourcesPerScene),
  /** New scenes, and sources in all. */
  newScenes: z.number().int().nonnegative(),
  sources: z.number().int().nonnegative(),
});
export type ObsBuildCheck = z.output<typeof obsBuildCheckSchema>;

export const obsBuiltSourceSchema = z.object({
  name: text(256),
  kind: z.enum(OBS_BUILD_KINDS),
  /** ShowSteward made the source itself (not one that was already in OBS). */
  made: z.boolean(),
  shown: z.boolean(),
  /** "Left hidden: OBS has 2 webcams; choose one.", or what OBS would not do. */
  note: text(500).nullable(),
  /** OBS's choices, when one has to be picked (choose it with obsBuild.chooseDevice). */
  devices: z.array(obsDeviceSchema).max(OBS_BUILD_LIMITS.devices).optional(),
  /** The device chosen, when there was more than one to choose from. */
  chose: text(500).nullable().optional(),
});
export type ObsBuiltSource = z.output<typeof obsBuiltSourceSchema>;

export const obsBuildResultSchema = z.object({
  /** The build's id in the list; null when nothing was made. */
  build: text(40).nullable(),
  scenes: z
    .array(z.object({ name: text(256), made: z.boolean(), sources: z.array(obsBuiltSourceSchema).max(OBS_BUILD_LIMITS.sourcesPerScene) }))
    .max(OBS_BUILD_LIMITS.scenes),
  transition: z.object({ name: text(256), durationMs: z.number().int().nullable() }).nullable(),
  /** What OBS would not do; the rest was done. Empty when all went well. */
  problems: z.array(text(500)).max(100),
  /** Scenes made, and sources put in scenes. */
  counts: z.object({ scenes: z.number().int().nonnegative(), sources: z.number().int().nonnegative() }),
});
export type ObsBuildResult = z.output<typeof obsBuildResultSchema>;

/** What OBS offers for building: its canvas, its transitions and which kinds it can make. */
export const obsBuildInfoSchema = z.object({
  connected: z.boolean(),
  canvas: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).nullable(),
  transitions: z.array(z.object({ name: text(256), kind: text(128), fixed: z.boolean() })).max(100),
  transition: z.object({ name: text(256), durationMs: z.number().int().nullable() }).nullable(),
  /** The kinds this OBS can make (game capture is on Windows only). */
  kinds: z.array(z.enum(OBS_BUILD_KINDS)).max(OBS_BUILD_KINDS.length),
  problem: text(500).nullable(),
});
export type ObsBuildInfo = z.output<typeof obsBuildInfoSchema>;

export const obsDevicesParamsSchema = z.object({ kind: z.enum(OBS_DEVICE_KINDS) });
export const obsDevicesResultSchema = z.object({
  kind: z.enum(OBS_DEVICE_KINDS),
  /** The source in OBS whose list was read; null when OBS has none of this kind yet. */
  from: text(256).nullable(),
  devices: z.array(obsDeviceSchema).max(OBS_BUILD_LIMITS.devices),
  note: text(500).nullable(),
});
export type ObsDevicesResult = z.output<typeof obsDevicesResultSchema>;

const deviceValue = z.union([text(2000), z.number()]).nullable();

/** Picks the device of a source ShowSteward made, and shows it. `expect`: only while its device is still this (Undo). */
export const obsChooseDeviceParamsSchema = z.object({
  source: obsName,
  device: z.union([text(2000), z.number()]).nullable(),
  expect: deviceValue.optional(),
});
export const obsChooseDeviceResultSchema = z.object({
  source: text(256),
  kind: z.enum(OBS_DEVICE_KINDS),
  device: obsDeviceSchema.nullable(),
  before: deviceValue,
  shown: z.boolean(),
});
export type ObsChooseDeviceResult = z.output<typeof obsChooseDeviceResultSchema>;

/** Where a source sits in a scene: its transform as OBS gives it, its place in the list (0 is the bottom) and its eye. */
export const obsArrangementSchema = z.object({
  transform: z.record(z.string().max(64), z.union([z.number(), z.string().max(64)])),
  index: z.number().int().nonnegative(),
  visible: z.boolean(),
});
export type ObsArrangement = z.output<typeof obsArrangementSchema>;

export const obsArrangeParamsSchema = z.object({
  scene: obsName,
  source: obsName,
  place: obsPlaceSchema.optional(),
  /** "top" and "bottom" of the scene's list, one step "up" or "down", or an index (0 is the bottom). */
  order: z.union([z.enum(["top", "bottom", "up", "down"]), z.number().int().nonnegative()]).optional(),
  visible: z.boolean().optional(),
  /** The streamer allowed a change in a scene of their own. */
  ownScenes: z.boolean().optional(),
  /** Put back exactly as this (Undo); only while it is still as `expect`. */
  restore: z.object({ to: obsArrangementSchema, expect: obsArrangementSchema }).optional(),
});
export const obsArrangeResultSchema = z.object({ scene: text(256), source: text(256), before: obsArrangementSchema, after: obsArrangementSchema });
export type ObsArrangeResult = z.output<typeof obsArrangeResultSchema>;

const transitionState = z.object({ name: text(256), durationMs: z.number().int().nullable() });
export const obsSetTransitionParamsSchema = obsTransitionChoiceSchema.extend({ expect: transitionState.optional() });
export const obsSetTransitionResultSchema = z.object({ before: transitionState, after: transitionState });

// ---------------------------------------------------------------- what was made (S-05)

/** One line of S-05's "Made by ShowSteward": a scene it made, or the sources it added to one of the streamer's. */
export const obsBuiltRowSchema = z.object({
  id: text(120),
  build: text(40),
  /** "scene": a scene ShowSteward made; "sources": sources it added to a scene of the streamer's. */
  kind: z.enum(["scene", "sources"]),
  scene: text(256),
  /** Names of the sources in it, bottom first, as last seen. */
  sources: z.array(text(256)).max(OBS_BUILD_LIMITS.sourcesPerScene * 2),
  by: text(80),
  at: z.number().int().nonnegative(),
  onAir: z.boolean(),
});
export type ObsBuiltRow = z.output<typeof obsBuiltRowSchema>;

export const obsBuiltStateSchema = z.object({
  /** OBS is connected and what is listed was checked against it now. */
  connected: z.boolean(),
  rows: z.array(obsBuiltRowSchema).max(OBS_BUILD_LIMITS.builds * OBS_BUILD_LIMITS.scenes),
  counts: z.object({ scenes: z.number().int().nonnegative(), sources: z.number().int().nonnegative() }),
});
export type ObsBuiltState = z.output<typeof obsBuiltStateSchema>;

export const obsBuiltRemoveParamsSchema = z.object({ row: text(120), anyway: z.boolean().optional() });
export const obsBuiltUndoParamsSchema = z.object({ build: text(40), anyway: z.boolean().optional() });
export const obsBuiltRemoveResultSchema = z.object({
  ok: z.boolean(),
  message: text(500),
  /** How it has changed since ShowSteward made it; it was left as it is. Ask, then send `anyway`. */
  changed: z.array(text(500)).max(100),
});
export type ObsBuiltRemoveResult = z.output<typeof obsBuiltRemoveResultSchema>;

// ---------------------------------------------------------------- the record (settings area "obs-built")

const builtItemSchema = z.object({
  sceneItemId: z.number().int().nonnegative(),
  name: text(256),
  uuid: text(64),
  kind: z.enum(OBS_BUILD_KINDS),
  /** ShowSteward made the source (its input), not only this scene item. */
  made: z.boolean(),
});
export type ObsBuiltItem = z.output<typeof builtItemSchema>;

const builtSceneSchema = z.object({
  uuid: text(64),
  name: text(256),
  /** ShowSteward made the scene; false: it added `items` to a scene of the streamer's. */
  made: z.boolean(),
  items: z.array(builtItemSchema).max(OBS_BUILD_LIMITS.sourcesPerScene * 2),
});
export type ObsBuiltScene = z.output<typeof builtSceneSchema>;

export const obsBuiltBuildSchema = z.object({
  id: text(40),
  at: z.number().int().nonnegative(),
  by: text(80),
  /** The scene collection it was made in; null when OBS did not say. */
  collection: text(256).nullable(),
  scenes: z.array(builtSceneSchema).max(OBS_BUILD_LIMITS.scenes),
  /** The transition as it was, and as the build left it. */
  transition: z.object({ before: transitionState, made: transitionState }).nullable(),
});
export type ObsBuiltBuild = z.output<typeof obsBuiltBuildSchema>;

export const obsBuiltSettingsSchema = z.object({
  builds: z.array(obsBuiltBuildSchema).max(OBS_BUILD_LIMITS.builds).default([]),
});
export type ObsBuiltSettings = z.output<typeof obsBuiltSettingsSchema>;
