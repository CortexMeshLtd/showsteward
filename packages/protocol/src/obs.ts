/**
 * OBS as windows see it (tasks 3.1, 3.5, 3.6): the connection state the Core publishes on the
 * `obs.state` topic, and the parameters of the `obs.*` methods (app-contract.ts). Mirrors the Core's
 * `ObsState` (packages/core/src/obs/obs.ts). No password ever appears here.
 */
import { z } from "zod";

const text = (max: number) => z.string().max(max);

export const obsStatusSchema = z.enum(["off", "connecting", "connected", "waiting"]);
export type ObsStatus = z.output<typeof obsStatusSchema>;

export const obsProblemCodeSchema = z.enum([
  "not-running",
  "server-off",
  "not-reachable",
  "password-needed",
  "wrong-password",
  "port-in-use",
  "too-old",
  "unexpected",
]);

/** Why ShowSteward is not connected, and what to do, in plain words. */
export const obsProblemSchema = z.object({
  code: obsProblemCodeSchema,
  message: text(500),
  fix: text(500),
});
export type ObsProblem = z.output<typeof obsProblemSchema>;

export const obsSceneSchema = z.object({
  name: text(256),
  /** OBS's permanent ID for the scene. */
  uuid: text(64),
});
export type ObsScene = z.output<typeof obsSceneSchema>;

export const obsMicSchema = z.object({
  name: text(256),
  uuid: text(64),
  muted: z.boolean(),
  /** Heard on stream now. */
  live: z.boolean(),
  /** The mixer has it, and keeps it out of the scene on air (decision 81): `live` is false then. */
  notInScene: z.boolean().optional(),
});

export const obsWarningCodeSchema = z.enum(["network-drops", "render-lag", "encoder-lag", "cpu-high", "disk-low", "reconnecting", "mic-muted"]);
export const obsWarningSchema = z.object({ code: obsWarningCodeSchema, message: text(500) });
export type ObsWarning = z.output<typeof obsWarningSchema>;

/** zod 4 numbers are finite already. */
const figure = z.number();

export const obsReadingsSchema = z.object({
  streaming: z.boolean(),
  reconnecting: z.boolean(),
  streamDurationMs: figure,
  kbps: figure,
  congestion: figure,
  droppedFrames: figure,
  totalFrames: figure,
  recording: z.boolean(),
  recordPaused: z.boolean(),
  recordDurationMs: figure,
  cpuPercent: figure,
  memoryMb: figure,
  diskFreeMb: figure.nullable(),
  fps: figure,
  frameRenderMs: figure,
  networkDropPercent: figure,
  renderLagPercent: figure,
  encoderLagPercent: figure,
});
export type ObsReadings = z.output<typeof obsReadingsSchema>;

export const obsStateSchema = z.object({
  status: obsStatusSchema,
  problem: obsProblemSchema.nullable(),
  /** The OBS 32 warning (decision record 21), or null. */
  versionWarning: text(500).nullable(),
  version: z.object({ obs: text(64), webSocket: text(64), rpc: z.number().int() }).nullable(),
  connection: z
    .object({
      port: z.number().int().min(1).max(65535),
      passwordSource: z.enum(["obs", "typed", "none"]),
      settingsFound: z.boolean(),
      install: z.enum(["standard", "portable", "store", "flatpak"]).nullable(),
    })
    .nullable(),
  nextAttemptAt: z.number().int().nonnegative().nullable(),
  /** Top of OBS's list first. */
  scenes: z.array(obsSceneSchema).max(1000),
  currentScene: obsSceneSchema.nullable(),
  /** The scene collection open in OBS (W-04); null when not connected or not known. */
  sceneCollection: text(256).nullable().optional(),
  /** When this connection to OBS was made, by the Core's clock, in milliseconds since 1970 (S-04's "connected since"); null when not connected. */
  connectedAt: z.number().int().nonnegative().nullable().optional(),
  readings: obsReadingsSchema.nullable(),
  mics: z.array(obsMicSchema).max(32),
  warnings: z.array(obsWarningSchema).max(16),
  /** An OBS has been found on this computer, now or before. */
  foundBefore: z.boolean().optional(),
});
export type ObsStateMessage = z.output<typeof obsStateSchema>;

/**
 * What windows receive on `obs.state` and from `obs.getState`: the module's state, plus whether
 * this copy of ShowSteward controls OBS at all. `available: false` (OBS switched off for this
 * copy, as in tests) comes with status "off" and `unavailableReason` in plain words.
 */
export const obsWindowStateSchema = obsStateSchema.extend({
  available: z.boolean(),
  unavailableReason: text(500).nullable(),
});
export type ObsWindowState = z.output<typeof obsWindowStateSchema>;

/** A scene by UUID (preferred) or name. */
export const obsSceneTargetSchema = z.union([z.object({ sceneUuid: text(64) }), z.object({ sceneName: text(256) })]);
/** An input (for example a microphone) by UUID or name. */
export const obsInputTargetSchema = z.union([z.object({ inputUuid: text(64) }), z.object({ inputName: text(256) })]);
/** An item in a scene, by ID or by the name of the source it shows. */
export const obsSceneItemTargetSchema = z.intersection(
  obsSceneTargetSchema,
  z.union([z.object({ sceneItemId: z.number().int().nonnegative() }), z.object({ sourceName: text(256) })]),
);

