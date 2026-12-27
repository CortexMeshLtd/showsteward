/**
 * The quote book's settings (S-52, decision record 63): the switch, who can add and who can bring quotes up, the
 * wait, the other names for !quote and what it says. No viewer's name is in here, so it travels in a set-up file
 * and a support bundle like the built-in commands' settings. The quotes themselves are `quotes` (../settings-import/stores.ts).
 *
 * Each field is read on its own: one that can't be used falls back to the drawn default and the rest are kept.
 */
import { QUOTE_LEVELS, QUOTE_REPLIES, QUOTE_STARTING_SETTINGS, QUOTES_LIMITS, type QuoteLevel, type QuoteSettings } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** A command word as typed on S-52: lower case, without "!". Null when it cannot be one. */
export function quoteWord(value: string): string | null {
  const word = value.trim().replace(/^!+/, "").toLowerCase();
  return /^[a-z0-9_]{1,50}$/.test(word) ? word : null;
}

/** One of the streamer's own roles' ids (protocol regulars.ts `ownRoleIdSchema`). */
const ROLE_ID = /^[a-z0-9-]{1,40}$/;

const level = (v: unknown, fallback: QuoteLevel): QuoteLevel =>
  typeof v === "string" && (QUOTE_LEVELS as readonly string[]).includes(v) ? (v as QuoteLevel) : fallback;

export function readQuoteSettings(data: unknown): QuoteSettings {
  const d = QUOTE_STARTING_SETTINGS;
  if (!isObj(data)) return { ...d, addRoles: [...d.addRoles], aliases: [...d.aliases], replies: { ...d.replies } };
  const aliases = Array.isArray(data.aliases)
    ? [...new Set(data.aliases.flatMap((a) => (typeof a === "string" ? (quoteWord(a) ?? []) : [])))]
        .filter((a) => a !== "quote")
        .slice(0, QUOTES_LIMITS.aliases)
    : [...d.aliases];
  const replies = isObj(data.replies) ? data.replies : {};
  return {
    on: typeof data.on === "boolean" ? data.on : d.on,
    addBy: level(data.addBy, d.addBy),
    // Added with the streamer's own roles (decision record 63): settings from before have none.
    addRoles: Array.isArray(data.addRoles)
      ? [...new Set(data.addRoles.filter((r): r is string => typeof r === "string" && ROLE_ID.test(r)))].slice(0, QUOTES_LIMITS.roles)
      : [...d.addRoles],
    askBy: level(data.askBy, d.askBy),
    waitSeconds:
      Number.isInteger(data.waitSeconds) && (data.waitSeconds as number) >= 0 ? Math.min(data.waitSeconds as number, QUOTES_LIMITS.waitSeconds) : d.waitSeconds,
    aliases,
    replies: Object.fromEntries(
      QUOTE_REPLIES.map((k) => [k, typeof replies[k] === "string" ? replies[k].slice(0, QUOTES_LIMITS.reply) : d.replies[k]]),
    ) as QuoteSettings["replies"],
  };
}

export const quoteSettingsArea = defineArea<QuoteSettings>({
  name: "quote-settings",
  version: 1,
  defaults: readQuoteSettings(undefined),
  parse: readQuoteSettings,
});
