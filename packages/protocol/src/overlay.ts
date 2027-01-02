/**
 * Messages between the overlay server and an overlay page running in OBS.
 *
 * The two directions are separate unions on purpose (architecture section 10):
 * the server sends state and instructions; a page may only say it is ready and
 * report its status. Nothing a page sends can control anything.
 *
 * Flow: server sends `hello` on connect; the page answers `ready` with its own
 * protocolVersion; the server then sends a `state` snapshot and `event`s; the
 * page sends `status` reports from time to time.
 */
import { z } from "zod";
import { streamEventSchema } from "./events.js";
import { mixerPageLinkSchema } from "./mixer.js";
import { lookOverReportSchema } from "./alert-sample.js";
import { ALERT_REPORTS_MAX, alertCardReportSchema, alertLookReportSchema, LOOK_REPORTS_MAX, lookReportSchema } from "./widget-looks.js";
import { decodeMessage, OVERLAY_MAX_INBOUND_BYTES, OVERLAY_MAX_OUTBOUND_BYTES, type Result } from "./validate.js";
import { PROTOCOL_VERSION } from "./version.js";

const protocolVersion = z.number().int().positive();

// ---- Whose page it is ----

/**
 * The page key: what the overlay's and the music's addresses have after the "?" when ShowSteward gave them out. Any program on this PC
 * can open the overlay's page and call itself OBS. Only one with the key is told where to send its sound (decision 81), what a replay
 * or a reading is called, or gets the music (docs/v2/02-architecture.md, section 10). A page takes it out of its address at once and
 * says it beside the feed's address, never in it: OBS writes addresses in its log.
 */
export const PAGE_KEY_PARAM = "key";
/** What a page key looks like. Anything else is no key, and is never sent. */
export const PAGE_KEY = /^[A-Za-z0-9_-]{32,128}$/;

/** An address without its key: for showing, the log, and anything that leaves ShowSteward. */
export const withoutPageKey = (address: string): string =>
  address.replace(/([?&])key=[^&#]*(&?)/g, (_all, start: string, next: string) => (next === "" ? "" : start));

// ---- Server -> page ----

/**
 * The overlay page build the Core serves: an id the page build script makes from the page's files
 * (packages/player/scripts/build-page.mjs), baked into the page and written beside it as
 * OVERLAY_PAGE_BUILD_FILE. A page whose own build differs from the one in `hello` is old code still
 * running in OBS after an update, and reloads itself once. Optional: an older Core sends none.
 */
export const overlayPageBuildSchema = z.string().regex(/^[a-z0-9-]{1,64}$/, "a page build is a short lower-case id");
/** The file in the overlay page folder that names its build: {"build": "<id>"}. */
export const OVERLAY_PAGE_BUILD_FILE = "page-build.json";

/** One run of the Core, from start to stop or crash. */
const coreRunSchema = z.string().min(1).max(64);

/**
 * `run`: which run of the Core this is. A page that meets a new one after a crash takes off
 * whatever only the old one could have hidden. Optional: an older Core sends none.
 */
const hello = z.object({ kind: z.literal("hello"), protocolVersion, pageBuild: overlayPageBuildSchema.optional(), run: coreRunSchema.optional() });
/**
 * Full state for the page. Placeholder until the player shell (roadmap 4.1) defines its shape. `mixer`: where its sound goes
 * (decision 81), said only to a page in OBS; absent or null: it plays it itself.
 */
const state = z.object({ kind: z.literal("state"), state: z.unknown(), mixer: mixerPageLinkSchema.optional() });
const event = z.object({ kind: z.literal("event"), event: streamEventSchema });

export const overlayServerMessageSchema = z.discriminatedUnion("kind", [hello, state, event]);
export type OverlayServerMessage = z.output<typeof overlayServerMessageSchema>;
export const OVERLAY_SERVER_MESSAGE_KINDS = ["hello", "state", "event"] as const;

// ---- Page -> server: status reports only ----

/** Which overlay page this is, e.g. "overlay" or "music". */
export const overlayNameSchema = z
  .string()
  .max(32)
  .regex(/^[a-z][a-z0-9-]*$/, "overlay name must be a lower-case word");

const ready = z.object({ kind: z.literal("ready"), protocolVersion, overlay: overlayNameSchema });
const status = z.object({
  kind: z.literal("status"),
  fps: z.number().min(0).max(1000),
  visible: z.boolean(),
  errors: z.array(z.string().max(500)).max(20),
  /** Decision 72: how the widgets' own looks are doing (O-34). Left out by a page with none. */
  looks: z.array(lookReportSchema).max(LOOK_REPORTS_MAX).optional(),
  /** The same for alerts (O-35): the looks kept ready, and the last alerts whose look didn't show all of it. */
  alertLooks: z
    .object({
      looks: z.array(alertLookReportSchema).max(ALERT_REPORTS_MAX.looks),
      cards: z.array(alertCardReportSchema).max(ALERT_REPORTS_MAX.cards),
      /** Only from the Studio's preview: the look it was given to look at out of sight. */
      over: lookOverReportSchema.optional(),
    })
    .optional(),
});

export const overlayPageMessageSchema = z.discriminatedUnion("kind", [ready, status]);
export type OverlayPageMessage = z.output<typeof overlayPageMessageSchema>;
export type OverlayStatusReport = z.output<typeof status>;
export const OVERLAY_PAGE_MESSAGE_KINDS = ["ready", "status"] as const;

/** Overlay server side: decode raw text from a page. Refuses anything but ready and status. */
export function decodeOverlayPageMessage(raw: string, maxBytes = OVERLAY_MAX_INBOUND_BYTES): Result<OverlayPageMessage> {
  return decodeMessage(raw, overlayPageMessageSchema, { maxBytes, kinds: OVERLAY_PAGE_MESSAGE_KINDS, sender: "an overlay page" });
}

/** Page side: decode raw text from the overlay server. */
export function decodeOverlayServerMessage(raw: string, maxBytes = OVERLAY_MAX_OUTBOUND_BYTES): Result<OverlayServerMessage> {
  return decodeMessage(raw, overlayServerMessageSchema, { maxBytes, kinds: OVERLAY_SERVER_MESSAGE_KINDS, sender: "the overlay server" });
}

export function overlayHelloMessage(version: number = PROTOCOL_VERSION, pageBuild: string | null = null, run: string | null = null): OverlayServerMessage {
  return { kind: "hello", protocolVersion: version, ...(pageBuild === null ? {} : { pageBuild }), ...(run === null ? {} : { run }) };
}
