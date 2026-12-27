/**
 * The `widget-looks` settings area (decisions 72 and 76): the HTML of the streamer's own themes, each with its draft and last
 * 20 versions. The themes name theirs by id (../overlay/own-themes.ts), so the two areas go everywhere together.
 *
 * Who it is about: the streamer. The HTML and CSS are theirs, with no viewer's name in it. It goes in a set-up file with the
 * themes it belongs to, in a profile and in a whole backup, and is stored locally otherwise.
 *
 * What comes from a file is held: the HTML may be somebody else's, so it isn't drawn on stream until the streamer has
 * looked at it (`held`), and the widget uses the built-in look meanwhile. An undo of a restore, a switch of profile and a
 * settings backup from this PC aren't from somewhere else, and hold nothing.
 */
import { lookDraftSchema, savedLookSchema, widgetLooksSettingsSchema, type SavedLook, type WidgetLooksSettings } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";
import { lookHash } from "../look-files/index.js";
import { currentVersion } from "./looks.js";

export function parseWidgetLooks(data: unknown): WidgetLooksSettings {
  const parsed = widgetLooksSettingsSchema.safeParse(data);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "not widget looks");
  // A file may name a version anything: what it is called by is worked out here, from what is in it.
  return {
    looks: parsed.data.looks.map((look) => ({ ...look, versions: look.versions.map((v) => ({ ...v, hash: lookHash(look.type, v) })) })),
  };
}

const arrived = (look: SavedLook): SavedLook => ({ ...look, held: true, stopped: null });

/** As it leaves for somebody else, and as it comes in: the version used and no other, without who wrote it, held. */
function forExport({ looks }: WidgetLooksSettings): WidgetLooksSettings {
  return {
    looks: looks.map((look) => ({
      ...arrived(look),
      revision: 1,
      versions: [{ ...currentVersion(look), number: 1, by: { who: "file", name: null }, from: null }],
      draft: null,
    })),
  };
}

const sameNow = (a: SavedLook, b: SavedLook): boolean => a.type === b.type && currentVersion(a).hash === currentVersion(b).hash;

/**
 * A whole backup: every look with its versions, held unless this PC has the very same one and trusts it. The answer never
 * comes from the file.
 */
function fromBackup({ looks }: WidgetLooksSettings, now: WidgetLooksSettings): WidgetLooksSettings {
  return {
    looks: looks.map((look) => {
      const own = now.looks.find((l) => l.id === look.id);
      return own && !own.held && sameNow(own, look) ? { ...look, held: false } : arrived(look);
    }),
  };
}

/** A look's draft on its own, by the look's id: typing doesn't write every look and version again (LOOK-DRAFT-SAVES). */
export type LookDraftPart = Pick<SavedLook, "revision" | "draft">;

const draftPart = {
  parse: (part: unknown): LookDraftPart => {
    const { revision, draft } = part as Record<keyof LookDraftPart, unknown>;
    return { revision: savedLookSchema.shape.revision.parse(revision), draft: draft === null ? null : lookDraftSchema.parse(draft) };
  },
  put: (saved: WidgetLooksSettings, id: string, part: unknown): WidgetLooksSettings => {
    const { revision, draft } = part as LookDraftPart;
    return { ...saved, looks: saved.looks.map((l) => (l.id === id && l.revision < revision ? { ...l, revision, draft } : l)) };
  },
};

export const widgetLooksArea = defineArea<WidgetLooksSettings>({
  name: "widget-looks",
  version: 1,
  defaults: { looks: [] },
  parse: parseWidgetLooks,
  parts: draftPart,
  forExport,
  fromBackup,
});
