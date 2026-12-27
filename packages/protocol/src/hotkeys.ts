/**
 * Global hotkeys (roadmap 11.2; mock-ups S-20 Hotkeys and S-28's "Hotkeys and deck buttons"):
 * keyboard shortcuts bound to actions from the one action list (remote-actions.ts), working while
 * another program (a game, OBS) has focus.
 *
 * The Core keeps the bindings (settings area "hotkeys") and runs the actions. The window process
 * registers the keys with the system (Electron's globalShortcut), tells the Core which worked
 * (`hotkeys.report`) and which keys were pressed (`hotkeys.press`), and runs the window actions
 * itself. Two bindings on the same keys both run, and the second is flagged "Same as ...".
 *
 * Keys are kept as Electron accelerators in one spelling: modifiers in the order Ctrl, Alt,
 * Shift, Super (the Windows key), then one key: "Ctrl+Alt+P", "Ctrl+Alt+Right", "F13".
 */
import { z } from "zod";
import {
  isWindowAction,
  mixerActionParts,
  remoteActionIdSchema,
  remoteActionInputSchema,
  remoteActionsFor,
  type RemoteActionId,
  type RemoteActionInfo,
} from "./remote-actions.js";

export const HOTKEY_LIMITS = {
  maxBindings: 200,
  keys: 64,
  /** How long "press the keys you want" keeps the hotkeys switched off, at most. */
  captureMs: 60_000,
} as const;

const MODIFIERS = ["Ctrl", "Alt", "Shift", "Super"] as const;
export type HotkeyModifier = (typeof MODIFIERS)[number];

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const DIGITS = "0123456789".split("");
const F_KEYS = Array.from({ length: 24 }, (_, i) => `F${i + 1}`);
const NAMED = ["Space", "Up", "Down", "Left", "Right", "Home", "End", "PageUp", "PageDown", "Insert", "Delete", "Backspace", "Tab", "Enter", "Escape"];
const PUNCTUATION = ["Plus", "-", "=", "[", "]", ";", "'", ",", ".", "/", "\\", "`"];
const NUMPAD = [...DIGITS.map((d) => `num${d}`), "numdec", "numadd", "numsub", "nummult", "numdiv"];
/** The media keys of a keyboard, and of headphones, whose buttons and "taken off" arrive as the same keys ("Use the media buttons on my headphones and keyboard"). */
export const MEDIA_KEYS = { playPause: "MediaPlayPause", next: "MediaNextTrack", previous: "MediaPreviousTrack" } as const;
const MEDIA = Object.values(MEDIA_KEYS) as string[];

/** Every key a hotkey can end with, besides its modifiers. */
export const HOTKEY_KEYS: readonly string[] = [...LETTERS, ...DIGITS, ...F_KEYS, ...NAMED, ...PUNCTUATION, ...NUMPAD];
const KEY_SET = new Set(HOTKEY_KEYS);
/** Keys that may be a hotkey on their own: F13 to F24, which no game or app uses for itself. */
const ALONE = new Set(F_KEYS.slice(12));

/** Electron's other spellings, read as ours. */
const MODIFIER_ALIASES: Readonly<Record<string, HotkeyModifier>> = {
  ctrl: "Ctrl",
  control: "Ctrl",
  commandorcontrol: "Ctrl",
  cmdorctrl: "Ctrl",
  alt: "Alt",
  option: "Alt",
  shift: "Shift",
  super: "Super",
  meta: "Super",
  cmd: "Super",
  command: "Super",
};

export type ParsedKeys = { ok: true; keys: string; parts: string[] } | { ok: false; reason: string };

/**
 * Reads a shortcut ("ctrl+alt+p", "Control+Alt+P") into the one spelling, or says plainly why it
 * can't be a hotkey: it needs Ctrl, Alt or the Windows key, so typing in a game or chat never
 * sets one off (F13 to F24 may be used alone).
 */
export function parseHotkey(text: string): ParsedKeys {
  let source = text.trim();
  let plusKey = false;
  // "Ctrl+Alt++" means Ctrl, Alt and the plus key.
  if (source === "+") {
    plusKey = true;
    source = "";
  } else if (source.endsWith("++")) {
    plusKey = true;
    source = source.slice(0, -2);
  }
  const raw = source
    .split("+")
    .map((b) => b.trim())
    .filter((b) => b !== "");
  if (plusKey) raw.push("Plus");
  if (raw.length === 0) return { ok: false, reason: "Press the keys you want." };
  const mods = new Set<HotkeyModifier>();
  let key: string | null = null;
  for (const bit of raw) {
    const mod = MODIFIER_ALIASES[bit.toLowerCase()];
    if (mod) {
      mods.add(mod);
      continue;
    }
    if (key !== null) return { ok: false, reason: "A hotkey is one key with Ctrl, Alt, Shift or the Windows key." };
    key = canonicalKey(bit);
    if (key === null) return { ok: false, reason: `ShowSteward can't use "${bit.slice(0, 20)}" in a hotkey.` };
  }
  if (key === null) return { ok: false, reason: "Add a letter, number or other key to the Ctrl, Alt or Shift." };
  if (!mods.has("Ctrl") && !mods.has("Alt") && !mods.has("Super") && !ALONE.has(key))
    return { ok: false, reason: "Use Ctrl or Alt with it, so typing in your game or chat never sets it off. F13 to F24 can be used alone." };
  const parts = [...MODIFIERS.filter((m) => mods.has(m)), key];
  return { ok: true, keys: parts.join("+"), parts };
}