export const obsSceneItemSchema = z.object({
  sceneItemId: z.number().int().nonnegative(),
  sourceName: text(256),
  sourceUuid: text(64),
  enabled: z.boolean(),
  isGroup: z.boolean(),
});

/** Params of `obs.setSourceVisible`: an item in a scene, and whether it should show. */
export const obsSetSourceVisibleSchema = z.intersection(obsSceneItemTargetSchema, z.object({ visible: z.boolean() }));
/** Params of `obs.setInputMuted`: an input, and whether it should be muted. */
export const obsSetInputMutedSchema = z.intersection(obsInputTargetSchema, z.object({ muted: z.boolean() }));

/** One OBS input (a source that can have sound), for choosing one to mute. */
export const obsInputSchema = z.object({
  name: text(256),
  uuid: text(64),
  /** OBS's kind, for example "wasapi_input_capture". */
  kind: text(128),
});
export type ObsInputInfo = z.output<typeof obsInputSchema>;

/**
 * Changes to ShowSteward's own OBS settings. `password: null` forgets a typed password. A
 * password travels to the Core once; it is kept in the secret store and never sent back.
 */
export const obsConfigureSchema = z.object({
  enabled: z.boolean().optional(),
  port: z.number().int().min(1).max(65535).nullable().optional(),
  password: text(200).nullable().optional(),
});

// ---- ShowSteward's own source in OBS (task 3.3) ----
const obsNote = text(2000).nullable();
export const obsEnsureSourcesSchema = z.object({ scenes: z.array(obsSceneTargetSchema).max(200) });
export const obsSourcesPlanSchema = z.object({
  ok: z.boolean(),
  error: obsNote,
  overlayUrl: text(2048).nullable(),
  canvas: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).nullable(),
  source: z
    .object({
      status: z.enum(["missing", "ok", "needs-repair", "name-taken"]),
      name: text(256),
      uuid: text(64).nullable(),
      seen: z.object({ url: text(2048), width: z.number(), height: z.number() }).nullable(),
      changes: z.array(text(2000)).max(5),
      message: obsNote,
    })
    .nullable(),
  /** `hidden`: the scene holds it, but its eye (or that of the group or scene around it) is off in OBS. */
  scenes: z.array(z.object({ sceneName: text(256), sceneUuid: text(64), contains: z.boolean(), hidden: z.boolean().optional() })).max(2000),
});
export const obsEnsureSourcesResultSchema = z.object({
  ok: z.boolean(),
  error: obsNote,
  changed: z.boolean(),
  source: z
    .object({ outcome: z.enum(["created", "repaired", "unchanged", "not-created", "failed"]), name: text(256), uuid: text(64).nullable(), message: obsNote })
    .nullable(),
  scenes: z
    .array(
      z.object({
        sceneName: text(256),
        sceneUuid: text(64).nullable(),
        outcome: z.enum(["added", "already-there", "scene-missing", "skipped", "failed"]),
        sceneItemId: z.number().int().nonnegative().nullable(),
        message: obsNote,
      }),
    )
    .max(200),
});
export const obsRemoveSourcesResultSchema = z.object({ ok: z.boolean(), outcome: z.enum(["removed", "not-found", "failed"]), message: obsNote });
export const obsServerGuideSchema = z.object({ guide: z.object({ title: text(200), steps: z.array(text(500)).max(10), after: text(500) }).nullable() });

// ---- Opening OBS, and the check of ShowSteward's own source (S-05, X-01, X-05, X-13) ----
/** `obs.launch`: whether OBS was started. `message` says why not, in plain words. */
export const obsLaunchResultSchema = z.object({
  ok: z.boolean(),
  outcome: z.enum(["started", "already-open", "not-found", "failed", "off"]),
  message: obsNote,
});
export type ObsLaunchResult = z.output<typeof obsLaunchResultSchema>;

const sceneRef = z.object({ sceneName: text(256), sceneUuid: text(64) });

/**
 * The last check of ShowSteward's overlay source in OBS, made each time OBS connects and when its
 * scenes or sources change. `missing`: scenes the source was in (put there by ShowSteward or by the
 * streamer) that no longer show it, so "Put it back" (X-05) can add it again. `repaired`: the
 * source was pointed at the overlay's new address by itself this run (X-13).
 */
export const obsSourceCheckSchema = z.object({
  /** null before the first check. */
  checkedAt: z.number().int().nonnegative().nullable(),
  connected: z.boolean(),
  /** ShowSteward's overlay source as found; null when OBS is not connected or could not be read. */
  overlay: z
    .object({
      status: z.enum(["missing", "ok", "needs-repair", "name-taken"]),
      name: text(256),
      changes: z.array(text(2000)).max(5),
      message: obsNote,
    })
    .nullable(),
  /** Scenes that show it now, top of OBS's list first. */
  inScenes: z.array(sceneRef).max(1000),
  /** Those of `inScenes` where it is hidden in OBS (its eye is off). */
  hidden: z.array(sceneRef).max(1000).optional(),
  /** Scenes it was in that no longer show it. */
  missing: z.array(sceneRef).max(1000),
  repaired: z.object({ at: z.number().int().nonnegative(), fromUrl: text(2048), toUrl: text(2048) }).nullable(),
  /** Why OBS could not be read; null otherwise. */
  error: obsNote,
  /** The overlay's page has loaded and is listening now (W-07). Only in the methods' answers: the topic does not follow it. */
  pageLoaded: z.boolean().optional(),
});
export type ObsSourceCheck = z.output<typeof obsSourceCheckSchema>;
