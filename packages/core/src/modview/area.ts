/**
 * The mod view's settings (decision record 64), in two areas. Both grant or record access by people, so neither ever
 * leaves this PC: NEVER_EXPORTED (a set-up file from somebody else must not give anyone the mod view, lessons 61 and
 * 110) and BUNDLE_LEFT_OUT (they name the streamer's mods).
 *
 * - `mod-view`: S-55's switch, Twitch's mods with each one's switch, level and ticks, and the devices each mod used
 *   (modViewSettingsSchema). Each mod and each device is read on its own: one that can't be used is left out and the
 *   rest are kept (refuse, don't clean).
 * - `mod-view-held`: what the held changes of MV-09 left behind (D-51): clashes waiting for the streamer, outcomes the
 *   copies tell each mod, and held changes answered here but not yet reported to the relay as handled; and which
 *   channel the list of mods was last read for, so a list is never used for another channel signed in since.
 *
 * The channel's key pair, the relay's key for the channel and this ShowSteward's own device key are in the password
 * store (link.ts), never here.
 */
import {
  MODVIEW_LIMITS,
  MODVIEW_STARTING_SETTINGS,
  modActionSchema,
  modClashSchema,
  modCopySchema,
  modDeviceSchema,
  modEntrySchema,
  modHeldInsideSchema,
  modLoginSchema,
  modUserIdSchema,
  modViewSettingsSchema,
  type ModClash,
  type ModCopy,
  type ModDevice,
  type ModEntry,
  type ModHeldInside,
  type ModViewSettings,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Every mod and device on its own; a mod twice keeps the first. */
export function readModViewSettings(data: unknown): ModViewSettings {
  const whole = modViewSettingsSchema.safeParse(data);
  if (whole.success && new Set(whole.data.mods.map((m) => m.userId)).size === whole.data.mods.length) return whole.data;
  if (!isObj(data)) return { ...MODVIEW_STARTING_SETTINGS, mods: [], devices: {} };
  const mods: ModEntry[] = [];
  const ids = new Set<string>();
  for (const item of Array.isArray(data.mods) ? data.mods : []) {
    const read = modEntrySchema.safeParse(item);
    if (!read.success || ids.has(read.data.userId) || mods.length >= MODVIEW_LIMITS.mods) continue;
    ids.add(read.data.userId);
    mods.push(read.data);
  }
  const devices: Record<string, ModDevice[]> = {};
  if (isObj(data.devices))
    for (const [userId, list] of Object.entries(data.devices)) {
      if (!modUserIdSchema.safeParse(userId).success || !Array.isArray(list)) continue;
      const kept = list.flatMap((d) => {
        const read = modDeviceSchema.safeParse(d);
        return read.success ? [read.data] : [];
      });
      if (kept.length > 0) devices[userId] = kept.slice(-MODVIEW_LIMITS.devicesPerMod);
    }
  const modsReadAt = typeof data.modsReadAt === "number" && Number.isInteger(data.modsReadAt) && data.modsReadAt >= 0 ? data.modsReadAt : null;
  return { on: data.on === true, mods, modsReadAt, devices };
}

export const modViewArea = defineArea<ModViewSettings>({
  name: "mod-view",
  version: 1,
  defaults: readModViewSettings(undefined),
  parse: readModViewSettings,
  // A list of people: an old copy would keep mods Twitch has since dropped.
  oneBackup: true,
  // A backup put back never switches the mod view on or off by itself.
  keepRunning: (next, now) => ({ ...next, on: now.on }),
});

// ---------------------------------------------------------------- held changes' leftovers (D-51, MV-09)

/** One outcome as the copy carries it (modCopySchema). */
const outcomeSchema = modCopySchema.shape.outcomes.element;
export type HeldOutcome = ModCopy["outcomes"][number];
const uuidSchema = modClashSchema.shape.id;

/** A clash waiting for the streamer, with the change it is about, so Use theirs can make it later. */
export interface KeptClash {
  clash: ModClash;
  inside: ModHeldInside;
  /** The Activity line "Not now" left, with Choose (desk.noteClashLater); it goes when the clash is answered. */
  lineId?: string;
}

export interface ModViewHeld {
  /** The Twitch login whose moderators `mod-view` lists; null before the first read. */
  channel: string | null;
  clashes: KeptClash[];
  /** By mod user id: what happened to their held changes at the last start, for their copy (MV-09). Newest last. */
  outcomes: Record<string, HeldOutcome[]>;
  /** Answered here (made or not); the relay is told "handled" once it is connected, and then they go. */
  handled: { id: string; made: boolean }[];
}

const EMPTY_HELD: ModViewHeld = { channel: null, clashes: [], outcomes: {}, handled: [] };
const MOST_HANDLED = 1000;

export function readModViewHeld(data: unknown): ModViewHeld {
  if (!isObj(data)) return { channel: null, clashes: [], outcomes: {}, handled: [] };
  const clashes: KeptClash[] = [];
  const ids = new Set<string>();
  for (const item of Array.isArray(data.clashes) ? data.clashes : []) {
    if (!isObj(item)) continue;
    const clash = modClashSchema.safeParse(item.clash);
    // The change itself must still be one the mod view knows (lesson 31).
    const inside = modHeldInsideSchema.safeParse(item.inside);
    if (!clash.success || !inside.success || ids.has(clash.data.id) || !modActionSchema.safeParse(inside.data.action).success) continue;
    if (clashes.length >= MODVIEW_LIMITS.mods * MODVIEW_LIMITS.heldPerMod) break;
    ids.add(clash.data.id);
    const lineId = typeof item.lineId === "string" && item.lineId.length > 0 && item.lineId.length <= 200 ? item.lineId : undefined;
    clashes.push({ clash: clash.data, inside: inside.data, ...(lineId ? { lineId } : {}) });
  }
  const outcomes: Record<string, HeldOutcome[]> = {};
  if (isObj(data.outcomes))
    for (const [userId, list] of Object.entries(data.outcomes)) {
      if (!modUserIdSchema.safeParse(userId).success || !Array.isArray(list)) continue;
      const kept = list.flatMap((o) => {
        const read = outcomeSchema.safeParse(o);
        return read.success ? [read.data] : [];
      });
      if (kept.length > 0) outcomes[userId] = kept.slice(-MODVIEW_LIMITS.heldPerMod);
    }
  const handled = (Array.isArray(data.handled) ? data.handled : [])
    .filter((h): h is { id: string; made: boolean } => isObj(h) && uuidSchema.safeParse(h.id).success && typeof h.made === "boolean")
    .slice(-MOST_HANDLED)
    .map((h) => ({ id: h.id, made: h.made }));
  const channel = modLoginSchema.safeParse(data.channel);
  return { channel: channel.success ? channel.data : null, clashes, outcomes, handled };
}

export const modViewHeldArea = defineArea<ModViewHeld>({
  name: "mod-view-held",
  version: 1,
  defaults: { ...EMPTY_HELD },
  parse: readModViewHeld,
  oneBackup: true,
});

export { MOST_HANDLED };