function canonicalKey(bit: string): string | null {
  if (bit.length === 1) {
    const upper = bit.toUpperCase();
    if (KEY_SET.has(upper)) return upper;
    if (bit === "+") return "Plus";
    return KEY_SET.has(bit) ? bit : null;
  }
  const lower = bit.toLowerCase();
  const found = HOTKEY_KEYS.find((k) => k.toLowerCase() === lower);
  if (found) return found;
  const aliases: Record<string, string> = {
    arrowup: "Up",
    arrowdown: "Down",
    arrowleft: "Left",
    arrowright: "Right",
    spacebar: "Space",
    esc: "Escape",
    return: "Enter",
    del: "Delete",
    ins: "Insert",
    pgup: "PageUp",
    pgdn: "PageDown",
  };
  return aliases[lower] ?? null;
}

/** A media key's name ("MediaPlayPause"), which only "Use the media buttons" binds. */
export const isMediaKey = (keys: string): boolean => MEDIA.includes(keys);

/** How a key is shown in a key cap (S-20): arrows as arrows, the Windows key as "Win". */
export function keyCapText(part: string): string {
  const caps: Record<string, string> = {
    Up: "↑",
    Down: "↓",
    Left: "←",
    Right: "→",
    Super: "Win",
    Plus: "+",
    PageUp: "Page Up",
    PageDown: "Page Down",
    Escape: "Esc",
  };
  const cap = caps[part];
  if (cap) return cap;
  const num = /^num(\d)$/.exec(part);
  if (num) return `Num ${num[1]}`;
  return part;
}

/** A hotkey row for one of the mixer's sounds (decision 81): "Game: louder", 'Mute or unmute "Game" in your headphones'. */
export function mixerActionLabel(action: string, sound: string): string {
  const parts = mixerActionParts(action);
  const where = parts?.ears ? " in your headphones" : "";
  return parts?.does === "mute" ? `Mute or unmute "${sound}"${where}` : `${sound}: ${parts?.does ?? "volume"}${where}`;
}

/** "Ctrl + Alt + P", for screen readers and toasts. */
export const hotkeyWords = (keys: string): string => keys.split("+").map(keyCapText).join(" + ");

export const hotkeyKeysSchema = z
  .string()
  .max(HOTKEY_LIMITS.keys)
  .refine((k) => {
    const parsed = parseHotkey(k);
    return parsed.ok && parsed.keys === k;
  }, "not a hotkey in ShowSteward's spelling");

/** A short id: the action's own id for the starting set's rows, "hk-" and random letters for added ones. */
export const hotkeyIdSchema = z.string().regex(/^[a-z][a-z0-9.-]{0,47}$/, "not a hotkey id");

// ---------------------------------------------------------------- settings

export const hotkeyBindingSchema = z.object({
  id: hotkeyIdSchema,
  action: remoteActionIdSchema,
  input: remoteActionInputSchema,
  /** null: "Not set". */
  keys: hotkeyKeysSchema.nullable(),
});
export type HotkeyBinding = z.output<typeof hotkeyBindingSchema>;

export const hotkeysSettingsSchema = z.object({
  bindings: z.array(hotkeyBindingSchema).max(HOTKEY_LIMITS.maxBindings),
  /** "Use the media buttons on my headphones and keyboard": play, pause and skip control ShowSteward's music. */
  mediaKeys: z.boolean(),
});
export type HotkeysSettings = z.output<typeof hotkeysSettingsSchema>;

/**
 * S-20's starting set: the rows every streamer has, whether or not keys are set, and their keys.
 * "Reset all" puts these back and removes the rows added since.
 */
export const STARTING_HOTKEYS: readonly { action: RemoteActionId; keys: string | null }[] = [
  // Decision record 45: pressed twice within 2 seconds, unless S-33 says once. Undo starts unset, so it can't be pressed by mistake.
  { action: "panic.press", keys: "Ctrl+Alt+Shift+P" },
  { action: "panic.undo", keys: null },
  // S-37: the running order's three, with no keys to start with.
  { action: "shows.next", keys: null },
  { action: "shows.back", keys: null },
  { action: "shows.start-end", keys: null },
  { action: "alerts.pause", keys: "Ctrl+Alt+P" },
  { action: "alerts.skip", keys: "Ctrl+Alt+S" },
  { action: "alerts.replay", keys: null },
  { action: "music.play-pause", keys: "Ctrl+Alt+Space" },
  { action: "music.next", keys: "Ctrl+Alt+Right" },
  { action: "music.volume-up", keys: "Ctrl+Alt+Up" },
  { action: "music.volume-down", keys: "Ctrl+Alt+Down" },
  { action: "windows.dashboard", keys: "Ctrl+Alt+I" },
  { action: "windows.compact", keys: null },
];

