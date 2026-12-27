/**
 * What the chat filters keep.
 *
 * - "chat-filters": the streamer's settings (S-34, S-35). `sites` is null until it is changed: the
 *   usual ones are worked out from who is signed in. It travels in a set-up file.
 * - "family-friendly": whether the switch is on, and how everything was before it. It stays on this
 *   PC, because it is about one channel on Twitch. How things were is written before anything is
 *   changed, so a ShowSteward that closes half way can still put everything back.
 */
import {
  familyFriendlySchema,
  storedChatFiltersSchema,
  type ChatFilterSettings,
  type FamilyFriendly,
  type StoredChatFilters as StoredFilters,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** Everything starts off (decision record 54). */
export const CHAT_FILTER_DEFAULTS: StoredFilters = {
  swearing: { on: false, level: "everyday", never: [], says: "{user}, please keep it family friendly." },
  links: { on: false, sites: null, permitSeconds: 60, disguised: true, says: "{user}, links aren't allowed here. Ask a mod first." },
  capitals: { on: false, percent: 70, shortest: 12, says: "{user}, fewer capitals please." },
  emotes: { on: false, most: 8, says: "{user}, fewer emotes please." },
  steps: [0, 60, 600],
  sayWhy: "sometimes",
  leaveAlone: { vips: false, subscribers: false },
  cover: false,
};

type Schema<T> = {
  safeParse(data: unknown): { success: true; data: T } | { success: false; error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] } };
};

function read<T>(schema: Schema<T>, what: string, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw new Error(`${what}: ${issue ? `${issue.path.map(String).join(".") || "value"} ${issue.message}` : "not valid"}`);
}

export const chatFiltersArea = defineArea<StoredFilters>({
  name: "chat-filters",
  version: 1,
  defaults: CHAT_FILTER_DEFAULTS,
  parse: (data) => read(storedChatFiltersSchema, "chat filter settings", data),
});

export const familyFriendlyArea = defineArea<FamilyFriendly>({
  name: "family-friendly",
  version: 1,
  defaults: { on: false, before: null, twitch: {} },
  parse: (data) => read(familyFriendlySchema, "family friendly", data),
});

/** The settings as windows and the filters see them, with the usual sites filled in. */
export function withSites(stored: StoredFilters, usual: () => string[]): ChatFilterSettings {
  return { ...stored, links: { ...stored.links, sites: stored.links.sites ?? usual() } };
}
