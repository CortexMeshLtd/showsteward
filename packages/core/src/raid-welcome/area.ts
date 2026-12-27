import { RAID_WELCOME_DEFAULTS, raidWelcomeNowSchema, raidWelcomeSettingsSchema, type RaidWelcomeNow, type RaidWelcomeSettings } from "@showsteward/protocol";
import type { SourceMemory } from "../obs-sources/index.js";
import type { Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";

/** S-43: what Welcome them does, the clip, and when it is offered. */
export const raidWelcomeArea = defineArea<RaidWelcomeSettings>({
  name: "raid-welcome",
  version: 1,
  defaults: RAID_WELCOME_DEFAULTS,
  parse: (data) => raidWelcomeSettingsSchema.parse(data),
});

/** This PC's: what a welcome will put back, and its clip's source in OBS. Never in a set-up file. */
export const raidWelcomeNowArea = defineArea<RaidWelcomeNow>({
  name: "raid-welcome-now",
  version: 1,
  defaults: { chat: null, clipSources: [], offers: [] },
  parse: (data) => raidWelcomeNowSchema.parse(data),
});

/** The clip source's OBS UUIDs, kept in raid-welcome-now. */
export function clipSourceMemory(settings: Pick<Settings, "get" | "update">, logger: Logger): SourceMemory {
  const save = (change: (uuids: string[]) => string[]): void =>
    void settings
      .update(raidWelcomeNowArea, (now) => ({ ...now, clipSources: change(now.clipSources).slice(0, 50) }))
      .catch((err: unknown) => logger.warn("could not remember the clip's source", { error: err }));
  return {
    list: () => settings.get(raidWelcomeNowArea).clipSources,
    add: (uuid) => save((uuids) => [uuid, ...uuids.filter((u) => u !== uuid)]),
    forget: (uuid) => save((uuids) => uuids.filter((u) => u !== uuid)),
  };
}