export const STARTING_HOTKEYS_SETTINGS: HotkeysSettings = {
  bindings: STARTING_HOTKEYS.map((h) => ({ id: h.action, action: h.action, input: {}, keys: h.keys })),
  mediaKeys: true,
};

/**
 * Kept hotkeys from before a row joined the starting set: the row is added, with its starting keys
 * unless another row has them already.
 */
export function withStartingHotkeys(settings: HotkeysSettings): HotkeysSettings {
  const missing = STARTING_HOTKEYS.filter((h) => !settings.bindings.some((b) => b.id === h.action));
  if (missing.length === 0) return settings;
  const used = new Set(settings.bindings.map((b) => b.keys));
  const added = missing.map((h) => ({ id: h.action, action: h.action, input: {}, keys: h.keys !== null && used.has(h.keys) ? null : h.keys }));
  return { ...settings, bindings: [...added, ...settings.bindings].slice(0, HOTKEY_LIMITS.maxBindings) };
}

/** Rows of the starting set can't be removed, only cleared. */
export const isStartingHotkey = (id: string): boolean => STARTING_HOTKEYS.some((h) => h.action === id);

/**
 * What S-20's "Add a hotkey for a command, effect or rule" offers: a command, effect or rule, and
 * every other action a hotkey can run that is not in the starting set (OBS, Twitch, chat modes,
 * polls, shield mode, Read aloud, counters). Not a filter, a saved poll or a saved prediction: those
 * are set up on a deck button (S-22).
 */
export const ADDABLE_HOTKEY_ACTIONS: readonly RemoteActionInfo[] = remoteActionsFor("hotkey").filter(
  (a) => !isStartingHotkey(a.id) && !isWindowAction(a.id) && a.target !== "filter" && a.target !== "poll" && a.target !== "prediction",
);
export const isAddableHotkey = (action: string): boolean => ADDABLE_HOTKEY_ACTIONS.some((a) => a.id === action);

// ---------------------------------------------------------------- what the screens see

/**
 * A row's state. working: registered. taken: the system refused it (another program has it).
 * same: another ShowSteward hotkey has the same keys (both run). not-set: no keys. waiting: the
 * window process has not registered it yet, or isn't running. unavailable: this system can't
 * have global hotkeys (Linux on Wayland).
 */
export const HOTKEY_STATUSES = ["working", "taken", "same", "not-set", "waiting", "unavailable"] as const;
export type HotkeyStatus = (typeof HOTKEY_STATUSES)[number];

export const hotkeyRowSchema = hotkeyBindingSchema.extend({
  /** What the row says: "Pause or resume alerts", "Run !hype", 'Play "Confetti burst"', "Deaths: add 1". */
  label: z.string().max(200),
  status: z.enum(HOTKEY_STATUSES),
  /** For "same": the other row's label ("Same as Run !hype"). */
  sameAs: z.string().max(200).nullable(),
  /** In the starting set: cleared, never removed. */
  starting: z.boolean(),
  /** What it points at has gone (a deleted command): it does nothing until changed. */
  missing: z.boolean(),
});
export type HotkeyRow = z.output<typeof hotkeyRowSchema>;

export const hotkeysStateSchema = z.object({
  rows: z.array(hotkeyRowSchema).max(HOTKEY_LIMITS.maxBindings),
  mediaKeys: z.boolean(),
  /** "press the keys you want" is open in a window: every hotkey is let go until it closes. */
  capturing: z.boolean(),
  /** Goes up with each "Try again", so the window process registers everything again. */
  attempt: z.number().int().nonnegative(),
  /** The window process is holding the hotkeys (null: it has not said yet). */
  host: z.object({ running: z.boolean(), available: z.boolean() }),
});
export type HotkeysState = z.output<typeof hotkeysStateSchema>;

// ---------------------------------------------------------------- method shapes

export const hotkeySetParamsSchema = z.union([
  /** A row by its id. */
  z.object({ id: hotkeyIdSchema, keys: z.string().max(HOTKEY_LIMITS.keys).nullable() }),
  /** The row for this action and input (a counter's "Add 1"), made if there is none. */
  z.object({ action: remoteActionIdSchema, input: remoteActionInputSchema, keys: z.string().max(HOTKEY_LIMITS.keys).nullable() }),
]);
export type HotkeySetParams = z.output<typeof hotkeySetParamsSchema>;

/** What the window process managed to register: each set of keys, and whether the system let it. */
export const hotkeysReportSchema = z.object({
  pid: z.number().int().positive(),
  /** false: this system can't have global hotkeys. */
  available: z.boolean(),
  results: z.array(z.object({ keys: z.string().max(HOTKEY_LIMITS.keys), ok: z.boolean() })).max(HOTKEY_LIMITS.maxBindings + 3),
});
export type HotkeysReport = z.output<typeof hotkeysReportSchema>;
