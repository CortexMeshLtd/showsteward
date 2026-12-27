/**
 * Lights and other apps (decision record 63): Philips Hue lights (S-53) and Home Assistant (S-54), and the rule
 * and command steps that use them (S-17-lights, S-17-ha, S-13-lights).
 *
 * - Philips Hue: ShowSteward finds the Hue Bridge on the home network (mDNS, then Signify's bridge finder at
 *   most once every 15 minutes, then a typed address), asks once for "I'm 18 or over", and pairs when the
 *   bridge's button is pressed. The key the bridge gives is a secret: it stays in the Core and the system's
 *   secure store. The bridge's own certificate is remembered at pairing, and a different one is refused.
 * - Home Assistant: found on the network or typed, then signed in on Home Assistant's own page in the browser
 *   (OAuth2 with PKCE; research 19). What Home Assistant gives back stays in the Core and the secure store. One
 *   way only: ShowSteward calls actions and reads lists; it never listens for events.
 *
 * Windows see names, ids and counts; never a key or a token.
 */
import { z } from "zod";

export const LIGHTS_LIMITS = {
  /** Seconds the bridge waits for its button. */
  pairSeconds: 30,
  /** Signify's bridge finder may be asked once in this long. */
  finderEveryMs: 15 * 60_000,
  /** The longest fade, in seconds. */
  fadeSeconds: 60,
  /** The longest flash, in whole seconds. */
  flashSeconds: 60,
  /** The longest "put them back after", in seconds. */
  putBackSeconds: 60 * 60,
  /** A name as ShowSteward keeps it. */
  name: 100,
  /** An id: Hue's are UUIDs, Home Assistant's entity ids are longer. */
  id: 200,
  /** A typed address. */
  address: 300,
  /** Entities one Home Assistant step can target. */
  targets: 20,
  /** A Home Assistant action's details, as JSON text. */
  dataBytes: 8 * 1024,
} as const;

/** "0.4 seconds to start with; 0 is instant" (S-17-lights). */
export const LIGHTS_DEFAULT_FADE_SECONDS = 0.4;

const name = z.string().max(LIGHTS_LIMITS.name);
const id = z.string().min(1).max(LIGHTS_LIMITS.id);
/** A colour as the step keeps it: "#ff5ca8". */
export const lightColourSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be a colour such as #ff5ca8");
const percent = z.number().int().min(0).max(100);
const fade = z.number().min(0).max(LIGHTS_LIMITS.fadeSeconds);

/** "Put them back after 30 seconds" (S-17-lights). */
export const putBackSchema = z
  .object({
    on: z.boolean(),
    after: z.number().int().min(1).max(3600),
    unit: z.enum(["seconds", "minutes"]),
  })
  // LIGHT5-4: one limit for each unit, said rather than cut (lesson 26): 3600 seconds, or 60 minutes.
  .refine((p) => p.unit === "seconds" || p.after <= 60, { message: "must be 60 minutes or less", path: ["after"] });
export type PutBack = z.output<typeof putBackSchema>;

/** The wait before putting back, in milliseconds, at most LIGHTS_LIMITS.putBackSeconds. */
export const putBackMs = (p: PutBack): number => Math.min(p.after * (p.unit === "minutes" ? 60 : 1), LIGHTS_LIMITS.putBackSeconds) * 1000;

/** The swatches drawn in S-17-lights, in their order. */
export const LIGHT_SWATCHES: readonly { name: string; colour: string }[] = [
  { name: "Pink", colour: "#ff5ca8" },
  { name: "Purple", colour: "#9b5cff" },
  { name: "Blue", colour: "#3d7bff" },
  { name: "Cyan", colour: "#35d0e8" },
  { name: "Green", colour: "#4fd27a" },
  { name: "Amber", colour: "#ffb340" },
  { name: "Red", colour: "#ff4a4a" },
  { name: "Warm white", colour: "#ffe2b0" },
];
/** For lights with no colour: whites only (S-17-lights "How it behaves"). */
export const LIGHT_WHITES: readonly { name: string; colour: string; kelvin: number }[] = [
  { name: "Warm white", colour: "#ffe2b0", kelvin: 2700 },
  { name: "Daylight", colour: "#f4f6ff", kelvin: 5500 },
];

