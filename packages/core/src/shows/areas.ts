import { forAnotherComputerTree, showNowSchema, showsSettingsSchema, type ShowNow, type ShowsSettings } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** S-37, S-38: the shows, their parts, and the one Start show starts. */
export const showsArea = defineArea<ShowsSettings>({
  name: "shows",
  version: 1,
  defaults: { shows: [], picked: null },
  parse: (data) => showsSettingsSchema.parse(data),
  // What a part does is the rule engine's own steps: as a rule's, a web request comes in held and a program
  // chosen here never travels (decision record 63; the fifth review, WEB5-1 and WEB5-4).
  forExport: (value) => ({
    ...value,
    shows: value.shows.map((show) => ({
      ...show,
      parts: show.parts.map((part) => ({ ...part, things: part.things.map((thing) => ({ ...thing, action: forAnotherComputerTree(thing.action) })) })),
    })),
  }),
});

/** The show that is running, so closing ShowSteward leaves it in the same part with nothing done twice. Only on this PC. */
export const showNowArea = defineArea<ShowNow>({
  name: "show-now",
  version: 2,
  defaults: { running: null, scenes: [] },
  migrations: [
    {
      // Version 2 keeps when the show was last known to be running.
      from: 1,
      migrate(data) {
        const { running, ...rest } = data as { running: { partStartedAt: number; stream: { onAt: number | null } } | null };
        return { ...rest, running: running && { ...running, seenAt: Math.max(running.partStartedAt, running.stream.onAt ?? 0) } };
      },
    },
  ],
  parse: (data) => showNowSchema.parse(data),
});
