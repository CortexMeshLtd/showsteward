/**
 * The settings area "profiles" (S-02 Profiles; protocol profiles.ts): the profiles' names, which is in use, the set-up of
 * each one not in use (area by area, as each area's own version wrote it), and the undo record of a switch under way.
 *
 * Who it is about: this PC and the streamer. It holds the streamer's set-ups, which can name viewers only where those
 * areas themselves do (a counter's last change, who ran a command last), so it never leaves this PC in a set-up file
 * (NEVER_EXPORTED) or a support bundle (BUNDLE_LEFT_OUT), and goes in a whole backup (decision 67), so a restore brings
 * the profiles back. It never comes from somebody else: a set-up file comes in as a new profile through profiles.add,
 * with every check an import makes (lesson 110). Windows never write it whole (it is not in WINDOW_WRITABLE_AREAS).
 */
import { PROFILES_DEFAULTS, profilesSettingsSchema, type ProfilesSettings } from "@showsteward/protocol";
import { defineArea, interpret, type AreaDefinition, type SettingsDocument } from "../settings/index.js";

export const profilesArea = defineArea<ProfilesSettings>({
  name: "profiles",
  version: 1,
  defaults: PROFILES_DEFAULTS,
  parse: (data) => profilesSettingsSchema.parse(data),
});

/**
 * A whole backup that may have come from somewhere else (decision 67, "Coming back held"): each stored profile's rules
 * and running orders arrive as the live ones do, through their own area's forExport, which holds the steps that need a
 * look and takes out what belongs to another PC (lesson 24: the same check on the second way in). Its widgets' own looks
 * (decision 72) are held too, by theirs. One of those three that can't be read here, or comes from a newer ShowSteward,
 * can't be held either, and would come to life unheld after an update: it is left out.
 */
export function profilesArriving(value: unknown, defs: ReadonlyMap<string, AreaDefinition<unknown>>): unknown {
  const profiles = value as ProfilesSettings;
  const held = (area: string, doc: SettingsDocument): SettingsDocument | null => {
    if (area !== "rules" && area !== "shows" && area !== "widget-looks") return doc;
    const def = defs.get(area);
    if (!def) return null;
    const asLive = (own: unknown): unknown => (area === "widget-looks" ? def.fromBackup?.(own, def.defaults) : def.forExport?.(own)) ?? own;
    const read = interpret(def, JSON.stringify(doc));
    return read.kind === "ok" ? { schemaVersion: def.version, data: asLive(read.value) } : null;
  };
  const stored: Record<string, Record<string, SettingsDocument>> = {};
  for (const [id, setUp] of Object.entries(profiles.stored)) {
    stored[id] = Object.fromEntries(
      Object.entries(setUp).flatMap(([area, doc]) => {
        const arrived = held(area, doc);
        return arrived ? [[area, arrived]] : [];
      }),
    );
  }
  return { ...profiles, stored };
}