// ---------------------------------------------------------------- Philips Hue

/** A Hue id as the bridge gives it (a UUID): only letters, digits and hyphens go into the bridge's path (HUE5-2). */
const hueId = id.regex(/^[A-Za-z0-9-]+$/, "must be a Hue id");
/** A room, a zone or one light. `name` is kept so a step can be read while the bridge is away. */
export const hueTargetSchema = z.object({ kind: z.enum(["room", "zone", "light"]), id: hueId, name });
export type HueTarget = z.output<typeof hueTargetSchema>;

export const HUE_DO = ["on", "off", "colour", "scene", "flash"] as const;
export type HueDo = (typeof HUE_DO)[number];
/** "Blink", "Blink in a colour", "Swap between two colours", "Breathe once" (S-17-lights). */
export const HUE_FLASH = ["blink", "blink-colour", "swap", "breathe"] as const;
export type HueFlash = (typeof HUE_FLASH)[number];

/** The Hue step's settings (action "hue.lights"). */
export const hueStepSchema = z.object({
  target: hueTargetSchema.nullable().default(null),
  do: z.enum(HUE_DO).default("colour"),
  colour: lightColourSchema.default("#ff5ca8"),
  brightness: percent.default(80),
  fadeSeconds: fade.default(LIGHTS_DEFAULT_FADE_SECONDS),
  scene: z.object({ id: hueId, name }).nullable().default(null),
  flash: z
    .object({
      how: z.enum(HUE_FLASH).default("blink-colour"),
      colours: z.array(lightColourSchema).min(1).max(2).default(["#ff5ca8", "#3d7bff"]),
      seconds: z.number().int().min(1).max(LIGHTS_LIMITS.flashSeconds).default(10),
    })
    .default({ how: "blink-colour", colours: ["#ff5ca8", "#3d7bff"], seconds: 10 }),
  putBack: putBackSchema.default({ on: true, after: 30, unit: "seconds" }),
});
export type HueStep = z.output<typeof hueStepSchema>;
export const HUE_ACTION = "hue.lights";

export const hueRoomSchema = z.object({
  id,
  name,
  /** The room's or zone's `grouped_light`, which changes them all in one command; null when it has none. */
  groupedLight: id.nullable(),
  /** Its light services' ids. */
  lights: z.array(id).max(200),
});
export type HueRoom = z.output<typeof hueRoomSchema>;

export const hueLightSchema = z.object({
  id,
  name,
  /** It can show colours; without, whites only. */
  colour: z.boolean(),
  /** It can show warmer and cooler whites. */
  whites: z.boolean(),
  /** The bridge's own blinks it can do (`signal_values`): on_off, on_off_color, alternating. */
  signals: z.array(z.string().max(40)).max(10),
});
export type HueLight = z.output<typeof hueLightSchema>;

