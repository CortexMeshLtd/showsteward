/** The `web-player` settings area: whether it is on, the streamer's own sites, and presets that were withdrawn. */
import { MUSIC_LIMITS, type MusicLabel } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export interface StoredSite {
  id: string;
  name: string;
  url: string;
  /** Follows the music library's, which is the one that counts, so it is right in a set-up file too. */
  label: MusicLabel;
}

export interface WebPlayerSettings {
  on: boolean;
  /** The streamer's own. The presets are WEB_PRESETS. */
  sites: StoredSite[];
  /** Presets whose provider asked for them to go, as last heard (decision record 50). */
  withdrawn: { id: string; why: string }[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v !== "" && v.length <= max ? v : null);

/**
 * The address is checked again when a page is opened, so one that no longer may be opened is kept and
 * refused there with its reason. Here it only has to be an address.
 */
function site(v: unknown): StoredSite | null {
  if (!isObject(v)) return null;
  const id = text(v.id, 64);
  const name = text(v.name, 60);
  const url = text(v.url, 500);
  if (!id || !/^site-[a-z0-9]{4,32}$/.test(id) || !name || !url || !URL.canParse(url)) return null;
  return { id, name, url, label: v.label === "stream" ? "stream" : "listen-only" };
}

const list = <T extends { id: string }>(v: unknown, max: number, item: (x: unknown) => T | null): T[] => {
  const seen = new Map<string, T>();
  for (const raw of Array.isArray(v) ? v : []) {
    const parsed = item(raw);
    if (parsed && seen.size < max && !seen.has(parsed.id)) seen.set(parsed.id, parsed);
  }
  return [...seen.values()];
};

export const webPlayerArea = defineArea<WebPlayerSettings>({
  name: "web-player",
  version: 1,
  defaults: { on: true, sites: [], withdrawn: [] },
  parse(data) {
    if (!isObject(data)) throw new Error("web player settings must be an object");
    return {
      on: typeof data.on === "boolean" ? data.on : true,
      sites: list(data.sites, MUSIC_LIMITS.sites - 1, site),
      withdrawn: list(data.withdrawn, MUSIC_LIMITS.sites, (v) => {
        const id = isObject(v) ? text(v.id, 64) : null;
        const why = isObject(v) ? text(v.why, 300) : null;
        return id && why ? { id, why } : null;
      }),
    };
  },
});

/** The sites that come with ShowSteward. */
export const WEB_PRESETS = [
  {
    id: "epidemic-sound",
    name: "Epidemic Sound",
    url: "https://www.epidemicsound.com/",
    hint: "needs your own subscription",
  },
] as const;