const hueListsShape = z.object({
  rooms: z.array(hueRoomSchema).max(200),
  zones: z.array(hueRoomSchema).max(200),
  lights: z.array(hueLightSchema).max(500),
  /** `group`: the room or zone it belongs to. */
  scenes: z.array(z.object({ id, name, group: id })).max(1000),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HueLists extends z.output<typeof hueListsShape> {}
export const hueListsSchema: z.ZodType<HueLists, HueLists> = hueListsShape;

const sameName = (a: string, b: string): boolean => a.trim().toLocaleLowerCase("en-GB") === b.trim().toLocaleLowerCase("en-GB");

/**
 * S-53 "How it behaves": after pairing again, steps keep their rooms and lights when the new bridge has them. A step's
 * room, zone or light is found by its id (a move to a Bridge Pro keeps every id, research 18); when that id isn't on the
 * bridge (a new or reset bridge makes new ones), the one of the same kind with the same name, but only when exactly one
 * has it. Null when neither. The step itself isn't changed: the match is made again each time (lesson 93).
 */
export function findHueTarget(lists: HueLists, target: HueTarget): { kind: HueTarget["kind"]; id: string; name: string; byName: boolean } | null {
  const from: readonly { id: string; name: string }[] = target.kind === "light" ? lists.lights : target.kind === "room" ? lists.rooms : lists.zones;
  const byId = from.find((x) => x.id === target.id);
  if (byId) return { kind: target.kind, id: byId.id, name: byId.name, byName: false };
  const named = from.filter((x) => sameName(x.name, target.name));
  const only = named.length === 1 ? named[0]! : null;
  return only ? { kind: target.kind, id: only.id, name: only.name, byName: true } : null;
}

/** A Hue scene by its id, or else by its name among the scenes of `group` (the room or zone found for the step), when only one has it. */
export function findHueScene(lists: HueLists, scene: { id: string; name: string }, group: string | null): { id: string; name: string; byName: boolean } | null {
  const byId = lists.scenes.find((s) => s.id === scene.id);
  if (byId) return { id: byId.id, name: byId.name, byName: false };
  const named = lists.scenes.filter((s) => (group === null || s.group === group) && sameName(s.name, scene.name));
  const only = named.length === 1 ? named[0]! : null;
  return only ? { id: only.id, name: only.name, byName: true } : null;
}

/** A bridge found on the network, by Signify's finder, or at a typed address, checked with its own `/api/0/config`. */
export const hueFoundSchema = z.object({
  id: z.string().max(40),
  name,
  address: z.string().max(LIGHTS_LIMITS.address),
  via: z.enum(["network", "finder", "typed"]),
});
export type HueFound = z.output<typeof hueFoundSchema>;

/**
 * How the paired bridge is. `checking`: not known yet. `not-answering`: nothing answered at its address.
 * `different`: a bridge answered with another certificate (a move to a Bridge Pro, a reset): ShowSteward sent it
 * nothing. `missing-key`: this bridge's key isn't in this PC's secure store. `certificate-ended` and `certificate-early`:
 * the paired bridge answered, but by this PC's clock its certificate has ended or isn't good yet: nothing was sent.
 */
export const HUE_HEALTH = ["checking", "connected", "not-answering", "different", "missing-key", "certificate-ended", "certificate-early"] as const;
export type HueHealth = (typeof HUE_HEALTH)[number];

const hueStateShape = z.object({
  /** False in a copy made for testing with no pretend bridge: it never looks on the network. */
  available: z.boolean(),
  /** "I'm 18 or over" was ticked (asked once). */
  adult: z.boolean(),
  /** The note about light effects was read (Signify's terms 8(c)(ii)). Steps and Flash it wait for it. */
  effectsNoteSeen: z.boolean(),
  bridge: z.object({ id: z.string().max(40), name, address: z.string().max(LIGHTS_LIMITS.address), pairedAt: z.number().int().nonnegative() }).nullable(),
  /** Null when no bridge is paired. */
  health: z.enum(HUE_HEALTH).nullable(),
  finding: z.object({
    phase: z.enum(["idle", "looking", "done"]),
    found: z.array(hueFoundSchema).max(20),
    /** When Signify's finder may be asked again; null: now. */
    finderNextAt: z.number().int().nullable(),
    /** What went wrong with a typed address, in words. */
    problem: z.string().max(300).nullable(),
  }),
  /** The bridges whose button is waited for, and when the wait ends. */
  pairing: z.object({ bridges: z.array(z.string().max(40)).max(20), endsAt: z.number().int() }).nullable(),
  /** The last pairing didn't work: no press in time, or a reason in words. */
  pairFailed: z.object({ kind: z.enum(["no-press", "trouble"]), reason: z.string().max(300) }).nullable(),
  lists: hueListsSchema.nullable(),
  listsAt: z.number().int().nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HueState extends z.output<typeof hueStateShape> {}
export const hueStateSchema: z.ZodType<HueState, HueState> = hueStateShape;

export const hueFindParamsSchema = z.object({ address: z.string().max(LIGHTS_LIMITS.address).optional() });
export const huePairParamsSchema = z.object({ bridges: z.array(z.string().max(40)).min(1).max(20) });
export const hueTryParamsSchema = z.object({ target: hueTargetSchema });
const lightsResultShape = z.object({ ok: z.boolean(), reason: z.string().max(400).nullable() });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface LightsResult extends z.output<typeof lightsResultShape> {}
export const lightsResultSchema: z.ZodType<LightsResult, LightsResult> = lightsResultShape;

// ---------------------------------------------------------------- Home Assistant

export const haTargetSchema = z.object({ kind: z.enum(["area", "light"]), id, name });
export type HaTarget = z.output<typeof haTargetSchema>;

export const HA_WHAT = ["lights", "scene", "script", "action"] as const;
export type HaWhat = (typeof HA_WHAT)[number];
export const HA_DO = ["flash", "on", "off", "colour"] as const;
export type HaDo = (typeof HA_DO)[number];

const haData = z
  .record(z.string(), z.unknown())
  .default({})
  .refine((d) => JSON.stringify(d).length <= LIGHTS_LIMITS.dataBytes, `must be smaller than ${LIGHTS_LIMITS.dataBytes / 1024} KB`);

/** The Home Assistant step's settings (action "home-assistant.run"). */
export const haStepSchema = z.object({
  what: z.enum(HA_WHAT).default("lights"),
  target: haTargetSchema.nullable().default(null),
  do: z.enum(HA_DO).default("colour"),
  colour: lightColourSchema.default("#ff5ca8"),
  brightness: percent.default(80),
  fadeSeconds: fade.default(LIGHTS_DEFAULT_FADE_SECONDS),
  flash: z.enum(["short", "long"]).default("short"),
  scene: z.object({ id, name }).nullable().default(null),
  script: z.object({ id, name }).nullable().default(null),
  /** "fan.turn_on", with its name as Home Assistant gives it ("Fan: Turn on"). */
  action: z
    .object({ id: z.string().regex(/^[a-z0-9_]+\.[a-z0-9_]+$/, "must be an action such as fan.turn_on"), name })
    .nullable()
    .default(null),
  /** The entities the action is for. */
  targets: z.array(z.object({ id, name })).max(LIGHTS_LIMITS.targets).default([]),
  /** The action's details, as Home Assistant describes them. */
  data: haData,
  putBack: putBackSchema.default({ on: false, after: 2, unit: "minutes" }),
  // A scene, script or action step from a set-up file, a rule file or an assistant is held until the
  // streamer has looked at it, by the mark all such steps share (needs-look.ts, HA5-2).
});
export type HaStep = z.output<typeof haStepSchema>;
export const HA_ACTION = "home-assistant.run";

/** Whether a Home Assistant step can be put back: lights, or an action with a target. */
export const haCanPutBack = (step: Pick<HaStep, "what" | "do" | "targets">): boolean =>
  (step.what === "lights" && step.do !== "flash") || (step.what === "action" && step.targets.length > 0);

const haListsShape = z.object({
  /** Null when Home Assistant didn't share its list of areas: lights are listed one by one. */
  areas: z
    .array(z.object({ id, name, lights: z.number().int().nonnegative() }))
    .max(500)
    .nullable(),
  lights: z.array(z.object({ id, name, area: id.nullable(), colour: z.boolean() })).max(2000),
  scenes: z.array(z.object({ id, name })).max(2000),
  scripts: z.array(z.object({ id, name })).max(2000),
  /** How many actions Home Assistant offers. */
  actions: z.number().int().nonnegative(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HaLists extends z.output<typeof haListsShape> {}
export const haListsSchema: z.ZodType<HaLists, HaLists> = haListsShape;

/**
 * ShowSteward's client_id: the page on ShowSteward's website (site/home-assistant/) that names where Home Assistant may
 * send the browser back to. Home Assistant fetches it over the internet at every sign-in, so it has to stay online.
 */
export const HA_CLIENT_ID = "https://showsteward.com/home-assistant/";
/** Where the browser comes back to, on this computer, on a port the system picks for each sign-in. */
export const HA_RETURN_PATH = "/home-assistant/signed-in";
/**
 * The oldest Home Assistant that takes a sign-in from ShowSteward: PKCE came in 2026.10.0, and a loopback return
 * address on any port (RFC 8252) in 2026.10.1 (research 19).
 */
export const HA_SIGN_IN_VERSION = "2026.10.1";

/**
 * `signed-out`: Home Assistant ended ShowSteward's sign-in (unused for 90 days, or removed there).
 * `missing-key`: what it gave back isn't in this PC's secure store any more.
 * `different`: something answered at its address with another certificate than the one the streamer trusted, so
 * nothing was sent (as Hue's `different`).
 * `certificate-ended`, `certificate-early`: its certificate has ended, or isn't good yet, going by this PC's clock,
 * which may be what is wrong. Nothing was sent.
 */
export const HA_HEALTH = [
  "checking",
  "connected",
  "not-answering",
  "signed-out",
  "missing-key",
  "different",
  "certificate-ended",
  "certificate-early",
] as const;
export type HaHealth = (typeof HA_HEALTH)[number];

/** A SHA-256 fingerprint as Node gives it: "AB:CD:…", 32 pairs. */
export const HA_FINGERPRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const fingerprint = z.string().regex(HA_FINGERPRINT);

/**
 * A certificate this PC doesn't trust, from a Home Assistant at home (a self-signed one, or one from the streamer's
 * own authority), shown once so the streamer can trust it, as the Hue bridge's is remembered at pairing. Offered only
 * for an https address on the home network; trusting it pins that one certificate at that address only.
 */
export const haCertificateSchema = z.object({
  /** SHA-256, as the browser's certificate viewer shows it. */
  fingerprint,
  /** Who it is made out to (its common name), as it says; "" when it names nobody. */
  name: z.string().max(200),
  /** When it stops being good (ms); a certificate that has ended is never offered. */
  validTo: z.number().int().nullable(),
  /** True: ShowSteward already trusts another certificate at this address, and this one replaced it. */
  changed: z.boolean(),
});
export type HaCertificate = z.output<typeof haCertificateSchema>;

export const haFoundSchema = z.object({ name, address: z.string().max(LIGHTS_LIMITS.address), version: z.string().max(40) });
export type HaFound = z.output<typeof haFoundSchema>;

const haStateShape = z.object({
  /** False in a copy made for testing with no pretend Home Assistant. */
  available: z.boolean(),
  /** The address in use, as typed or found ("http://homeassistant.local:8123"). */
  address: z.string().max(LIGHTS_LIMITS.address).nullable(),
  /** Its name in Home Assistant ("Home") and version, as it last said. */
  name: z.string().max(LIGHTS_LIMITS.name).nullable(),
  version: z.string().max(40).nullable(),
  /** Signed in on Home Assistant's own page: as whom (their name in Home Assistant), and when. */
  auth: z.object({ kind: z.literal("signed-in"), user: z.string().max(LIGHTS_LIMITS.name).nullable(), madeAt: z.number().int().nonnegative() }).nullable(),
  /** The certificate trusted at the address in use, when it is one the streamer trusted (a self-signed one); null for any other. */
  certificate: z.object({ fingerprint }).nullable(),
  /** Null until signed in. */
  health: z.enum(HA_HEALTH).nullable(),
  finding: z.object({ phase: z.enum(["idle", "looking", "done"]), found: z.array(haFoundSchema).max(20) }),
  /** A sign-in waiting for the browser to come back: to which address, and when the wait ends. */
  signingIn: z.object({ address: z.string().max(LIGHTS_LIMITS.address), endsAt: z.number().int() }).nullable(),
  /** Why the last sign-in didn't finish, in words; null when it did, or none was tried. */
  signInProblem: z.string().max(400).nullable(),
  lists: haListsSchema.nullable(),
  listsAt: z.number().int().nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HaState extends z.output<typeof haStateShape> {}
export const haStateSchema: z.ZodType<HaState, HaState> = haStateShape;

export const haCheckParamsSchema = z.object({ address: z.string().min(1).max(LIGHTS_LIMITS.address) });
const haCheckResultShape = z.object({
  ok: z.boolean(),
  /** The address as ShowSteward will keep it. */
  address: z.string().max(LIGHTS_LIMITS.address).nullable(),
  version: z.string().max(40).nullable(),
  reason: z.string().max(400).nullable(),
  /** Not ok because this PC doesn't trust its certificate, and the streamer may trust it (homeAssistant.trust); else null. */
  certificate: haCertificateSchema.nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HaCheckResult extends z.output<typeof haCheckResultShape> {}
export const haCheckResultSchema: z.ZodType<HaCheckResult, HaCheckResult> = haCheckResultShape;
/**
 * "Trust this certificate": the fingerprint the streamer was shown. The Core looks again, and trusts the certificate
 * only when the one answering now has that fingerprint; it then checks Home Assistant answers there, as check does.
 */
export const haTrustParamsSchema = z.object({ address: z.string().min(1).max(LIGHTS_LIMITS.address), fingerprint });
/** Starts signing in at this address. Asked only by the window process, which opens `url` in the browser. */
export const haSignInParamsSchema = z.object({ address: z.string().min(1).max(LIGHTS_LIMITS.address) });
const haSignInResultShape = z.object({
  ok: z.boolean(),
  /** Home Assistant's own sign-in page, for the browser. */
  url: z.string().max(4000).nullable(),
  reason: z.string().max(400).nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HaSignInResult extends z.output<typeof haSignInResultShape> {}
export const haSignInResultSchema: z.ZodType<HaSignInResult, HaSignInResult> = haSignInResultShape;
/** "Change the address": the sign-in is never sent to a new address, which is signed in to again (owner, 2026-12-23). */
export const haMoveParamsSchema = z.object({ address: z.string().min(1).max(LIGHTS_LIMITS.address) });
const haMoveResultShape = z.object({
  ok: z.boolean(),
  /** True: it is the address in use, and ShowSteward is still signed in there. False: sign in to it. */
  same: z.boolean(),
  reason: z.string().max(400).nullable(),
  /** As check's: not ok because this PC doesn't trust the certificate there, which the streamer may trust. */
  certificate: haCertificateSchema.nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HaMoveResult extends z.output<typeof haMoveResultShape> {}
export const haMoveResultSchema: z.ZodType<HaMoveResult, HaMoveResult> = haMoveResultShape;
const haDisconnectResultShape = z.object({
  /** Home Assistant was told to end ShowSteward's sign-in; false when it didn't answer. */
  signedOutThere: z.boolean(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HaDisconnectResult extends z.output<typeof haDisconnectResultShape> {}
export const haDisconnectResultSchema: z.ZodType<HaDisconnectResult, HaDisconnectResult> = haDisconnectResultShape;
export const haTryParamsSchema = z.object({ light: id });

/** A detail an action takes, as Home Assistant describes it, drawn as a field where it can be. */
export const haFieldSchema = z.object({
  key: z.string().max(100),
  name: z.string().max(200),
  description: z.string().max(400),
  required: z.boolean(),
  /** How it is drawn: "other" only in JSON. */
  kind: z.enum(["number", "boolean", "select", "text", "other"]),
  min: z.number().nullable(),
  max: z.number().nullable(),
  unit: z.string().max(20).nullable(),
  options: z.array(z.object({ value: z.string().max(200), label: z.string().max(200) })).max(200),
});
export type HaField = z.output<typeof haFieldSchema>;

const haActionShape = z.object({
  /** "fan.turn_on". */
  id: z.string().max(200),
  /** "Fan: Turn on". */
  name: z.string().max(300),
  description: z.string().max(400),
  /** It takes a target (entities). */
  target: z.boolean(),
  fields: z.array(haFieldSchema).max(100),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HaAction extends z.output<typeof haActionShape> {}
export const haActionSchema: z.ZodType<HaAction, HaAction> = haActionShape;
/** An entity this Home Assistant user can see, for an action's target: "Desk fan", fan.desk_fan, in "fan". */
export const haEntitySchema = z.object({ id, name, domain: z.string().max(100) });
export type HaEntity = z.output<typeof haEntitySchema>;
/** Any action (S-17-ha): the actions, and the entities they can target. */
const haActionsShape = z.object({ actions: z.array(haActionSchema).max(5000), entities: z.array(haEntitySchema).max(10000) });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HaActions extends z.output<typeof haActionsShape> {}
export const haActionsSchema: z.ZodType<HaActions, HaActions> = haActionsShape;
